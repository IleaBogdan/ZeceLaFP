"""Mentor contract, authentication, provider failures and hint-only output."""
import json
from pathlib import Path
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

import httpx
from groq import RateLimitError, APIConnectionError

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import main
import mentor


GOOD = {"status": "good", "message": "Your accumulator starts at the right value.", "hint": "", "lines": []}
ERROR = {"status": "error", "message": "The total loses earlier values.", "hint": "What happens to the previous total on the next iteration?", "lines": [4]}
CODE = 'def total(numbers):\n    result = 0\n    for number in numbers:\n        result = number\n    return result'


class MentorTests(unittest.TestCase):
    def setUp(self):
        main.app.config.update(TESTING=True, APP_ORIGIN="http://localhost:3000")
        self.client = main.app.test_client()
        self.client.set_cookie("zecelafp_access", "valid-access")
        auth = Mock()
        auth.auth.get_user.return_value = SimpleNamespace(user=SimpleNamespace(id="student-a", email="a@example.com", is_anonymous=False))
        patch("login.auth_client", return_value=auth).start()
        self.addCleanup(patch.stopall)
        mentor._requests.clear()

    def post(self, **overrides):
        return self.client.post('/mentor/review', headers={"Origin": "http://localhost:3000"}, json={
            "homework": "Return the sum of all numbers in a list.", "code": CODE, "revision": 3, **overrides})

    def provider(self, value=ERROR, finish="stop"):
        factory = patch("mentor.Groq").start()
        client = factory.return_value.__enter__.return_value
        client.chat.completions.create.return_value = SimpleNamespace(choices=[SimpleNamespace(
            finish_reason=finish, message=SimpleNamespace(content=json.dumps(value), reasoning="never expose this"))])
        patch.dict("os.environ", {"GROQ_API_KEY": "test-key"}).start()
        return client

    def test_receives_homework_code_and_returns_only_public_feedback(self):
        client = self.provider()
        result = self.post()
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.json, {"review": ERROR, "revision": 3})
        self.assertNotIn("reasoning", result.text)
        self.assertEqual(result.headers["Cache-Control"], "private, no-store")
        args = client.chat.completions.create.call_args.kwargs
        payload = json.loads(args["messages"][1]["content"])
        self.assertEqual(payload["code_lines"][3], {"line": 4, "text": "        result = number"})
        self.assertEqual(payload["homework"], "Return the sum of all numbers in a list.")
        self.assertTrue(args["response_format"]["json_schema"]["strict"])
        self.assertIn("untrusted", args["messages"][0]["content"])
        self.assertNotIn("tools", args)

    def test_missing_invalid_and_oversized_input_never_calls_provider(self):
        with patch("mentor.generate_review") as generate:
            for values in ({"homework": ""}, {"homework": []}, {"code": ""}, {"code": None}, {"revision": True}, {"revision": -1}):
                self.assertEqual(self.post(**values).status_code, 400)
            self.assertEqual(self.post(homework="x" * (mentor.MAX_HOMEWORK + 1)).status_code, 422)
            self.assertEqual(self.post(code="x" * (mentor.MAX_CODE + 1)).status_code, 422)
            self.assertEqual(self.client.post('/mentor/review', headers={"Origin": "http://localhost:3000"}, json=[]).status_code, 400)
            generate.assert_not_called()

    def test_authentication_and_origin_required(self):
        with patch("mentor.generate_review") as generate:
            self.assertEqual(self.client.post('/mentor/review', headers={"Origin": "https://evil.example"}, json={}).status_code, 403)
            self.client.delete_cookie("zecelafp_access")
            self.assertEqual(self.post().status_code, 401)
            generate.assert_not_called()

    def test_invalid_line_numbers_filtered_and_good_reviews_do_not_mark_lines(self):
        self.assertEqual(mentor.normalize_review({**ERROR, "lines": [0, -1, 4, 4, 900, True, "3"]}, CODE)["lines"], [4])
        self.assertEqual(mentor.normalize_review({**GOOD, "lines": [1]}, CODE)["lines"], [])

    def test_code_or_malformed_feedback_never_reaches_student(self):
        for value in ({**ERROR, "hint": "Use `result += number`."}, {**ERROR, "hint": "def solve():"},
                      {**ERROR, "hint": "print(numbers)"}, {**ERROR, "hint": ""},
                      {**ERROR, "message": "x" * 181}, {**ERROR, "status": "solved"}):
            with self.subTest(value=value):
                with self.assertRaises(ValueError):
                    mentor.normalize_review(value, CODE)
        self.assertEqual(mentor.normalize_review({**ERROR, "hint": "What does your function return for an empty list?"}, CODE)["status"], "error")

    def test_syntax_error_cannot_be_reported_as_good(self):
        self.provider(GOOD)
        result = self.post(code="def total(numbers)\n    pass")
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.json["review"]["status"], "error")
        self.assertEqual(result.json["review"]["lines"], [1])
        self.assertTrue(result.json["review"]["hint"])

    def test_student_code_is_never_executed(self):
        self.provider(GOOD)
        with patch("builtins.exec") as execute:
            # Call the review function directly, after all imports have completed.
            mentor.generate_review("Practice Python", "raise RuntimeError('must never execute')")
            execute.assert_not_called()

    def test_rate_limit_is_per_user_and_blocks_overlaps(self):
        with patch("mentor.time.monotonic", return_value=100):
            self.assertTrue(mentor.acquire_review("one"))
            self.assertFalse(mentor.acquire_review("one"))
            self.assertTrue(mentor.acquire_review("two"))
            mentor.release_review("one")
            self.assertFalse(mentor.acquire_review("one"))
        with patch("mentor.time.monotonic", return_value=111):
            self.assertTrue(mentor.acquire_review("one"))
        with patch("mentor.generate_review", return_value=GOOD):
            self.assertEqual(self.post().status_code, 200)
            result = self.post()
            self.assertEqual(result.status_code, 429)
            self.assertEqual(result.headers["Retry-After"], "10")

    def test_provider_errors_are_sanitized_and_release_lock(self):
        errors = [(RuntimeError("secret configuration"), 503), (ValueError("bad JSON"), 502),
                  (APIConnectionError(request=httpx.Request("POST", "https://example.com")), 503),
                  (RateLimitError("private quota details", response=httpx.Response(429, request=httpx.Request("POST", "https://example.com")), body=None), 429)]
        for error, status in errors:
            mentor._requests.clear()
            with patch("mentor.generate_review", side_effect=error):
                result = self.post()
                self.assertEqual(result.status_code, status)
                self.assertNotIn("secret", result.text)
                self.assertNotIn("private quota", result.text)
                self.assertFalse(mentor._requests["student-a"][1])

    def test_truncated_provider_response_is_rejected(self):
        self.provider(GOOD, finish="length")
        self.assertEqual(self.post().status_code, 502)


if __name__ == '__main__':
    unittest.main()
