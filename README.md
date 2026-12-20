# My Reading Collection (installable app with cross-device sync)

A personal reading tracker for 30 books: page-based progress, ratings and reviews, statistics, a dashboard and the Knowledge Universe map. It is a static web app that installs on your phone (PWA) and can sync your data between devices through a free Supabase database.

- **No framework, no build tooling beyond one Node script.** `src/` is the app, `public/` holds icons and fonts, `scripts/build.mjs` writes `dist/`.
- **Works without cloud sync too.** If you skip Supabase, everything runs and saves on each device separately.

## How your data is stored

| Setup | Where progress lives | Same on phone and computer? |
|---|---|---|
| No Supabase configured | In the browser of each device (localStorage) | No |
| Supabase configured and you are signed in | On each device **and** in your private Supabase row | Yes, within seconds to a minute |

Browser storage alone cannot sync between devices, and it can be cleared by the browser. That is why the cloud database exists. Sign-in is only needed for syncing; the app itself opens and works without it.

## Setup (about 20 minutes)

### 1. Supabase (the database)
1. Create a free project at <https://supabase.com>.
2. Open **SQL Editor**, paste the contents of `supabase/schema.sql` and run it. This creates one table with Row Level Security, so each signed-in user can read and write only their own row. Signed-out visitors can access nothing.
3. **Authentication → Providers → Email** must be enabled. For the simplest setup turn **Confirm email** off; otherwise you must click the link in the confirmation email once.
4. Open **Project Settings → API** and copy the **Project URL** and the **anon / publishable** key. These two are safe in the browser. **Never use the `service_role` or secret key anywhere in this project.** The build refuses to run if it sees one.

### 2. GitHub (the code)
```bash
cd reading-tracker
git init
git add .
git commit -m "Reading tracker"
git branch -M main
git remote add origin https://github.com/YOUR-USER/reading-tracker.git
git push -u origin main
```
Create the empty repository on github.com first (private is fine). `.gitignore` already excludes `.env`, `dist/` and `node_modules/`. There are no secrets in this repository.

### 3. Vercel (the hosting)
1. At <https://vercel.com> choose **Add New → Project** and import the GitHub repository.
2. Framework preset: **Other**. Leave the build settings alone (`vercel.json` already sets build command `node scripts/build.mjs` and output directory `dist`).
3. Add two **Environment Variables**: `SUPABASE_URL` and `SUPABASE_ANON_KEY` (the values from step 1.4), for Production and Preview.
4. Click **Deploy**. Open the URL Vercel gives you.

### 4. Create your account and lock the door
1. In the deployed app open **Dashboard → Data & sync**, enter your email and a strong password, and press **Create account**.
2. Back in Supabase: **Authentication → Sign In / Providers → turn off "Allow new users to sign up"**. Now nobody else can create an account.

### 5. Bring over your existing progress (safe migration)
Your current progress lives in the browser storage of the version you have been using (the Claude artifact). A different web address has different storage, so move it once:
1. In the **old** version: **Dashboard → Data & sync → Export backup**, then **Copy** (or **Download file** where downloads are allowed).
2. In the **new** deployed app, signed in: **Data & sync → Import backup**, paste, **Import**, then **Replace**.
3. The import first saves your current data as a safety backup on that device. After importing, the data uploads to your cloud row automatically.
Nothing is deleted from the old version.

If two devices ever hold different progress, the app asks which version to keep and stores the other as a safety backup first.

## Install on your phone
- **iPhone (Safari):** open the site, tap **Share → Add to Home Screen → Add**. Open it from the new icon and **sign in once inside that icon** (an installed iPhone app has its own storage, separate from Safari). Your progress then loads from the cloud.
- **Android (Chrome):** open the site, tap the menu **⋮ → Install app** (or **Add to Home screen**), then sign in.
- **Desktop (Chrome/Edge):** use the install icon in the address bar if you want a window of its own.

## What works offline, and what does not
| Works without internet (after the first online visit) | Needs internet |
|---|---|
| Opening the app from the home screen | The very first visit |
| Updating pages read, totals, ratings, reviews, favourites | Signing in or creating the account |
| Dashboard, statistics, reading-time estimates | Syncing with your other devices |
| Knowledge Universe (built in the browser) | Receiving app updates |
| Export and import of backups | |

While offline, edits are kept on the device and marked "Waiting to sync". They upload automatically when you are back online. A banner shows when you are offline.

## Develop locally
```bash
npm install          # only needed for the tests (jsdom)
cp .env.example .env # optional; or export the two variables
node scripts/dev.mjs # builds and serves http://localhost:3000
npm test             # build checks, service worker, sync, conflict, offline, import/export
```
To test sync locally, set `SUPABASE_URL` and `SUPABASE_ANON_KEY` in your shell before running `node scripts/dev.mjs`.

## Security notes
- The anon/publishable key is designed to be public; Row Level Security is what protects your data. Keep it that way: do not disable RLS.
- Sign-in tokens are stored in the browser's localStorage, as is usual for single-page apps. Do not use the app on shared computers.
- `vercel.json` adds basic security headers. It does not set a strict Content Security Policy, because the app is a single file with inline scripts.

## What was tested, and what was not
Tested automatically (`npm test`): build output, refusal of secret keys, manifest and icons, service worker caching and offline fallback, sign-up/sign-in, first upload, second device pull, edits in both directions, conflict choice both ways, offline edits syncing later, backup export/import, and local-only mode.
Not tested here: real Supabase, real Vercel, real phones and browsers (install prompt, home-screen behaviour, layout on actual screens). Please check those after your first deploy.
