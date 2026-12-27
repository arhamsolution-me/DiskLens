# DiskLens Backend

The backend uses a Supabase publishable key (or legacy anon key) to verify user tokens and a server-only service-role key for database operations after the API has authenticated the user or Agent and checked ownership. Never expose `SUPABASE_SERVICE_ROLE_KEY` to the frontend, Agent, logs, or source control. Database access through the service-role client bypasses RLS, so ownership checks in the services are required.

## Local setup

1. Copy `.env.example` to `.env` and set `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` (or `SUPABASE_ANON_KEY`), and the server-only `SUPABASE_SERVICE_ROLE_KEY`.
2. Install dependencies with `npm install`.
3. Start the development server with `npm run dev`.
4. Open `http://localhost:3000/health` to check the local API.
5. Run `npm test`, `npm run lint`, and `npm run build` before opening a pull request.

`src/config/supabase.ts` exports a public client for Supabase Auth verification, a service-role client for trusted backend operations, and `createUserSupabaseClient(accessToken)` for user-scoped RLS operations. The latter requires a verified Supabase user access token.

`src/middleware/user-auth.middleware.ts` verifies bearer tokens with Supabase Auth and attaches the verified user ID and token to the request. Pass that token to `createUserSupabaseClient` for database queries so RLS policies apply.

Apply the SQL migrations in `supabase/migrations/` before using the API. Keep the service-role secret in the backend deployment environment only, and rotate it immediately if it is exposed.

## Streaming uploads

The agent publishes final metadata during hashing and buffers unsent batches in
`data/uploads.sqlite` under the agent home. The Windows build uses the system
SQLite library. Other builds need SQLite headers and libsqlite3. All builds
need zlib. Keep the scanner and agent from the same release together.

For PostgreSQL COPY, set `DATABASE_URL` in the backend environment to a direct
or session-pooler PostgreSQL URL for the same project as `SUPABASE_URL`.
Use TLS with certificate verification and restart the backend. Keep this URL
out of the frontend. The role needs temporary table access and permission to
read scan jobs and write scan results. COPY uses temporary staging tables and
finalizes duplicate groups on completion. No permanent staging table is needed.

Without this variable the backend uses Supabase REST. To enable the optional
bulk RPC, run `node --env-file=.env scripts/apply-upload-migration.mjs` from
Backend with a migration-capable PostgreSQL connection. The fallback still
works without migration 007, with additional requests per batch.

Live upload snapshots are local to one backend process. The agent retries
sealed upload queues after restart. An interrupted directory walk or hash pass
requires a new scan. Do not delete the queue during a pending upload.

For an isolated Windows COPY check, install
`@embedded-postgres/windows-x64@17.12.0-beta.19` under `agent/build/pg-check`
with npm --prefix and run `node --env-file=.env scripts/check-copy.mjs` from
Backend. This uses a temporary Supabase account and scans C drive with hidden
files, system locations and package directories excluded. Results are stored
in an isolated local PostgreSQL cluster. Set DISKLENS_MIGRATION_ONLY=1 for a
local migration check without scanning.
