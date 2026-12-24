# Genie by Galamane

Genie reads a passport once and fills visa portal forms. Version 1 covers the **Royal Oman Police eVisa portal** (steps 1–2: Travel Document Details and Additional Details).

- **Chrome extension** (`apps/extension`): side panel with login, upload of the front and last pages, a review screen (verified / review / flagged), and a **Fill** button for the portal page that is open.
- **API** (`apps/api`): Vercel Functions. Login, passport extraction with Gemini and MRZ check-digit verification, usage log, telemetry, version kill switch.
- **Shared profile** (`packages/profile`): portal-neutral passport schema (ISO dates, ISO3 countries).

The full plan and decisions are in [docs/PLAN.md](docs/PLAN.md).

> Genie **never clicks Next, Save or Submit**. The operator checks the page and moves on themselves.

## Repo layout

```
apps/api/            Vercel Functions: api/auth/login, api/extract, api/health, api/telemetry
apps/api/lib/        gemini.ts (extraction), verify.ts (MRZ + rules), schema.ts (Drizzle), http.ts
apps/api/scripts/    user-add.ts (create users), extract-sample.ts (try Gemini on local scans)
apps/extension/src/  panel/ (Preact UI), content/ (fill engine), portals/oman-evisa.ts (field map)
apps/extension/test/ fixtures/ (anonymised portal pages), fill.e2e.test.ts, tools/ (smoke tests)
packages/profile/    shared Zod schema and date helpers
```

## Setup

Requires Node 22+.

```powershell
npm install
npm test          # unit tests + fill engine against the portal fixtures (Chromium)
npm run typecheck
```

### 1. Backend (Vercel + Neon + Gemini)

1. Create a Neon Postgres database and copy its connection string.
2. Copy `apps/api/.env.example` to `apps/api/.env` and fill in `DATABASE_URL`, `JWT_SECRET` (32+ random characters) and `GEMINI_API_KEY`.
3. Create the tables:
   ```powershell
   npm run db:push -w @genie/api
   ```
4. Create the first user. The password is printed **once**:
   ```powershell
   npm run user:add -w @genie/api -- --email operator@example.com --org "Galamane" --role org_admin
   ```
5. Deploy: import the repo in Vercel with **Root Directory = `apps/api`**, and set the same environment variables there. Note the deployment URL, e.g. `https://genie-api.vercel.app`.

Optional: try extraction on your own scans without the extension. Put the images in `samples/` (git-ignored) and run:

```powershell
npm run extract:sample -w @genie/api -- samples/front.jpg samples/last.jpg
```

### 2. Extension

```powershell
$env:GENIE_API_URL = "https://genie-api.vercel.app"; npm run build
```

Then in Chrome: `chrome://extensions` → turn on **Developer mode** → **Load unpacked** → choose `apps/extension/dist`. Pin Genie and click its icon to open the side panel.

The server URL can also be changed in the panel (login screen → *Server*, or *settings*).

## Using it

1. Sign in.
2. Drop, browse or paste (Ctrl+V) the **front page** and **last page** (JPG / PNG / WebP). Use ⇄ if they're swapped. Click **Extract details**.
3. Fix anything **flagged** (red). Check items marked **review** (yellow). Fill in the applicant's email and phone.
4. On the portal, go to *Travel Document Details* and press **Fill: Travel Document Details**. Check each result line, then press Next on the portal yourself.
5. On *Additional Details*, press **Fill: Additional Details**.
6. Press **New applicant** before the next passport. Applicant data also clears when the browser closes.

If the page reloads during a fill, Genie stops and says so. Press Fill again: it overwrites, so it's safe.

### Testing against a saved portal page

Genie also runs on `file:///` pages. In `chrome://extensions` → Genie → **Details**, turn on **Allow access to file URLs**, then open a saved step 1 or step 2 page.

## Tests

| Command | What it checks |
|---|---|
| `npm test` | MRZ / verification rules (Vitest), and the fill engine filling the anonymised step 1 and 2 pages in headless Chromium |
| `npm run smoke` | Loads the built extension in Chromium and drives the panel with a mocked API: login, upload, extract, review, edits, reload, new applicant |
| `npm run fixtures -w @genie/extension -- <step1.html> <step2.html>` | Rebuilds the fixtures from saved portal pages. It removes all values and **refuses to write** if any original value is still present |

## Privacy

- Passport images are processed in memory and are never stored. The usage log and telemetry hold **no personal data**: only counts, field ids and outcomes.
- Applicant data lives in `chrome.storage.session` (cleared when the browser closes). The login token lives in `chrome.storage.local` for 7 days.
- Secrets live only in Vercel environment variables, never in the repo or the extension.
- **Never commit** real saved portal pages or passport scans. `samples/`, `fixtures-private/` and `*.private.html` are git-ignored.

## Known limitations (test build)

- Only Oman eVisa steps 1–2. The passport upload step and later steps are filled by hand.
- The "(only in arabic)" name fields get Latin text, which the portal accepts for Indian passports. Arabic transliteration for other nationalities comes later.
- The character rules for name and place fields are conservative (letters and spaces) until the portal's `validations.js` is confirmed.
- No admin UI yet: users are created with `user:add`. Forgot-password arrives with the final build.
- No toolbar icon artwork yet (Chrome shows a default letter).
