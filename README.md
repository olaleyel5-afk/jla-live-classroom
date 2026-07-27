# JLA Live Classroom — Web Edition

This is the Joyful Learning Academy Live Classroom, rebuilt as a standalone
website (previously a Claude artifact). The app itself — teacher/staff
accounts, live board, PowerPoint import, pupil sync, reactions — is
unchanged. What changed is the data layer: instead of Claude's built-in
artifact storage, it now runs on a real database (Supabase), so it can be
hosted anywhere, including Lovable.

## 1. Create a Supabase project (free tier is fine)

1. Go to [supabase.com](https://supabase.com) → New Project.
2. Once it's ready, open the **SQL Editor** and run the contents of
   `supabase-schema.sql` (in this folder) once. That creates the one table
   the whole app uses.
3. Go to **Project Settings → API**. You'll need two values:
   - **Project URL**
   - **anon public** key

## 2. Import into Lovable

1. Push this folder to a new GitHub repository (Lovable reads from GitHub —
   it can't import a zip directly).
2. In Lovable: **New Project → Import from GitHub**, authorize access, and
   select the repo.
3. Once it's imported, open the **Cloud panel → Secrets** in Lovable and add:
   - `VITE_SUPABASE_URL` = your Project URL from step 1
   - `VITE_SUPABASE_ANON_KEY` = your anon public key from step 1
4. Lovable will rebuild with those secrets available. Open the preview —
   Staff Room should show "Set up your administrator account" since the
   `staff` table is empty. That first account you create becomes the admin,
   exactly like before.

## 3. Local development (optional, if you want to test before importing)

```
npm install
cp .env.example .env   # then fill in your Supabase URL + anon key
npm run dev
```

## How the accounts and links still work

- **Admin/staff accounts**: created inside the app itself (Staff Room →
  first-run setup), stored as rows in the database — not hardcoded.
- **Teacher link**: `https://your-site.com/?role=teacher`
- **Pupil link**: `https://your-site.com/?role=pupil`
- **Per-class pupil link**: generated automatically once a class goes live,
  via the "Copy pupil link" button on the teacher board.

## Security note

This uses one open table with permissive access for the app's anon key,
matching the lightweight "shared passcode" trust model the app already
used — it is not bank-grade security. Don't store anything highly
sensitive in it. If you outgrow this, the natural next step is adding
Supabase Auth and row-level policies scoped to logged-in staff.
