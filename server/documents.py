"""Authenticated document ingestion. Extract text without executing uploaded content."""
from io import BytesIO
from pathlib import PurePosixPath

from flask import jsonify, request
from pypdf import PdfReader
from werkzeug.exceptions import RequestEntityTooLarge

from app import app

MAX_FILE_BYTES = 20 * 1024 * 1024
MAX_TEXT_CHARACTERS = 500_000
MAX_PDF_PAGES = 200
SUPPORTED_TYPES = {".md": "markdown", ".txt": "text", ".pdf": "pdf"}


class DocumentError(ValueError):
    def __init__(self, message, status=422):
        super().__init__(message)
        self.status = status


def extract_document(file):
    # Filenames are display metadata only; never use them as filesystem paths.
    name = PurePosixPath((file.filename or "").replace("\\", "/")).name
    name = "".join(char for char in name if char.isprintable())[:255]
    extension = PurePosixPath(name).suffix.lower()
    if extension not in SUPPORTED_TYPES:
        raise DocumentError("Choose a Markdown (.md), text (.txt), or PDF (.pdf) file.", 415)
    content = file.stream.read(MAX_FILE_BYTES + 1)
    if len(content) > MAX_FILE_BYTES:
        raise DocumentError("The file must be 20 MB or smaller.", 413)
    if not content:
        raise DocumentError("The selected file is empty.")

    page_count = None
    if extension == ".pdf":
        if not content.lstrip().startswith(b"%PDF-"):
            raise DocumentError("This file is not a valid PDF.")
        try:
            reader = PdfReader(BytesIO(content))
            if reader.is_encrypted:
                raise DocumentError("Password-protected PDFs are not supported. Upload an unlocked copy.")
            page_count = len(reader.pages)
            if page_count > MAX_PDF_PAGES:
                raise DocumentError("Please upload a PDF with no more than 200 pages.")
            pages = []
            characters = 0
            for page in reader.pages:
                page_text = page.extract_text() or ""
                characters += len(page_text) + 2
                if characters > MAX_TEXT_CHARACTERS:
                    raise DocumentError("The document contains too much text. Upload a smaller section.")
                pages.append(page_text)
            text = "\n\n".join(pages)
        except DocumentError:
            raise
        except Exception as error:
            # PDF parsers can raise several exception types on malformed files.
            raise DocumentError("This PDF could not be read. Export it again and retry.") from error
        if not text.strip():
            raise DocumentError("No readable text was found in this PDF. Scanned pages need OCR first.")
    else:
        encoding = "utf-16" if content.startswith((b"\xff\xfe", b"\xfe\xff")) else "utf-8-sig"
        try:
            text = content.decode(encoding)
        except UnicodeError as error:
            raise DocumentError("Save this text or Markdown file as UTF-8 and upload it again.") from error
        if any(ord(char) < 32 and char not in "\n\r\t" for char in text):
            raise DocumentError("This file contains binary data instead of readable text.")
        if not text.strip():
            raise DocumentError("The selected file contains no text.")
        if len(text) > MAX_TEXT_CHARACTERS:
            raise DocumentError("The document contains too much text. Upload a smaller section.")

    return {"name": name, "type": SUPPORTED_TYPES[extension], "size": len(content),
            "text": text, "page_count": page_count}


@app.post("/documents/extract")
def upload_document():
    # login.verify_request runs first: a verified session and valid Origin are required.
    files = list(request.files.items(multi=True))
    if len(files) != 1 or files[0][0] != "file" or not files[0][1].filename:
        return jsonify(error="Upload exactly one file using the 'file' field."), 400
    try:
        document = extract_document(files[0][1])
    except DocumentError as error:
        return jsonify(error=str(error)), error.status
    # Text is available to backend callers here and returned for the workspace preview.
    # No disk/database persistence or AI request is performed by this endpoint.
    return jsonify(document=document)


@app.errorhandler(RequestEntityTooLarge)
def upload_too_large(_error):
    return jsonify(error="The upload is too large. Choose a file of 20 MB or less."), 413
