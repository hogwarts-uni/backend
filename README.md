# Cloudflare Backend

Starter layout for a modular Cloudflare Workers backend using TypeScript and Hono.

## Cloudflare account

All Cloudflare resources for this project (Workers, D1, R2, Durable Objects, etc.)
must be created in account `5cecff15026e2563fb5be47dece0997f`. The account ID is
configured as `account_id` in `wrangler.jsonc`; keep it unchanged and do not create
project resources in another account. The account ID is configuration, not a secret;
API tokens still belong only in `.dev.vars` / GitHub Environment secrets.

## Suggested structure

- `src/index.ts`: Worker entry point and Hono app.
- `src/routes/`: HTTP route composition.
- `src/modules/`: domain modules (users, files, notifications, etc.).
- `src/lib/`: shared infrastructure adapters.
- `migrations/`: D1 migrations.
- `test/`: tests.

Keep business logic independent from Hono request/response objects where practical. Bindings are injected through the Worker environment.

## Local development

1. Install dependencies with `npm ci`.
2. Copy `.dev.vars.example` to `.dev.vars` and use local-only values.
3. Configure local D1/R2 resources in `wrangler.jsonc`.
4. Run `npm run dev`.

Do not point local development at production resources.

## Windows temporary files

On Windows, keep temporary files/caches inside the workspace `.tmp/` (gitignored),
for example `TMP`/`TEMP=D:\git\asfaloth\.tmp` and `npm_config_cache=D:\git\asfaloth\.tmp\npm`.
If a tool cannot be redirected, use `D:\tmp\asfaloth\` and report the misbehaving
tool.

## Auth integration TODO

This template does not assume the existing auth implementation's token format. Implement `requireAuth` only after documenting:
- access-token format and validation method;
- issuer/audience/expiry rules;
- refresh and revocation behavior;
- user identifier claim;
- required scopes/roles.

Never trust a client-supplied user ID as proof of identity.
