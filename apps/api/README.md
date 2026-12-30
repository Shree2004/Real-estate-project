# @re/api

The server behind the site and the admin panel: Fastify and Postgres. What the panel does, and why, is in `docs/admin-panel-plan.md`.

```bash
npm run dev                                       # from the root: the site and this, together
npm test                                          # about 15 seconds, on a database in memory
npm run check                                     # types and tests: Vercel runs this before each new version
npm run reset-login -w @re/api -- someone@email   # an Owner who lost phone and spare codes; stop the site first
```

It needs no settings on a laptop. The data is then in `.data/db`, kept by [PGlite](https://pglite.dev), a Postgres that runs inside Node; one program at a time can open it. With `DATABASE_URL` it uses a Postgres server instead, with the same queries. Online it runs as a Vercel function with a Neon database: the steps are under "Going online" in `docs/admin-panel-plan.md`. All settings are in `.env.example`.

| Path | Holds |
|---|---|
| `migrations/` | The tables. Files run once each, in the order of their names; add a new one rather than changing an old one |
| `src/db.ts` | The connection, either kind, and the migrations |
| `src/seed.ts` | The sample project, put into an empty database |
| `src/core.ts` | What the routes share: reading homes and settings, the activity list |
| `src/security.ts` | Passwords, sessions, phone codes |
| `src/vercel.ts` | The same server as a Vercel function; `npm run build` bundles it for `/api/index.mjs` |
| `src/app.ts` | The server: origin check, login and role for each route, errors |
| `src/routes/` | `public` (the site), `login`, `homes`, `enquiries`, `settings`, `alerts` (to phones and laptops), `copies` (backups) |

Every route under `/api/admin` needs a login, unless it is on the short list of open ones that the tests check. Roles and what they may do are in `packages/shared/src/admin.ts`, which the panel reads too. Money is whole rupees and room sizes are whole inches.
