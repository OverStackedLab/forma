# Optional Supabase cloud saves

Forma still runs without an account or a backend. Local autosave, **Open File**,
and **Save to File** are unchanged. The optional toolbar **Cloud** dialog only
appears when the Supabase URL and a publishable API key are configured. Nothing
is uploaded until the user explicitly saves or updates a cloud copy.

## Project setup

1. In a Supabase project intended for Forma, apply the SQL migration in
   `supabase/migrations/` using the Supabase CLI or the project SQL editor.
2. Enable the Email provider (email/password) in Authentication. If email
   confirmation is enabled, configure email delivery for the environment and
   set the project's Auth Site URL and allowed redirects to the Forma URL.
3. Copy `.env.example` to `.env.local`. Set `VITE_SUPABASE_URL` and
   `VITE_SUPABASE_PUBLISHABLE_KEY` (the public `sb_publishable_…` client
   key). For a hosted build set the same variables at build time. **Never put a
   secret key, service-role key, database password or connection URL in Vite
   variables.** Rebuild/restart after changing environment variables.

See [Supabase API keys](https://supabase.com/docs/guides/getting-started/api-keys),
[password auth](https://supabase.com/docs/guides/auth/passwords), and
[row-level security](https://supabase.com/docs/guides/database/postgres/row-level-security).

## Save behavior

- **Save a new cloud copy** creates a private design. **Update cloud design**
  writes to the linked design shown in the dialog. To keep both, choose
  **Save a cloud copy**.
- The same account can refresh the browser and keep working on its linked draft.
  The link is stored alongside that browser's autosave, never in exported files
  or cloud snapshots. Importing a local file, starting a new design, or signing
  out breaks the link; opening from the cloud reconnects it to the saved revision.
- Cloud records store the versioned design envelope as JSONB, with separate owner,
  title and revision fields. RLS scopes reads/inserts to the signed-in owner;
  only the revision-checked database function can update a design. A conflict
  never silently overwrites either copy. Sign-out and network errors leave local
  work alone.
- No sharing, background sync, or cloud version history is provided.

The browser acceptance test uses a local SPA and mocked Supabase HTTP responses;
run it with `npm run test:e2e:cloud` (Chromium must be installed).

Test with two accounts before enabling on a hosted build: owner can save/open in
another session; the second account cannot list or directly read/update the first
account's design; reopen the same design in two tabs and verify the stale tab can
only save separately, not overwrite the newer revision.
