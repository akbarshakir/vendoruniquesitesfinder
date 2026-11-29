# Unique Sites Finder | LINKIFY

A standalone Netlify frontend plus a Supabase Edge Function. It does not modify the old Linkify Site Comparator.

## Files
- `index.html`, `style.css`, `app.js`: upload these three files to a new Netlify site.
- `database.sql`: run in the SQL Editor of Supabase project `doqlqkpezgqwjquzngxa`.
- `supabase/functions/unique-sites-finder/index.ts`: deploy as an Edge Function named `unique-sites-finder`.

## Setup
1. In Google Cloud Console, create a project and enable Google Sheets API.
2. Create an API key and restrict it to Google Sheets API.
3. In Supabase SQL Editor, run `database.sql`.
4. In Supabase Edge Function secrets, set:
   - `GOOGLE_SHEETS_API_KEY` = your restricted Google API key
   - `SUPABASE_SERVICE_ROLE_KEY` = the project's service role key
   Supabase usually provides `SUPABASE_URL` automatically. If not, set it to `https://doqlqkpezgqwjquzngxa.supabase.co`.
5. Deploy the Edge Function with JWT verification enabled. The function validates the signed-in user's token.
6. Create an administrator user in Supabase Authentication > Users.
7. Open the Netlify site, go to Settings, enter:
   - Supabase URL: `https://doqlqkpezgqwjquzngxa.supabase.co`
   - Supabase anon/publishable key from Project Settings > API
8. Sign in using the administrator user.
9. Set both Google Sheets to Anyone with the link > Viewer.

## Important notes
- Never put the service-role key or Google API key in frontend files.
- The anon key is designed for browser use. Tables have RLS enabled and no direct public policies.
- The Edge Function reads all spreadsheet tabs and looks for common website headers in the first 30 rows.
- Tabs without a recognized website header are skipped and listed.
- Master sync upserts domains but does not delete old master records if a source row is removed.
- Vendor scans replace that vendor's current vendor-site snapshot. Scan history remains.
- The current results response displays up to 500 unique sites per scan. The backend still stores the full vendor scan. For very large sheets, pagination can be added in a later iteration.
- Google Sheets API quotas and spreadsheet size limits still apply.
