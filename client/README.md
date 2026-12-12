# ZeceLaFP client

Next.js App Router, TypeScript, and Tailwind CSS. The Python Flask backend lives
in `../server/` and owns Supabase authentication and database access.

```bash
npm ci
npm run dev
```

Open http://localhost:3000. Start Flask separately with `python server/main.py`
from the repository root. `BACKEND_URL` defaults to http://127.0.0.1:5001; see
`.env.example` to override it.

See [Authentication setup](../AUTH.md) for Supabase configuration, environment
variables, the SQL update, API contracts, and deployment instructions.

- `/`: public landing page with login and registration.
- `/dashboard`: authenticated workspace.
- `src/proxy.ts`: route protection (Next.js 16 middleware).
- `src/app/(protected)/`: place new authenticated pages here.
- `src/app/api/[...path]/route.ts`: API relay to Flask.

```bash
npm test
npm run lint
npm run build
```
