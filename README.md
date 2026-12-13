# ZeceLaFP — Learn to solve it yourself

An AI programming mentor for UBB FMI students learning Fundamentals of
Programming. Students upload their lab work, write their solution in a
browser editor, and an AI mentor reviews the code as they type — pointing
out mistakes, asking guiding questions, and nudging them toward the answer
without giving it away.

Live at [zecelafp.ileab.com](https://zecelafp.ileab.com).

Pitch:
[Pitch](https://www.canva.com/design/DAHdg0Zj8NU/Xso0km94xj1OF0zwdgxTxg/edit).

## Contributors

Team **CapDeUsa**

- Ilea Bogdan
- Gheruha Maxim
- Stepanov Bogdan
- Dobre Ariana

## Tech stack

| Layer | Technology |
| --- | --- |
| Frontend | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS |
| Backend | Python Flask, Gunicorn |
| Auth | Supabase Auth |
| Database | Supabase (Postgres) |
| AI | Groq (`openai/gpt-oss-120b`) |
| Document parsing | pypdf |

## APIs

- **Supabase Auth** — email/password registration, login, logout, session
  verification and refresh (tokens are kept in HttpOnly cookies).
- **Supabase Postgres** — chat persistence.
- **Groq** — LLM completions powering the AI mentor's code reviews.

## Hosting

- **Frontend** — Cloudflare Pages (via the OpenNext adapter), `zecelafp.ileab.com`.
- **Backend** — Render (Gunicorn web service), `zecelafp-api.onrender.com`.

## Repo layout

- `client/` — Next.js frontend, including the same-origin API relay to Flask.
- `server/` — Flask backend: Supabase auth, document ingestion, and AI endpoints.

See [AUTH.md](AUTH.md) for setup, environment variables, and API contracts.
