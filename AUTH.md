# Authentication

The public landing page (`/`) contains email/password login and signup. All other
pages require a verified Supabase Auth session. `/workspace` is the first protected
page. There is deliberately no separate public login page.

## Structure

- `server/login.py`: Supabase signup, login, logout, session verification/refresh,
  cookies, and Flask's default-deny authentication middleware.
- `client/src/proxy.ts`: Next.js 16's middleware convention. Redirects guests to
  `/?next=...`, returns 401 for unauthenticated API calls, verifies cookies with Flask before rendering protected pages, and
  forwards refreshed cookies to the browser and the current render.
- `client/src/app/api/[...path]/route.ts`: same-origin API relay to Flask. Only
  explicitly listed routes are forwarded. Supabase keys stay in `server/`.
- `client/src/app/(protected)/`: protected pages, with a second session check in
  the layout. Call `requireUser()` in new server components before private reads;
  never rely on a layout alone to secure an API or server action.
- `server/db.py`: backend database client, separate from request-scoped Auth
  clients. Signing in one user cannot change another user's database client.

The browser stores access and refresh tokens in HttpOnly, SameSite=Lax cookies.
HTTPS deployments also use Secure cookies. Tokens are never returned in API JSON
or stored in localStorage. Flask verifies access tokens with Supabase `get_user`,
refreshes expired sessions, and rejects requests when verification is unavailable.
POST requests require an Origin matching `APP_ORIGIN` to prevent cross-site writes.

## Local setup

Use Python 3.11+ and the Node version required by the installed Next.js version.
From the repository root:

```bash
python3 -m venv server/.venv
source server/.venv/bin/activate
python -m pip install -r server/requirements.txt
```

Keep the existing credentials in `server/.env.local`. See `server/.env.example`:

```dotenv
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_KEY=your-backend-secret-or-service-role-key
APP_ORIGIN=http://localhost:3000
GROQ_API_KEY=your-groq-key
```

An optional `SUPABASE_AUTH_KEY` can hold a separate publishable key for Auth;
otherwise Auth uses `SUPABASE_KEY`. Neither key is sent to the frontend.
Environment variables take precedence, followed by `.env.local`, then `.env`.

In Supabase Authentication settings:

1. Enable the Email provider.
2. Set Site URL to `http://localhost:3000` and allow
   `http://localhost:3000/?confirmed=1` as a redirect URL.
3. Keep email confirmation enabled if you want verified addresses. Signup then
   asks the student to confirm their email and sign in. The default confirmation
   template works; returned URL fragments are discarded rather than used as a
   browser-side session. If confirmation is disabled, signup signs in immediately.
4. Configure SMTP for delivery to real students. Supabase's default mail service
   may limit delivery to authorized addresses and impose restrictive rate limits.

Supabase Auth handles login independently of the legacy `public.users` table.
Existing custom username/password accounts are **not** Supabase Auth accounts;
use an account from Supabase Authentication, or register with email/password.

The legacy chat persistence still references `public.users`. Before connecting
new Auth users to saved chats, migrate that table to use the verified Auth UUID,
make its legacy password column optional, and create matching profiles. The
current `server/schema.sql` does not perform that migration. Login and the
protected workspace do not require it.

Start Flask on port 5001 (port 5000 is commonly occupied by macOS AirPlay):

```bash
python server/main.py
```

In another terminal:

```bash
cd client
npm ci
npm run dev
```

Next.js defaults to Flask at `http://127.0.0.1:5001`. Override this with
`BACKEND_URL` in `client/.env.local` when needed. Use `http://localhost:3000`
in the browser, matching `APP_ORIGIN`. In local HTTP development, `localhost` and `127.0.0.1`
are both accepted on the configured port; production origins must match exactly.

## API

Call these through Next.js at `/api/...`; cookie handling is automatic. Do not send
a user ID to select the acting user.

| Browser endpoint | Method | Body | Access |
| --- | --- | --- | --- |
| `/api/register` | POST | `{ "email": "...", "password": "..." }` | Public, same-origin |
| `/api/login` | POST | `{ "email": "...", "password": "..." }` | Public, same-origin |
| `/api/logout` | POST | None | Same-origin; clears cookies and revokes refresh session |
| `/api/auth/me` | GET | None | Authenticated |
| `/api/new_chat` | POST | None | Authenticated |
| `/api/prompt` | POST | `{ "chat_id": "...", "prompt": "..." }` | Chat owner |
| `/api/zip_prompt` | POST | Multipart `zip` file | Authenticated |

`GET /new_chat` was changed to POST because it creates data. Other users' chat IDs
return 404. Any new Flask endpoint is private unless explicitly added to the
public endpoint list. Static assets and the authentication API are necessarily
reachable before login, but no other application page is public.

## Deployment

Deploy `client/` as the Next.js project and deploy Flask separately. Set
`BACKEND_URL` on Next.js to the Flask HTTPS origin. Set `APP_ORIGIN` on Flask to the
exact frontend HTTPS origin, and update Supabase's Site URL and allowed redirect
URL. Restart services after changing environment variables. There are no
`NEXT_PUBLIC_SUPABASE_*` variables or Supabase JS dependencies in this design.

Auth cookies belong to the frontend domain because the browser talks to the
same-origin Next.js API relay. Do not add a cookie Domain or broad CORS allowlist.
Do not cache authentication responses or protected page output.

The existing in-memory mentor/chat handles still require a single Flask process;
making those handles persistent across restarts/workers is separate from auth.
As with Supabase JWT sessions generally, signing out revokes refresh tokens but
an already copied access token may remain valid until its expiry.

## Verification

```bash
python3 -m unittest discover -s server/tests -v
cd client
npm test
npm run lint
npm run build
```

Automated tests mock Supabase and do not send email or create accounts. For a live
smoke test: visit `/workspace` signed out (redirect), register, confirm email,
sign in, reload `/workspace`, sign out, then open `/workspace` directly again.
Direct unauthenticated Flask requests to `/auth/me` and `/prompt` must return 401
(POSTs also need the configured Origin).

## Workspace documents

`POST /api/documents/extract` forwards one multipart `file` to Flask's
`POST /documents/extract`. It requires the existing session cookies and a valid
Origin. The backend accepts `.md`, `.txt`, and `.pdf` (case-insensitive), decodes
UTF-8/BOM-marked UTF-16 text, and extracts PDF text with `pypdf`.

The response is `{ "document": { "name", "type", "size", "text", "page_count" } }`.
`type` is `markdown`, `text`, or `pdf`; `size` is bytes and `page_count` is null
for text files. The `text` field is available in Flask for subsequent processing
and is returned to the workspace for preview. Markdown is displayed as plain
text, without interpreting embedded HTML. This endpoint does not persist files
or send their contents to an AI service; the current preview lasts until reload.

Limits: one file per request, 20 MiB per file, 200 PDF pages, and 500,000 extracted
characters. Flask/Next.js allow 21 MiB requests for multipart overhead. Unsupported
formats return 415, unreadable/empty/password-protected or image-only PDFs and
invalid text return 422, and oversized uploads return 413. OCR is not included.
Install the updated `server/requirements.txt` and restart Flask after updating.
