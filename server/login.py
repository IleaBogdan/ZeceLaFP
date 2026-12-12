"""Request-scoped Supabase Auth and cookie sessions for the Next.js frontend."""
import os
from urllib.parse import urlsplit

import httpx
from flask import g, jsonify, request
from supabase import ClientOptions, create_client
from supabase_auth.errors import AuthApiError, AuthRetryableError
from app import app

ACCESS_COOKIE = "zecelafp_access"
REFRESH_COOKIE = "zecelafp_refresh"
PUBLIC_ENDPOINTS = {"login", "register", "logout", "health"}


def auth_client():
    if "auth_provider" not in g:
        g.auth_http = httpx.Client(timeout=10)
        g.auth_provider = create_client(
            os.environ["SUPABASE_URL"],
            os.environ.get("SUPABASE_AUTH_KEY") or os.environ["SUPABASE_KEY"],
            options=ClientOptions(persist_session=False, auto_refresh_token=False,
                                  httpx_client=g.auth_http),
        )
    return g.auth_provider


@app.teardown_request
def close_auth_client(_error):
    client = g.pop("auth_http", None)
    if client is not None:
        client.close()


def valid_user(user):
    return user is not None and bool(user.id) and not getattr(user, "is_anonymous", False)


def user_json(user):
    return {"id": user.id, "email": user.email}


def unavailable():
    return jsonify(error="Authentication service unavailable. Please try again."), 503


def unauthorized():
    g.clear_auth_cookies = True
    return jsonify(error="Please sign in to continue."), 401


def expected_origin():
    origin = app.config["APP_ORIGIN"].rstrip("/")
    allowed = {origin}
    for extra in os.environ.get("APP_ORIGIN_EXTRA", "").split(","):
        if extra.strip():
            allowed.add(extra.strip().rstrip("/"))
    parsed = urlsplit(origin)
    # Permit the two equivalent local development URLs, on the same port only.
    if parsed.scheme == "http" and parsed.hostname in {"localhost", "127.0.0.1"}:
        port = f":{parsed.port}" if parsed.port else ""
        allowed.update({f"http://localhost{port}", f"http://127.0.0.1{port}"})
    return request.headers.get("Origin") in allowed


@app.before_request
def verify_request():
    if request.method not in {"GET", "HEAD", "OPTIONS"} and not expected_origin():
        return jsonify(error="This request must come from the application."), 403
    if request.endpoint in PUBLIC_ENDPOINTS:
        return None
    access = request.cookies.get(ACCESS_COOKIE)
    refresh = request.cookies.get(REFRESH_COOKIE)
    if not access and not refresh:
        return unauthorized()
    try:
        user = None
        if access:
            try:
                user = auth_client().auth.get_user(access).user
            except AuthApiError as error:
                if int(error.status) not in {400, 401, 403}:
                    raise
        if user is None and refresh:
            result = auth_client().auth.refresh_session(refresh)
            if result.session:
                g.auth_session = result.session
                user = result.user
        if not valid_user(user):
            return unauthorized()
        g.user = user
    except AuthApiError as error:
        if int(error.status) in {400, 401, 403}:
            return unauthorized()
        return unavailable()
    except (AuthRetryableError, httpx.HTTPError, KeyError, ValueError):
        return unavailable()
    return None


@app.after_request
def session_response(response):
    response.headers["Cache-Control"] = "private, no-store"
    options = dict(httponly=True, secure=app.config["APP_ORIGIN"].startswith("https://"),
                   samesite="Lax", path="/")
    if getattr(g, "clear_auth_cookies", False):
        for name in (ACCESS_COOKIE, REFRESH_COOKIE):
            response.delete_cookie(name, **options)
    elif getattr(g, "auth_session", None):
        session = g.auth_session
        response.set_cookie(ACCESS_COOKIE, session.access_token, max_age=3600, **options)
        response.set_cookie(REFRESH_COOKIE, session.refresh_token, max_age=30 * 24 * 3600, **options)
    return response


def credentials(registering=False):
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return None
    email, password = data.get("email"), data.get("password")
    if not isinstance(email, str) or not isinstance(password, str):
        return None
    email = email.strip()
    if "@" not in email or len(email) > 254 or not (8 if registering else 1) <= len(password) <= 1024:
        return None
    return {"email": email, "password": password}


def provider_error(error):
    code = getattr(error, "code", "")
    if int(error.status) == 429:
        return jsonify(error="Too many attempts. Please try again later."), 429
    if code == "invalid_credentials":
        return jsonify(error="Incorrect email or password."), 401
    if code in {"email_exists", "user_already_exists"}:
        return jsonify(error="An account with this email already exists."), 409
    if int(error.status) >= 500:
        return unavailable()
    return jsonify(error="Unable to authenticate. Check your details and try again."), 400


@app.post("/login")
def login():
    values = credentials()
    if values is None:
        return jsonify(error="A valid email and password are required."), 400
    try:
        result = auth_client().auth.sign_in_with_password(values)
        if not result.session or not valid_user(result.user):
            return unauthorized()
        g.auth_session = result.session
        return jsonify(authenticated=True, user=user_json(result.user))
    except AuthApiError as error:
        return provider_error(error)
    except (AuthRetryableError, httpx.HTTPError, KeyError, ValueError):
        return unavailable()


@app.post("/register")
def register():
    values = credentials(registering=True)
    if values is None:
        return jsonify(error="A valid email and a password of at least 8 characters are required."), 400
    try:
        created = auth_client().auth.admin.create_user({
            "email": values["email"],
            "password": values["password"],
            "email_confirm": True,
        })
        if not valid_user(created.user):
            return unavailable()
        result = auth_client().auth.sign_in_with_password(values)
        if result.session and valid_user(result.user):
            g.auth_session = result.session
            return jsonify(authenticated=True, user=user_json(result.user)), 201
        return unavailable()
    except AuthApiError as error:
        return provider_error(error)
    except (AuthRetryableError, httpx.HTTPError, KeyError, ValueError):
        return unavailable()


@app.get("/auth/me")
def me():
    return jsonify(user=user_json(g.user))


@app.post("/logout")
def logout():
    g.clear_auth_cookies = True
    access = request.cookies.get(ACCESS_COOKIE)
    refresh = request.cookies.get(REFRESH_COOKIE)
    try:
        if refresh:
            result = auth_client().auth.refresh_session(refresh)
            if result.session:
                access = result.session.access_token
        if access:
            auth_client().auth.admin.sign_out(access, scope="local")
    except AuthApiError as error:
        if int(error.status) not in {400, 401, 403, 404}:
            return unavailable()
    except (AuthRetryableError, httpx.HTTPError, KeyError, ValueError):
        return unavailable()
    return jsonify(authenticated=False)
