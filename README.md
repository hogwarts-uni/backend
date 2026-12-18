# Cloudflare Backend

Modular Cloudflare Workers backend using TypeScript, Hono, Vite, and `@ebichu-cc/auth`.

## Cloudflare account

All Cloudflare resources for this project (Workers, D1, R2, Durable Objects, etc.)
must be created in account `5cecff15026e2563fb5be47dece0997f`. The account ID is
configured as `account_id` in `wrangler.jsonc`; keep it unchanged and do not create
project resources in another account. The account ID is configuration, not a secret;
API tokens still belong only in `.dev.vars` / GitHub Environment secrets.

## Auth database

`wrangler.jsonc` binds the shared Cloudflare D1 database `auth` as `AUTH_DB`
(`database_id: c587dd5f-964d-49c4-8175-c6f2904a1e03`). The auth schema is owned by
the login worker / `@ebichu-cc/auth`; never run migrations against this database
from this repository.

## Suggested structure

- `src/index.ts`: Worker entry point, Hono app, and auth routes.
- `src/routes/`: HTTP route composition.
- `src/modules/`: domain modules.
- `src/lib/`: shared infrastructure adapters.
- `migrations/`: future project-owned D1 migrations (not the shared `auth` schema).
- `test/`: tests.
- `vite.config.ts`: Vite + Cloudflare plugin config.

Keep business logic independent from Hono request/response objects where practical. Bindings are injected through the Worker environment.

## Deployment

- Production Worker: `asfaloth-api-production`
- Custom domain: `https://asfaloth.ebichu.cc` (configured in `wrangler.jsonc` under
  `env.production.routes`)
- `pnpm run deploy` builds with `CLOUDFLARE_ENV=production` and runs `wrangler deploy`.
- GitHub Actions workflow `.github/workflows/deploy.yml` runs `pnpm run check`,
  `pnpm test`, and `pnpm run deploy` on pushes to `main` (and manually via
  `workflow_dispatch`).

Required GitHub secret: `CLOUDFLARE_API_TOKEN` (repository or `production`
environment secret). The account ID is pinned in the workflow/config to
`5cecff15026e2563fb5be47dece0997f`.

Cloudflare requirements for the custom domain:

- The `ebichu.cc` zone must be active in the same Cloudflare account
  (`5cecff15026e2563fb5be47dece0997f`).
- The API token needs Workers Scripts edit permission (and DNS edit permission
  if Wrangler should create/update the custom domain DNS record).
- If the domain is not attached automatically by deploy, add `asfaloth` (or the
  custom domain `asfaloth.ebichu.cc`) to Worker `asfaloth-api-production` in
  Cloudflare Dashboard → Workers & Pages → Settings → Domains & Routes.

## Local development

1. Install dependencies with `pnpm install`.
2. Copy `.dev.vars.example` to `.dev.vars` and use local-only values.
3. Run `pnpm run dev` (Vite dev server with the Cloudflare plugin), then open
   `http://localhost:5173/login` for the auth demo pages.
4. In Vite dev, the plugin shares local state with the ebichu login worker via
   `persistState.path = "../../.ebichu-state"` (the workspace default store / shared
   local D1 state).
5. Run `pnpm run check`, `pnpm test`, and `pnpm run build` before opening a PR.

`/api/*` adds CORS headers for `localhost` / `127.0.0.1` origins so the Flutter
web widget preview (random localhost port) can call the local dev server.

Do not point local development at production resources.

## Auth demo pages (React)

The backend also serves compact React SSR demo pages for trying
login/register/logout in a browser (responsive layout designed to extend with
future image/chat panels):

| Route | Page |
| --- | --- |
| `/` and `/login` | Login form |
| `/register` | Register form |
| `/profile` | Calls `GET /api/v1/me` with the stored bearer token, shows the current user, and has a logout button that calls `POST /api/v1/auth/logout` |
| `/builds` | Lists Android debug/release APKs archived in R2 under `builds/android/`, with download links and a `快速清理` action |

The demo stores the Bearer token in `localStorage` for illustration only; the
Flutter app should store it in platform secure storage. Run `pnpm run dev` and
open `http://localhost:5173/login`.

## Build artifacts page

`GET /builds` displays the APKs archived by the app CI workflow in the `asfaloth`
R2 bucket under `builds/android/debug/` and `builds/android/release/`. The page
has debug/release tabs showing each artifact's name, creation time, size, and
download link.

- Download links use `MEDIA_CDN_BASE_URL` when configured (staging/production:
  `https://cdn-asfaloth.ebichu.cc/...`); when unset (local/dev), they point to
  `GET /api/v1/builds/content?key=...`.
- `快速清理` calls `POST /api/v1/builds/cleanup` (requires Bearer login). It
  keeps the newest 1 debug APK and newest 2 release APKs and deletes all older
  objects under those two prefixes. Objects outside `builds/android/{debug,release}/`
  are never touched.

| Method | Endpoint | Auth | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/v1/builds` | Public | List debug/release APKs with download URLs |
| `GET` | `/api/v1/builds/content?key=...` | Public | Stream an archived APK (local/dev fallback) |
| `POST` | `/api/v1/builds/cleanup` | Bearer | Delete stale APKs using the keep rule |

## Posts / media API

Bindings: `ASFALOTH_DB` (`asfaloth` D1) and `ASFALOTH_R2` (`asfaloth` R2).
Staging and production share both resources. Staging/production set
`MEDIA_CDN_BASE_URL=https://cdn-asfaloth.ebichu.cc`; local dev leaves it unset so
`contentUrl` points at the authenticated local media endpoint
`GET /api/v1/photos/{photoId}/content` (reads from the R2 binding).

Project-owned migrations live in `migrations/` (never run auth-package
migrations from this repo):

```sh
pnpm run db:migrate:local   # ASFALOTH_DB --local --persist-to ../../.ebichu-state
pnpm run db:migrate:remote  # ASFALOTH_DB --remote (staging/production share this DB)
```

The `Migrate backend D1` GitHub Actions workflow (`workflow_dispatch`) runs the
remote migration with the `production` environment's `CLOUDFLARE_API_TOKEN` and
lists pending migrations first.

Endpoints (all require Bearer auth):

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `POST` | `/api/v1/uploads/photos` | Upload raw image bytes (JPEG/PNG/WebP, max 10 MiB) to R2 |
| `POST` | `/api/v1/posts` | Create post with 1-9 photo refs and manual per-photo calories |
| `GET` | `/api/v1/posts` | Cursor-paginated post feed ordered by time desc (`mine=true`, `from`/`to` Unix-second bounds) |
| `GET` | `/api/v1/posts/{postId}` | Single post |
| `PUT` / `DELETE` | `/api/v1/posts/{postId}/like` | Idempotent like / unlike |
| `GET` | `/api/v1/photos/{photoId}/content` | Authenticated R2 object stream (local/debug media) |

`GET /api/v1/posts` supports optional filters combined with cursor pagination:

- `mine=true`: only posts authored by the current user.
- `team=true`: only posts authored by members of any team the current user
  belongs to (team photo feed); returns empty when the user has no teams.
- `from` (inclusive) / `to` (exclusive): Unix timestamps in seconds.
- Invalid `mine`, `team`, `from`, or `to` values (or `from > to`) return `400`
  with `code: invalid-request`.
- Author `displayName` is the e-mail local part when available; raw e-mail is
  never returned.

## Teams API

Project-owned migration `migrations/0002_teams.sql` creates:

- `teams`: unique team name (`COLLATE NOCASE`), founder id, reusable invite code
  (unique), timestamps.
- `team_members`: `(team_id, user_id)` membership with join timestamp.

All team endpoints require Bearer authentication:

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `GET` | `/api/v1/teams` | Teams the current user belongs to, with members, invite code, `isFounder` |
| `POST` | `/api/v1/teams` | Create a team `{ "name" }`; creator becomes founder/first member |
| `POST` | `/api/v1/teams/join` | Join a team with reusable `{ "inviteCode" }` (idempotent) |
| `POST` | `/api/v1/teams/{teamId}/invite-code` | Founder-only invite code regeneration (old code invalidated) |

Team names are trimmed/normalized and unique case-insensitively (`409 team-name-taken`).
Member responses expose only id, displayName, and avatar summary (no raw email).
Invite codes are 8-character uppercase alphanumeric strings and can be used multiple
times until the founder regenerates them.

## Auth API (Bearer token for Flutter/mobile)

Responses from register/login/change-password return `{ user, token, expiresAt }`
with `Cache-Control: no-store`. Send the token as `Authorization: Bearer <token>`
and store it in platform secure storage on the client.

| Method | Endpoint | Request | Response |
| --- | --- | --- | --- |
| `POST` | `/api/v1/auth/register` | `{ "email", "password" }` | `201` `{ user, token, expiresAt }` |
| `POST` | `/api/v1/auth/login` | `{ "email", "password" }` | `200` `{ user, token, expiresAt }` |
| `GET` | `/api/v1/me` | `Authorization: Bearer <token>` | `200` `{ user }` or `401` |
| `POST` | `/api/v1/auth/logout` | `Authorization: Bearer <token>` | `200` `{ "success": true }` |
| `POST` | `/api/v1/auth/change-password` | bearer + `{ "currentPassword", "newPassword" }` | `200` fresh `{ user, token, expiresAt }` |

Login/register errors return `{ error, code }` using the stable `AuthError` codes
(`invalid-email`, `weak-password`, `email-taken`, `invalid-credentials`,
`invalid-session`).

Example preview with curl:

```sh
pnpm run dev
curl -X POST http://localhost:5173/api/v1/auth/register \
  -H 'content-type: application/json' \
  -d '{"email":"you@example.com","password":"password123"}'
curl http://localhost:5173/api/v1/me \
  -H 'Authorization: Bearer <token>'
```

## Windows temporary files

On Windows, keep temporary files/caches inside the workspace `.tmp/` (gitignored),
for example `TMP`/`TEMP=D:\git\asfaloth\.tmp` and `npm_config_cache=D:\git\asfaloth\.tmp\npm`.
If a tool cannot be redirected, use `D:\tmp\asfaloth\` and report the misbehaving
tool.
