"""Auth boundary tests: no real Supabase accounts, email, or database writes."""

import io
from pathlib import Path
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import main
import login
import db
from supabase_auth.errors import AuthApiError, AuthRetryableError


class AuthenticationTests(unittest.TestCase):
    def setUp(self):
        self.app = main.app
        self.app.config.update(TESTING=True, APP_ORIGIN="http://localhost:3000")
        self.client = self.app.test_client()
        self.origin = {"Origin": "http://localhost:3000"}
        self.user = SimpleNamespace(id="11111111-1111-4111-8111-111111111111", email="student@example.com", is_anonymous=False)
        self.session = SimpleNamespace(access_token="new-access", refresh_token="new-refresh")
        self.provider = Mock()
        self.provider.auth.get_user.return_value = SimpleNamespace(user=self.user)
        self.provider.auth.sign_in_with_password.return_value = SimpleNamespace(user=self.user, session=self.session)
        self.provider.auth.refresh_session.return_value = SimpleNamespace(user=self.user, session=self.session)
        self.factory = patch("login.auth_client", return_value=self.provider).start()
        self.addCleanup(patch.stopall)
        self.addCleanup(db._chats.clear)

    def signed_in(self):
        self.client.set_cookie(login.ACCESS_COOKIE, "valid-access")
        self.client.set_cookie(login.REFRESH_COOKIE, "valid-refresh")

    def test_all_backend_routes_are_private_by_default(self):
        for path, method in (("/", "GET"), ("/foo", "GET"), ("/auth/me", "GET"),
                             ("/new_chat", "POST"), ("/prompt", "POST"), ("/zip_prompt", "POST"),
                             ("/mentor/review", "POST"), ("/future-route", "GET")):
            with self.subTest(path=path):
                response = self.client.open(path, method=method, headers=self.origin)
                self.assertEqual(response.status_code, 401)
        self.factory.assert_not_called()

    def test_login_sets_httponly_cookies_without_returning_tokens(self):
        response = self.client.post("/login", headers=self.origin, json={"email": self.user.email, "password": "password123"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json["user"]["id"], self.user.id)
        self.assertNotIn("new-access", response.get_data(as_text=True))
        self.assertNotIn("new-refresh", response.get_data(as_text=True))
        for cookie in response.headers.getlist("Set-Cookie"):
            self.assertIn("HttpOnly", cookie)
            self.assertIn("SameSite=Lax", cookie)
        self.assertEqual(response.headers["Cache-Control"], "private, no-store")

    def test_https_uses_secure_cookies(self):
        self.app.config["APP_ORIGIN"] = "https://zecelafp.example"
        response = self.client.post("/login", headers={"Origin": "https://zecelafp.example"}, json={"email": self.user.email, "password": "password123"})
        self.assertEqual(response.status_code, 200)
        self.assertTrue(all("Secure" in cookie for cookie in response.headers.getlist("Set-Cookie")))

    def test_cross_origin_and_missing_origin_posts_are_rejected(self):
        self.signed_in()
        for origin in ({}, {"Origin": "https://attacker.example"}, {"Origin": "null"}):
            for path in ("/login", "/register", "/logout", "/new_chat", "/prompt"):
                with self.subTest(path=path, origin=origin):
                    response = self.client.post(path, headers=origin, json={})
                    self.assertEqual(response.status_code, 403)
        self.factory.assert_not_called()

    def test_localhost_and_loopback_origins_work_on_the_configured_port(self):
        for origin in ("http://localhost:3000", "http://127.0.0.1:3000"):
            response = self.client.post("/login", headers={"Origin": origin},
                                        json={"email": self.user.email, "password": "password123"})
            self.assertEqual(response.status_code, 200)
        for origin in ("http://localhost:3001", "https://localhost:3000"):
            response = self.client.post("/login", headers={"Origin": origin}, json={})
            self.assertEqual(response.status_code, 403)

    def test_forged_access_cookie_is_not_authenticated(self):
        self.client.set_cookie(login.ACCESS_COOKIE, "forged")
        self.provider.auth.get_user.side_effect = AuthApiError("bad token", 401, "bad_jwt")
        response = self.client.get("/auth/me")
        self.assertEqual(response.status_code, 401)
        self.assertIsNone(self.client.get_cookie(login.ACCESS_COOKIE))

    def test_expired_access_is_refreshed_and_both_cookies_rotate(self):
        self.signed_in()
        self.provider.auth.get_user.side_effect = AuthApiError("expired", 401, "bad_jwt")
        response = self.client.get("/auth/me")
        self.assertEqual(response.status_code, 200)
        self.provider.auth.refresh_session.assert_called_once_with("valid-refresh")
        self.assertEqual(self.client.get_cookie(login.ACCESS_COOKIE).value, "new-access")
        self.assertEqual(self.client.get_cookie(login.REFRESH_COOKIE).value, "new-refresh")

    def test_revoked_refresh_denies_access_and_clears_cookies(self):
        self.signed_in()
        self.provider.auth.get_user.side_effect = AuthApiError("expired", 401, "bad_jwt")
        self.provider.auth.refresh_session.side_effect = AuthApiError("revoked", 400, "refresh_token_not_found")
        response = self.client.get("/auth/me")
        self.assertEqual(response.status_code, 401)
        self.assertIsNone(self.client.get_cookie(login.REFRESH_COOKIE))

    def test_provider_outage_fails_closed_without_erasing_session(self):
        self.signed_in()
        self.provider.auth.get_user.side_effect = AuthRetryableError("unavailable", 503)
        response = self.client.get("/auth/me")
        self.assertEqual(response.status_code, 503)
        self.assertEqual(self.client.get_cookie(login.REFRESH_COOKIE).value, "valid-refresh")

    def test_signup_creates_confirmed_user_and_signs_in(self):
        self.provider.auth.admin.create_user.return_value = SimpleNamespace(user=self.user)
        response = self.client.post("/register", headers=self.origin, json={"email": self.user.email, "password": "password123"})
        self.assertEqual(response.status_code, 201)
        self.assertTrue(response.json["authenticated"])
        self.provider.auth.admin.create_user.assert_called_once_with({
            "email": self.user.email,
            "password": "password123",
            "email_confirm": True,
        })

    def test_anonymous_supabase_user_does_not_unlock_the_app(self):
        self.signed_in()
        self.user.is_anonymous = True
        self.assertEqual(self.client.get("/auth/me").status_code, 401)

    def test_provider_rate_limit_is_preserved(self):
        self.provider.auth.sign_in_with_password.side_effect = AuthApiError("rate limit", 429, "over_request_rate_limit")
        response = self.client.post("/login", headers=self.origin, json={"email": self.user.email, "password": "password123"})
        self.assertEqual(response.status_code, 429)

    def test_wrong_password_is_not_a_server_error(self):
        self.provider.auth.sign_in_with_password.side_effect = AuthApiError("wrong", 400, "invalid_credentials")
        response = self.client.post("/login", headers=self.origin, json={"email": self.user.email, "password": "wrong"})
        self.assertEqual(response.status_code, 401)

    def test_invalid_input_never_reaches_supabase(self):
        for value in ([], None, {"email": 123, "password": "x"}, {"email": "x@y.z", "password": []}):
            response = self.client.post("/login", headers=self.origin, json=value)
            self.assertEqual(response.status_code, 400)
        self.factory.assert_not_called()

    def test_logout_revokes_session_and_removes_cookies(self):
        self.signed_in()
        response = self.client.post("/logout", headers=self.origin)
        self.assertEqual(response.status_code, 200)
        self.provider.auth.admin.sign_out.assert_called_once_with("new-access", scope="local")
        self.assertIsNone(self.client.get_cookie(login.ACCESS_COOKIE))
        self.assertIsNone(self.client.get_cookie(login.REFRESH_COOKIE))
        self.assertEqual(self.client.get("/auth/me").status_code, 401)

    def test_chat_creation_ignores_forged_user_id(self):
        self.signed_in()
        with patch("ai.init_ai_connection", return_value="mentor"), patch("db.store_ai") as store:
            response = self.client.post("/new_chat?user_id=victim", headers=self.origin, json={"user_id": "victim"})
            self.assertEqual(response.status_code, 200)
            self.assertEqual(store.call_args.args[0], self.user.id)

    def test_chat_cannot_be_created_with_get(self):
        self.signed_in()
        self.assertEqual(self.client.get("/new_chat").status_code, 405)

    def test_another_users_chat_cannot_be_prompted(self):
        self.signed_in()
        db._chats["private-chat"] = {"user_id": "another-user", "client": "mentor"}
        with patch("ai.ask_ai") as ask:
            response = self.client.post("/prompt", headers=self.origin, json={"chat_id": "private-chat", "prompt": "show me"})
            self.assertEqual(response.status_code, 404)
            ask.assert_not_called()

    def test_owner_can_prompt_own_chat(self):
        self.signed_in()
        db._chats["my-chat"] = {"user_id": self.user.id, "client": "mentor"}
        with patch("ai.ask_ai", return_value="hint"):
            response = self.client.post("/prompt", headers=self.origin, json={"chat_id": "my-chat", "prompt": "help"})
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.json["response"], "hint")

    def test_mentor_review_echoes_revision_and_review(self):
        self.signed_in()
        review = {"status": "hint", "message": "Check the return.", "hint": "What about zero?", "lines": [], "complete": False}
        with patch("ai.init_ai_connection"), patch("ai.review_code", return_value=review):
            response = self.client.post("/mentor/review", headers=self.origin, json={
                "homework": "sum two numbers", "code": "def f(a, b): return a + b", "revision": 3,
            })
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json["revision"], 3)
        self.assertEqual(response.json["review"], review)

    def test_mentor_review_validates_input_without_calling_ai(self):
        self.signed_in()
        with patch("ai.init_ai_connection") as init:
            for payload in ({}, {"code": "x"}, {"homework": "h", "code": "x", "revision": "nope"}):
                response = self.client.post("/mentor/review", headers=self.origin, json=payload)
                self.assertEqual(response.status_code, 400)
        init.assert_not_called()

    def test_mentor_review_ai_failure_returns_503_with_retry(self):
        self.signed_in()
        with patch("ai.init_ai_connection", side_effect=Exception("down")):
            response = self.client.post("/mentor/review", headers=self.origin, json={
                "homework": "h", "code": "x = 1", "revision": 1,
            })
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.headers["Retry-After"], "30")

    def test_zip_uses_verified_user_id(self):
        self.signed_in()
        with patch("ai.zip_prompt", return_value={"chat_id": "new"}) as upload:
            response = self.client.post("/zip_prompt", headers=self.origin, data={
                "user_id": "victim", "zip": (io.BytesIO(b"test"), "homework.zip"),
            })
            self.assertEqual(response.status_code, 200)
            self.assertEqual(upload.call_args.args[1], self.user.id)


class ClientIsolationTests(unittest.TestCase):
    def test_auth_clients_are_created_per_request_and_never_reuse_db_client(self):
        with patch("login.create_client") as create, patch("db.supabase") as database:
            for _ in range(2):
                with main.app.test_request_context("/auth/me"):
                    first = login.auth_client()
                    self.assertIs(first, login.auth_client())
            self.assertEqual(create.call_count, 2)
            database.assert_not_called()
            options = create.call_args.kwargs["options"]
            self.assertFalse(options.persist_session)
            self.assertFalse(options.auto_refresh_token)


if __name__ == "__main__":
    unittest.main()
