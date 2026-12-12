"""Exercise real multipart uploads and PDF extraction without external services."""
import io
from pathlib import Path
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import main
import documents
from pypdf import PdfWriter
from pypdf.generic import DictionaryObject, NameObject, DecodedStreamObject


def pdf_bytes(text="Two Sum assignment", encrypted=False):
    writer = PdfWriter()
    page = writer.add_blank_page(width=400, height=400)
    if text:
        font = DictionaryObject({NameObject("/Type"): NameObject("/Font"),
                                 NameObject("/Subtype"): NameObject("/Type1"),
                                 NameObject("/BaseFont"): NameObject("/Helvetica")})
        page[NameObject("/Resources")] = DictionaryObject({NameObject("/Font"): DictionaryObject({NameObject("/F1"): writer._add_object(font)})})
        stream = DecodedStreamObject()
        stream.set_data(f"BT /F1 12 Tf 20 300 Td ({text}) Tj ET".encode("ascii"))
        page[NameObject("/Contents")] = writer._add_object(stream)
    if encrypted:
        writer.encrypt("test-password")
    output = io.BytesIO()
    writer.write(output)
    return output.getvalue()


class DocumentUploadTests(unittest.TestCase):
    def setUp(self):
        self.app = main.app
        self.app.config.update(TESTING=True, APP_ORIGIN="http://localhost:3000", MAX_CONTENT_LENGTH=21 * 1024 * 1024)
        self.client = self.app.test_client()
        self.client.set_cookie("zecelafp_access", "valid-access")
        provider = Mock()
        provider.auth.get_user.return_value = SimpleNamespace(user=SimpleNamespace(id="student-a", email="a@example.com", is_anonymous=False))
        patch("login.auth_client", return_value=provider).start()
        self.addCleanup(patch.stopall)

    def upload(self, name, content, origin="http://localhost:3000"):
        return self.client.post("/documents/extract", headers={"Origin": origin}, data={"file": (io.BytesIO(content), name)})

    def test_text_and_markdown_are_received_and_decoded_without_rendering_html(self):
        text = "# Temă\nCalculează suma.\n<script>alert(1)</script>\n"
        for name, kind in (("assignment.MD", "markdown"), ("notes.txt", "text")):
            with self.subTest(name=name):
                result = self.upload(name, text.encode("utf-8-sig"))
                self.assertEqual(result.status_code, 200)
                self.assertEqual(result.json["document"]["text"], text)
                self.assertEqual(result.json["document"]["type"], kind)
                self.assertEqual(result.headers["Cache-Control"], "private, no-store")

    def test_utf16_bom_is_supported(self):
        result = self.upload("notes.txt", "Învățare".encode("utf-16"))
        self.assertEqual(result.json["document"]["text"], "Învățare")

    def test_real_pdf_text_is_extracted(self):
        result = self.upload("assignment.pdf", pdf_bytes())
        self.assertEqual(result.status_code, 200)
        self.assertIn("Two Sum assignment", result.json["document"]["text"])
        self.assertEqual(result.json["document"]["page_count"], 1)

    def test_missing_multiple_and_unsupported_files_are_rejected(self):
        self.assertEqual(self.client.post("/documents/extract", headers={"Origin": "http://localhost:3000"}).status_code, 400)
        self.assertEqual(self.upload("file.exe", b"anything").status_code, 415)
        result = self.client.post("/documents/extract", headers={"Origin": "http://localhost:3000"}, data={"file": [(io.BytesIO(b"one"), "1.txt"), (io.BytesIO(b"two"), "2.txt")]})
        self.assertEqual(result.status_code, 400)

    def test_invalid_empty_and_image_only_documents_have_clear_errors(self):
        for name, content in (("a.txt", b""), ("a.md", b" \n"), ("a.txt", b"\x00binary"), ("a.txt", b"\xffbad"), ("a.pdf", b"not a PDF"), ("a.pdf", b"%PDF-1.7\nbroken"), ("a.pdf", pdf_bytes(text="")), ("a.pdf", pdf_bytes(encrypted=True))):
            with self.subTest(name=name, size=len(content)):
                result = self.upload(name, content)
                self.assertEqual(result.status_code, 422)
                self.assertTrue(result.json["error"])

    def test_size_text_and_page_limits_are_enforced(self):
        with patch("documents.MAX_FILE_BYTES", 4):
            self.assertEqual(self.upload("a.txt", b"12345").status_code, 413)
        with patch("documents.MAX_TEXT_CHARACTERS", 4):
            self.assertEqual(self.upload("a.txt", b"12345").status_code, 422)
            self.assertEqual(self.upload("a.pdf", pdf_bytes()).status_code, 422)
        with patch("documents.MAX_PDF_PAGES", 0):
            self.assertEqual(self.upload("a.pdf", pdf_bytes()).status_code, 422)
        with patch.dict(self.app.config, MAX_CONTENT_LENGTH=128):
            response = self.upload("a.txt", b"x" * 1024)
            self.assertEqual(response.status_code, 413)
            self.assertTrue(response.is_json)

    def test_filename_is_metadata_not_a_path(self):
        response = self.upload("../../assignment.md", b"# Task")
        self.assertEqual(response.json["document"]["name"], "assignment.md")

    def test_upload_requires_authentication_and_same_origin(self):
        self.assertEqual(self.upload("a.txt", b"Task", origin="https://attacker.example").status_code, 403)
        self.client.delete_cookie("zecelafp_access")
        with patch("documents.extract_document") as extract:
            self.assertEqual(self.upload("a.txt", b"Task").status_code, 401)
            extract.assert_not_called()


if __name__ == "__main__":
    unittest.main()
