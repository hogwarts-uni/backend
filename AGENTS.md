# Backend Agent Instructions

## Stack
- TypeScript
- Cloudflare Workers
- Hono
- Vite + `@cloudflare/vite-plugin` (`pnpm run dev`)
- `@ebichu-cc/auth` for shared auth (D1 `AUTH_DB`); never run migrations against the `auth` database from this repo
- D1 / R2 / Durable Objects only through declared bindings

## Architecture
- Keep route handlers thin.
- Put domain behavior in `src/modules/<domain>/`.
- Validate untrusted input at the boundary.
- Use explicit interfaces for persistence and external services.
- Avoid adding a Worker or Durable Object for every feature; justify new runtime boundaries.
- Add migrations as new files. Never rewrite an already-applied production migration.
- Keep LLM provider calls server-side; never expose provider API keys to the client.

## Cloudflare safety
- All repositories belong to the `hogwarts-uni` GitHub organization.
- All Cloudflare resources for this project (Workers, D1, R2, Durable Objects, etc.) MUST be created in account `5cecff15026e2563fb5be47dece0997f`, configured as `account_id` in `wrangler.jsonc`. Do not switch accounts or create resources under another account.
- Do not access or mutate production resources unless a human explicitly authorizes the exact operation.
- Never print secrets or include them in logs.
- Keep local, staging, and production bindings separate.
- Destructive migrations require a reviewed plan and backup/rollback consideration.

## API
- Follow the `contracts` repository OpenAPI specification.
- Do not silently change response shapes or auth behavior.
- Update contract and tests when API behavior changes.

## Quality
- Add unit tests for domain logic and route behavior.
- Run `npm run check`, `npm test`, and `npm run build`.
- Report any checks that could not be run.

## Temporary files on Windows
- Keep temporary/scratch files under the workspace `.tmp/` (gitignored). If a tool cannot use the workspace path, use `D:\tmp\asfaloth\` and never intentionally write to `C:\Users\...\AppData\Local\Temp`.
- Redirect npm/cache directories with `npm_config_cache`, `TMP`/`TEMP` when running on Windows.

## Issue tracking
- New features and bug fixes must be tracked by a GitHub Issue in `hogwarts-uni/project` before implementation. Reference the issue in the PR.
