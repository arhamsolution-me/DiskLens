# DiskLens Backend

The backend uses Supabase's publishable key (or legacy anon key) and user access tokens. Database queries should run with the authenticated user's token so PostgreSQL Row Level Security (RLS) remains in force. The service-role key is intentionally not used by this scaffold.

## Local setup

1. Copy `.env.example` to `.env` and set `SUPABASE_URL` plus `SUPABASE_PUBLISHABLE_KEY` (or `SUPABASE_ANON_KEY`).
2. Install dependencies with `npm install`.
3. Start the development server with `npm run dev`.
4. Open `http://localhost:3000/health` to check the local API.
5. Run `npm test`, `npm run lint`, and `npm run build` before opening a pull request.

`src/config/supabase.ts` exports a public client and `createUserSupabaseClient(accessToken)` for user-scoped database operations. The latter requires a verified Supabase user access token; do not pass an unverified token or a service-role key.

`src/middleware/user-auth.middleware.ts` verifies bearer tokens with Supabase Auth and attaches the verified user ID and token to the request. Pass that token to `createUserSupabaseClient` for database queries so RLS policies apply.

The project does not yet include database migrations or application tables. Add migrations and RLS policies before implementing table queries. The service-role key is not used by this backend; rotate any service-role key that has been exposed.
