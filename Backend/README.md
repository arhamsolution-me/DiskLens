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
