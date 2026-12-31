# Genie: plan (agreed 2026-12-24)

Genie is a Galamane product. A Chrome extension reads a passport and fills visa portals.
The first portal adapter is the Royal Oman Police eVisa portal (`evisa.rop.gov.om`).

## Deadlines
- **Fri 2026-12-25: test build.** See the acceptance checklist below.
- **Mon 2026-12-28: final for the first client.** Live-portal validation, forgot/reset password (Resend), Gemini Arabic transliteration with a review step, Chrome Web Store (Unlisted) submission, and the client's answers built in as adapter defaults.
- **After delivery:** admin UI, self sign-up, step 3 uploads, more portals, applicant queue.

## Architecture
- npm-workspace monorepo, TypeScript everywhere.
  - `packages/profile`: portal-neutral Zod schema and types (ISO dates, ISO3 countries, sex M/F/X). Shared by the API and the extension.
  - `apps/api`: Vercel Functions: `POST /api/auth/login`, `POST /api/extract`, `GET /api/health`.
  - `apps/extension`: MV3 extension, `chrome.sidePanel`, built with Vite and CRXJS, panel in Preact.
- **The extraction API never knows about portals.** Portal adapters live in the extension (`portals/oman-evisa`): URL match, step detection, field map, value conversions, defaults.
- Infrastructure on Galamane's accounts: Vercel, Neon Postgres (Drizzle), Gemini (`@google/genai`), GitHub `galamine/Genie`.
- Env vars: `GEMINI_API_KEY`, `GEMINI_MODEL` (Flash tier by default), `DATABASE_URL`, `JWT_SECRET`.

## Auth and data
- Tables: `orgs`, `users` (email, bcrypt hash, role `genie_admin`/`org_admin`/`operator`, org_id, active), `extractions` (usage log: user, portal, duration, tokens, verified/review/flagged counts; **no personal data**), `password_resets` (used from Dec 28).
- Users are seeded with a CLI. JWT (jose) lasts 7 days. Every request re-checks `active`. Failed logins are rate-limited (5 per 15 minutes per email).
- Passport images are processed in memory only and never stored or logged. Panel data lives in `chrome.storage.session`. "New applicant" or logout clears it.

## Extraction
- Inputs: front and last page, **JPG/PNG/WebP only** (no PDF, no HEIC). The extension resizes to a 2000 px long side and re-encodes as JPEG at about 85%, to stay under Vercel's 4.5 MB body limit.
- Gemini Flash with structured JSON output, validated by Zod. Then the `mrz` package checks the check digits and the MRZ is compared with the printed page.
- Field status: `verified` (MRZ-backed and matching) / `review` (printed page only) / `flagged` (mismatch, check digit fail, unreadable, sanity rule).
- An expiry under 6 months away is `flagged` (can be confirmed).
- Names come from the printed page. The MRZ only checks them (it truncates at 39 characters).

## Panel layout (changed 2026-12-25)
**One step at a time**: Passport → Check → Fill, with the progress line as navigation. Check shows a red count while anything is flagged. Fill shows one card per portal page with its own results, and says so when details were edited after a fill. This replaced the single scroll below.

### First layout (2026-12-24, replaced)
Variant **B: single scroll**: ① passport images → ② check details (flagged first, then all fields collapsed) → ③ contact → ④ trip defaults (collapsed), with a **sticky footer** showing the detected portal step and the "Fill: <step>" button, blockers and results.

### Reading a passport (chosen from prototype, 2026-12-25)
Concept **C: scan, then reveal**. A gold beam sweeps the operator's own photos while the API works. Then six fields drop in with their real status and a count, and the panel continues to the check screen by itself (a click skips).
- The API replies once, at the end, so the scan never shows a percentage or claims a check has passed.
- A failed read stops the scan at once and shows the error card. Reduced-motion users get a still version.

## Panel and autofill rules
- One applicant at a time.
- 🔴 flagged fields block filling until edited or confirmed. 🟡 is advisory. Email and phone are required. Mother's name is required for step 2.
- Manual "Fill: <step>" button for the detected step. **Never clicks Next, Save or Submit.** Overwrites existing values, fills in page order, shows per-field results, has a Stop button.
- An empty surname flags Family Name. The operator chooses (use the last given name, repeat the given names, or type it).
- Marital status is guessed from the spouse name on the last page (review).
- Org defaults (`chrome.storage.local`): applying country OMAN, last destination OMAN, residence INDIA. Phone code +91.
- Indian passports: Latin text in the "(only in arabic)" fields. The portal drops the Arabic requirement for India. Other nationalities: suggested Arabic, filled only after the operator approves it (see "Agency accounts, second part").

## Refresh and interruption behaviour
- **The portal tab refreshes or navigates:** the side panel is a separate extension page, so it doesn't reload. Applicant data (`chrome.storage.session`) and login (`chrome.storage.local`) stay. The panel re-detects the step from the new page.
- **Refresh during a fill:** the fill loop runs in the panel, injecting one field at a time. The next injection fails because the frame has changed, so the panel stops, marks the remaining fields "not filled: page reloaded", and offers **Fill again**. A re-run is safe because filling overwrites. No automatic resume (the fill is always manual).
- **What the portal loses:** anything typed into the portal that wasn't submitted is lost on refresh. That's the portal's behaviour. Genie can simply re-fill.
- **Panel closed or reopened:** the data is still there. An extraction in progress when the panel closes is lost and must be re-run (one more Gemini call).
- **Browser closed:** applicant data is cleared (session storage). Login survives for 7 days.
- **Portal session timeout (about 30 minutes, per the page script):** the portal logs out. Genie keeps the data, so the operator logs back in and re-fills.

## Edge cases and failure modes

### On the portal page
| Case | Handling |
|---|---|
| Panel open on another tab or site | Fill disabled: "Open the eVisa portal". The content script only ever runs on `evisa.rop.gov.om`. |
| Several portal tabs open (the portal has its own multi-tab handler) | Fill targets only the active tab in the panel's window. The panel shows which tab. |
| Portal in Arabic (`lang=ar`) | Detect the step by **URL path plus the presence of key field ids**, never by heading text. The ids are the same in both languages. |
| Field read-only, disabled or preset (e.g. Nationality preset to INDIA by the sponsor) | Don't force it. Compare with the profile. If they differ, report "portal has X, passport says Y". |
| Portal JS clears a value after change (e.g. date of birth under 18 → "minor" dialog, field emptied) | After each field, **re-read the value to check it stuck**. If not, report it as "rejected by portal". |
| Portal dialog appears (restricted nationality, MOH fee notice, session warning) | Detect a visible jQuery UI dialog, pause the fill, and report "portal is showing a message". |
| Input filters (`alphaOnly`, `tdNumOnly`, `pobAllowChar`) work on keypress, so setting `.value` bypasses them | Adapter **sanitisers per field** that copy the portal's allowed characters (from `validations.js`). Invalid characters are removed and the field flagged, so the portal's own validation never rejects it on Next. |
| `maxlength` (place of birth 40, family name 51, given names 110, mother 60) | Never cut silently: flag "too long for portal (40)" and let the operator shorten it. |
| Date rules (issue date not in the future, expiry after today) | Checked in the panel before filling. The portal re-checks on Next. |
| Slow DWR calls or network | Small wait after each change. The verify-after-fill read catches anything that didn't settle. |
| **Portal updated, field ids changed** | When the page loads, the adapter checks that the expected ids exist. If any are missing, it shows "Genie may be outdated for this page" **before** filling, and Scan page gives us what we need to fix it. |
| Back to step 1 (the portal re-shows saved data) | Fill overwrites, so it's safe to run again. |

### Extraction
| Case | Handling |
|---|---|
| Blurry image, glare, MRZ cut off | Without a readable MRZ nothing can be `verified`: everything is `review` and the panel says "Retake photo recommended". |
| Wrong page uploaded (two fronts, the visa page, an Aadhaar card) | Gemini also returns the **page type**. A mismatch gives "this looks like the front page, not the last page" before any data is used. |
| Old or handwritten Indian passports, non-Indian passports | Extraction still runs. The neutral schema doesn't assume India. Lower confidence shows as `review`. |
| Gemini error, timeout, rate limit, quota or billing problem | One automatic retry, then a clear error. **The images stay in the panel**, so a retry needs no re-upload. Errors are recorded in the usage log (no personal data). |
| Names with hyphens, apostrophes or titles ("DR") | Kept as printed. The sanitiser handles what the portal won't accept. |

### Panel and session
| Case | Handling |
|---|---|
| "New applicant" pressed while the portal is mid-application | Confirm dialog: "This clears RAHUL NAIR's data". |
| Login expires during extraction | Keep the images, show login, retry automatically after login. |
| Backend offline | Extraction is unavailable, but **filling still works** with already-extracted data, because the fill never calls the backend. |
| Panel closed during a fill | The fill stops (it runs in the panel). Reopen and press Fill again. |
| Extension updated or reloaded mid-application | Chrome clears `storage.session`, so the data is lost and has to be re-extracted. Web Store updates apply when the browser is idle. |
| Shared PC or Chrome profile | Logout clears token and data. The panel header always shows who is logged in. |

### Operations
| Case | Handling |
|---|---|
| Old extension version in the field | `/api/health` returns `minExtensionVersion`. Builds below it show "update required" (a kill switch for a broken adapter). |
| Fixing adapters remotely | Non-personal **fill telemetry** in the usage log: step, field id, result (`filled`, `not_found`, `rejected`, `no_option`). Never values. |
| Cost runaway | Optional monthly extraction cap per org (`orgs.monthly_cap`). Null means unlimited. When it is reached, the panel covers the upload section as soon as it opens (`limitReached` from `/api/company`); an applicant already read can still be filled. |

## Portal facts (from the client's saved HTML)
- Java/JSP with jQuery and DWR, **not ASP.NET**. Changing a field doesn't reload the page. jQuery `change` handlers react to native events.
- Dropdown values are JSON: `{"countryNameEng","countryNameArb","countryISO3"}`. Countries match by ISO3. Doc type matches by `code` (`P`). Gender is `Male`/`Female`.
- Step 1 ids: `nationalityDataGson`, `issuingStateDataGson`, `passportNo`, `travelDocDataGson`, `issueDate`, `expiryDate`, `placeOfIssue`, `givenName`, `familyName`, `gender`, `dateOfBirth`, `countryOfBirthDataGson`, `placeOFBirth`, `prvTravelled` (left alone).
- Step 2 ids: `motherFirstName`, `maritalStatus`, `applicantApplyingCountryDataGson`, `applicantLastDepCountryDataGson`, `applicantEmail`, a phone widget (`country_selector`, `phoneNumber`, hidden `applicantPhoneNo`), `applicantCurrentResidenceCountry`.
- Dates are DD-MM-YYYY (jQuery UI datepicker, maxlength 10).
- Step 3 (later): file inputs `doc_<GUID>`, max 512 KB, jpg/jpeg/png/pdf, file name under 35 characters with no special characters, AJAX upload on change.
- The saved pages contain real personal data and **must not be committed**. Only anonymised copies go in as test fixtures.

## Test build acceptance checklist (Fri)
1. Workspace builds. Unit tests pass (MRZ, dates, country mapping, name rules).
2. API on Vercel, Neon migrated, client org and an operator seeded.
3. Extension loads unpacked. Login works against the deployed API.
4. Front and last page upload, extraction in about 10 s, statuses shown, blocking rules enforced.
5. Playwright: anonymised step 1 and 2 pages filled correctly (ISO3 dropdowns, DD-MM-YYYY, +91 phone, results list).
6. A usage row is written with no personal data.
7. README: install, login, known limitations.

## Open client questions
1. Is OMAN / OMAN / INDIA (applying / last destination / residence) their usual pattern?
2. Should the phone be the applicant's (+91) or the agency's (+968)?
3. Is Full Name always hidden for Indian applicants?
4. Do they process other nationalities?
5. Do they consent to passport images being processed by Google's Gemini API?
6. What goes in Family Name when the passport has no surname?

## To-do outside the code
- Galamane Chrome Web Store developer account.
- Galamane Vercel team, Neon org, and Google Cloud project for the Gemini key.
- Developer's own passport scans for manual extraction testing go in `samples/` (git-ignored).

## Signup, companies and admin portal (agreed 2026-12-25)
- **Signup needs an invite code.** Open signup was rejected: every read is billed to Galamane's Gemini key.
- The first person to use a new-company code gives the company name and becomes company admin (`org_admin`). They complete the profile after signing in (see "Company onboarding" below). Everyone else joins as `operator`. Creating the user, the company and using the code is one SQL statement.
- Codes: 12 random characters, stored as a hash, shown once, 7 days, limited uses, can be cancelled.
- Company profile: name, country, contact person, phone, email; optional licence or CR number and trip settings for the team. Trip settings changed in a browser win over the company's.
- Admin portal for `genie_admin` only, served at the API's home page. That role can only be given with database access.
- Turning a company or person off takes effect on their next request.
- Changing a password (or resetting it with `user-add.ts`) signs out every other device, through a session number in the token.
- Emails are not verified. Forgotten passwords use a code from an admin, so there is no email service.

## Company onboarding (agreed 2026-12-27)
- Signup is short: code, company name (new companies only), name, email, password. The name stays in signup so teammates see "Join Blue Travel" and the admin portal is readable from the start.
- After signing in, a company admin with an incomplete profile gets the company form as the first screen, with the contact person and email filled in from their login. **Later** skips it: a missing detail must never stop work. A reminder stays, and the form comes back the next time the panel opens. It never covers an applicant in progress.
- Operators see nothing about an incomplete profile, because they cannot fix it.
- Settings is a full page with a Back button. The applicant screen stays loaded underneath, so opening Settings loses nothing.
- The signup API still accepts the whole profile, for extensions installed before this. Deploy the API **before** giving out the new extension: the old API refuses a signup with only a company name.

## Admin portal redesign (agreed 2026-12-27)
- For Galamane staff only. A company admin view was considered and left for later.
- React, Vite, Tailwind, shadcn/ui, Recharts, TanStack Query and Table in `apps/portal`, built into `apps/api/public`: one Vercel project, one address, same content security policy. Page addresses come after `#`, so the server needs no routing rules.
- The dashboard leads with problems, not totals. Limits for "needs attention" are in the README.
- Audit log: every admin change and its audit row are one SQL statement (`lib/audit.ts`), so neither can exist without the other. New table `admin_audit`: run `db:push` **before** deploying, or every admin change fails.
- Activity and the audit log share `api/admin/logs`, because Vercel's Hobby plan allows 12 functions and that makes 12. The next endpoint has to join an existing one, or needs the Pro plan.
- Left out on purpose: CSV export, an autofill page, password reset links, dark mode, cost estimates.

## Client changes after the first demo (agreed 2026-12-28)

### Release 1: the last page is optional
- Only the front page is needed to read a passport. This replaces "front and last page" above. Deploy the API **before** giving out the new extension: the old API refuses a read with one image.
- Without a last page, the operator must type the mother's name and choose the marital status. Genie no longer assumes Single when it has not seen the page that names a spouse.

### Release 2: portal page 3, Required Documents
- **Passport copy:** Genie attaches the front page only, even when a last page was added.
- **Sponsor letter:** Genie writes name, nationality, passport number and date of birth onto the company's own letter, which is already signed and stamped. The operator confirms the four details before it is attached; a small preview opens on request. The client chose this over signing each letter by hand (told to us 2026-12-28).
- Letter values are in English as on the passport, except nationality, which is in Arabic (a fixed country list, no transliteration of names).
- **Photo:** the operator adds it in the portal. Genie shows a reminder.
- After attaching, Genie checks that each file name appears in the portal's table. It never clicks Next.
- The letter belongs to one company and is only sent to its signed-in users, never bundled in the extension or committed: it carries a signature and stamp. Galamane loads it with a script for now. It is served by the existing company endpoint (12-function limit).
- Before going live: a clean scan without the CamScanner watermark, and a test on the live portal by screen share. The saved page does not include the portal's upload script.

Built 2026-12-28, still to be proven on the live portal:
- New table `org_letters`: run `db:push` before loading a letter. The panel asks for `/api/company?letter=1` only on the documents page.
- Genie refuses to attach when the passport number shown on the portal page is not the applicant's, and never replaces a file that is already in a row.
- An approval covers exactly one letter: any edit to the four details, or a new scan, needs a new look.
- Arabic country names come from the portal's own nationality list. A country missing from it (for example Pakistan) has no filled letter: the operator adds it by hand.
- Portal dialogs are `position: fixed`, which the old check could not see. Fixed for all steps.

### Sponsor letter screen (agreed 2026-12-31)
- Galamane admins add, view, move, replace and remove letters on the company page. This relaxes the rule above: a letter is sent to its company's signed-in users and to Galamane admins. The script still works.
- JPG, PNG or PDF. The browser turns the file into one JPG before sending it. The PDF reader runs without WebAssembly, so the content security policy did not change.
- The portal and the extension draw the letter with the same code (`packages/profile/src/letter-draw.ts`).
- Replacing keeps no old copy. The audit log says added, moved, replaced or removed, and never holds the image.
- A missing letter shows in the admin portal and in the company's own portal, which only companies with agency accounts can open.
- Left out for now: companies adding their own letter, an earlier warning in the extension, and refreshing Genie panels that are already open.

## Agency accounts (accepted by the client 2026-12-30)
Replaces the client's Excel sheet for travel agencies. The client's requirements document is the scope; what follows is how it was built.
- **Off by default, per company.** Genie stored no passport details before this. Only a company that agreed gets it, through a switch in the admin portal that is written to the audit log.
- Client portal: the same site and login as the admin portal. The role decides what opens. Every ledger request refuses `genie_admin`, so Galamane staff cannot see passengers or accounts.
- One function: `GET /api/company?ledger=…` and `POST /api/company`, because of the 12-function limit. The code is in `lib/ledger.ts`.
- Tables: `agencies`, `passengers`, `ledger_entries`, `ledger_changes`, `ledger_settings`, and the column `orgs.ledger`. Run `db:push` **before** deploying, or every request that reads a company fails.
- Amounts are whole numbers of the smallest unit (paise, baisa), never decimals.
- An opening balance is an entry too, so it is corrected and kept in the history like any other. It cannot be cancelled, only set to zero.
- "One active charge per passenger" is a unique index, so two people cannot bill the same passenger at once. New entries carry an id from the browser, so a repeated request is saved once.
- Reading the same passport again within a day updates the first entry in the log.
- The charge and the statement keep the passenger's details as billed. Corrections change the charge, not the log.
- The PDF and Excel files are made in the browser from the numbers on the screen. Cancelled entries are left out of both.

The client's six answers were not filled in on the document we received, so our suggestions are built in: one currency (INR until changed), operators may record payments, passengers without an agency are marked No charge, statement header with name, logo, address and bank details, 90 days, and the opening date chosen per agency. **Confirm the currency before the first amount is recorded.**

## Agency accounts, second part (2026-12-31)
**Run `db:push` before deploying:** `agencies` gets the columns `usual_price` and `credit_limit`.
- **Import:** the sheet is read and checked in the browser, then sent as one request that saves every agency or none. The file itself is never uploaded.
- **Reset codes** instead of email: one use, 24 hours, stored as a hash, and a new code replaces the old one. Using one signs out every device and ends a login lock. No code can be made for a Genie admin.
- **Staff page:** a company admin can change operators of their own company only. Who becomes an admin stays with Galamane.
- **Usual price and credit limit** are kept in the change history. The limit warns and never blocks.

## Read only passports (2026-12-31)
**Run `db:push` before deploying:** `passengers` gets the column `read_only`. Then deploy, then give operators the new extension.
- **Why:** every read was logged as Not billed, so tests looked like unpaid visas.
- **Filled** = the passport number went into page 1. Later pages are often typed by hand, and a test under Not billed is cheaper to fix than a missed visa.
- The extension adds `fills=1` to a read to say that it reports fills. Without it a read is Not billed, so an old extension never hides a real visa.
- Nothing goes back to Read only: not a second read, a cancelled charge, or an undone No charge.
- The "filled" message is sent again with each fill until it arrives, and **Bill later** waits for it.
- Test reads still count towards the monthly limit.
- **Who owes what:** payments clear the oldest charges first. An opening balance is as old as its date. An advance is used up before anything counts as owed.
- **Monthly summary** goes by the date of the entry. Cancelled entries and opening balances are not counted.
- **Arabic in the PDF:** the PDF library puts Arabic words, numbers and brackets in the wrong order, so `accounts/arabic.ts` orders them. The Arabic font is loaded only when a statement needs it.
- **Arabic names:** suggested for passports that are not Indian. The approval belongs to the exact Latin and Arabic text, so any edit asks for it again. Without it, Genie fills Latin text as before.

Not started, because something is missing:
- **Portal pages after Required Documents:** needs the saved pages from the client. Keep them out of git.
- **Tax invoices:** needs the country, the tax rate and the invoice rules from the client's accountant.

## Invoice numbers and visa types (2026-12-31)
**Run `db:push` before deploying:** `ledger_entries` gets `visa_type` and `invoice_number`, and `ledger_settings` gets `last_invoice`. It then numbers the old charges, oldest first. Deploy, run `db:push` once more if anyone billed in between, then give operators the new extension.
- The client asked for a statement like the ones agencies get elsewhere: date, one invoice number per visa, visa type, name, passport number, nationality and amount.
- Numbers count per company, not per agency, so one agency's statement can skip numbers. The number is given in the same SQL statement as the charge.
- The visa type is chosen by hand and starts at 10 days, because Genie does not read it from the visa portal. Old charges, and charges from an older extension, say only "Visa" until an admin corrects them.

## Portal redesign (2026-12-31)
- Every page has the same head: title, one line on what it is for, actions, and tabs where a page has several parts. Tabs and filters are in the address, so they can be shared, and Back works. A typed search is not, because it can be a passenger's name.
- **One filter bar** (`components/filters.tsx`) for every list. It sits on top of its table: quick views with counts, search, labelled dropdowns, dates with ready-made periods, how many rows match, and Clear. On a phone the dropdowns are behind a **Filters** button.
- Company page: Overview, People, Invite codes, Activity, Sponsor letter, Settings. Agency page: Statement, Corrections, Details.
- Every list has the same pages under it (`components/pager.tsx`): which rows these are, page numbers, and 25, 50 or 100 rows, remembered in the browser. The statement too; its total is always of the whole period, and PDF and Excel always hold every entry.
