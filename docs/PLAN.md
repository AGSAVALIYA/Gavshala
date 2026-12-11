# Sitaram Gavshala — Management App: Plan & Tech Stack

_Prepared 11 Dec 2026. Status: proposal — nothing is built yet._

## 1. Decisions at a glance

| Topic | Recommendation |
|---|---|
| **App name** | **ગૌ ચોપડો (Gau Chopdo)** — "the Gavshala's digital account book" |
| **Hosting** | **Cloudflare** (Workers + D1 database + R2 file storage) |
| **Running cost** | **₹0/month** while building and piloting; **≈ ₹450/month ($5)** recommended from go-live; plus a domain name once a year |
| **Login** | **Mobile number + 6-digit PIN** (like a UPI PIN). No SMS, no email, no cost. Accounts are created by an admin. |
| **App type** | One web app that installs on the phone home screen like an app (PWA). No Play Store needed. |
| **Languages** | Gujarati (default) and English, switchable any time |
| **Code** | TypeScript everywhere: React + Vite (screens), Hono (server), Drizzle + SQLite/D1 (data) |
| **Accounting scope** | An operational register, **not** a replacement for the CA's Tally books. Everything exports to Excel for the CA. |
| **Audit trail** | Every create / edit / cancel is recorded with who, when, before and after. Money records are never deleted, only cancelled with a reason. |

The three things I would not compromise on: (1) screens a village volunteer can use without training, (2) no record can be changed silently, (3) the trust owns its data and can download all of it at any time.

---

## 2. Name and logo

**Recommended: ગૌ ચોપડો — Gau Chopdo.** Every Gujarati household and shop knows the red *chopdo* — the book where the accounts are written and which is worshipped on Diwali. People already say "ચોપડામાં લખી નાખો". The name tells a villager exactly what the app is: the place where everything about the Gavshala is written down, honestly, for all to see.

Full title in the app: **સીતારામ ગૌશાળા · ગૌ ચોપડો**. Line under it: _સીતારામ ગૌશાળાનો ડિજિટલ ચોપડો_.

Alternatives if the trustees prefer another tone:

| Name | Meaning | Note |
|---|---|---|
| ગૌધન (Gaudhan) | "cattle wealth" | Covers both cows and money; more formal |
| ગૌ સેતુ (Gau Setu) | "bridge" | Connects volunteers, trustees, donors |
| સીતારામ ગૌ સેવા | "service of the cow" | Safest and most generic |

**Logo concept** (draft in `brand/logo-icon.svg`): a calm cow face with a tilak on the cover of a red chopdo, with the stitched border of a cloth-bound book. It stays readable at the size of a phone icon.

![Logo preview](../brand/logo-preview.png)

Colours: chopdo red `#8E1B1B` (brand), cream `#FBF1DC`, saffron `#F2A33A` (highlights), tilak `#E4572E`. This is a first concept; it can be refined once the name is chosen.

---

## 3. Who uses it, and how it stays easy

### Roles (starting set — editable by the admin)

| Role | Can do |
|---|---|
| **Admin** | Everything, plus users, roles, settings |
| **Trustee / Stakeholder** | See everything including salaries, bank and FDs; approve |
| **Treasurer / Accountant** | Bank statements, assets, expenses approval, slip books, salaries |
| **Manager (per location)** | Cattle register, expenses, staff at their location |
| **Doctor** | Add medical expenses, cattle movements (illness, death), treatment notes |
| **Dhun Mandal lead** | Programs, donations, expenses and equipment of their mandal |
| **Volunteer** | Own slip books, own expenses, members directory |

Permissions are a fixed list in the code (for example `expense.add`, `expense.approve`, `salary.view`, `bank.import`). A role is a set of those permissions, optionally limited to a unit (one location or one mandal). Admins can make new roles on a settings screen — no code change.

### UX rules (the "super easy" priority)

1. **Phone first.** Designed for a low-cost Android phone on slow 4G. Works on a laptop too for the treasurer.
2. **Home screen = a few big picture tiles**, only the ones that person is allowed to use. A volunteer sees 4 tiles, not 20 menu items.
3. **One question per screen.** Adding an expense is: amount → pick a picture (ચારો / દવા / લાઈટ બિલ…) → take a photo of the bill → Save. No long forms.
4. **Pictures with words, never words alone.** Custom icons drawn in the same style as the logo: cow, calf, buffalo, fodder, medicine, electricity, water, slip book, bank, FD, cash, dholak, land, salary.
5. **Almost no typing.** Number pad for amounts, pick lists for everything else, today's date and the user's own unit filled in already. Notes can be spoken using the keyboard's mic.
6. **Amount shown in Gujarati words** before saving ("પાંચ હજાર રૂપિયા") to catch an extra zero.
7. **Village Gujarati**, not office Gujarati. Wording to be reviewed by an actual volunteer.
8. **Clear result.** Big green tick after saving; mistakes can be corrected (and the correction is recorded).
9. **Colour is never the only signal.** Money in = green + ▲, money out = red + ▼.
10. **Share to WhatsApp** for any report or receipt, because that is where everyone already is.
11. **Weak network:** the app opens from the phone's cache; photos are shrunk on the phone to about 200 KB before upload. (Full offline entry is a later phase.)

Before building all modules, a clickable prototype of the 3 most-used screens should be tried by 2–3 real volunteers. Their confusion is cheaper to fix then than later.

---

## 4. Tech stack and hosting

### Why Cloudflare

Requirement was "cheapest **and** reliable". Compared options (prices checked on official pages, Dec 2026):

| Option | Monthly cost | Problem for us |
|---|---|---|
| **Cloudflare Workers + D1 + R2** ✅ | ₹0 free; $5 paid | Free plan allows only 10 ms CPU per request (fine for normal use; see below) |
| Netlify + Netlify Database | ₹0 for 300 credits; $9 for 1,000 | Free credits are a hard limit; each production deploy costs 15 credits, and database compute and bandwidth also use credits. Risk of the site stopping mid-month. |
| Supabase | ₹0, or $25 Pro | Free projects pause after 1 week of low activity and have no automatic backups. Reliable only at $25/month. |
| Neon Postgres + separate host | ₹0 | Two vendors; free plan restore window is only 6 hours; database sleeps after 5 min (slow first request) |
| Own VPS | about ₹400–600 (my estimate) | Someone must patch, back up and monitor a server forever. One machine = one point of failure. |

What Cloudflare's free plan gives (verified):

- **Workers (app server):** 100,000 requests/day. Static files (the app's screens) are free and unlimited.
- **D1 (database):** 500 MB per database on free (10 GB on paid) — text records only, so years of entries; 5 million rows read/day, 100,000 rows written/day. Built-in point-in-time restore ("Time Travel"), always on: 7 days on free, **30 days on paid**.
- **R2 (photos and files):** 10 GB free, no download charges. At ~200 KB per photo that is about 50,000 bill and slip photos.

For scale: a busy day for this Gavshala might be a few hundred entries. That is under 1% of the free limits.

**Recommendation:** build and pilot on the free plan. At go-live move to **Workers Paid ($5 ≈ ₹450/month)** for two reasons: 30-day data recovery instead of 7, and no 10 ms CPU ceiling (PIN checking and the nightly backup need a little more). If the trust prefers to stay at ₹0, it will work; I would just keep an eye on it.

**What the $5 plan includes** (official figures; the "for us" column is my estimate):

| Included each month | For us that means |
|---|---|
| 10 million requests (then $0.30 per million) | About 1,000 people using the app every day |
| 50 million database rows written, 25 billion read | Millions of entries a month; we expect a few thousand |
| 5 GB database, up to 10 GB per database (then $0.75/GB) | Roughly 2–5 million entries with their history — decades |
| R2: 10 GB of files free (then about $0.015–0.02 per GB) | 50,000 photos free; every 50,000 more ≈ ₹15/month |

Photo storage is the first limit we would reach, and it is the cheapest one. The paid plan does not stop at a limit; it bills the small extra rate.

Other costs: a domain name (roughly ₹700–1,500/year depending on `.org` / `.in`; the free `*.workers.dev` address works until then). SMS/OTP: ₹0 because we do not use it.

### The stack

| Layer | Choice | Why |
|---|---|---|
| Language | TypeScript | One language for screens and server; errors caught before deploy |
| Screens | React + Vite, installable PWA | Most widely known; easy to find a volunteer developer in Gujarat later |
| Styling / components | Tailwind CSS + shadcn/ui | Accessible building blocks we restyle with large touch targets |
| Server | Hono on Cloudflare Workers | Small, fast, built for Workers; one deployable unit with the screens |
| Database | Cloudflare D1 (SQLite) + Drizzle ORM | Relational, so money reports are plain SQL; migrations kept in git |
| Files | Cloudflare R2 (private; served only through the app after a permission check) | Bill photos, slip photos, statements, land papers |
| Validation | Zod (same rules on phone and server) | |
| Languages | i18next; Gujarati font Anek Gujarati or Noto Sans Gujarati, self-hosted | |
| Excel in / out | SheetJS, in the browser | Statement import and every report export |
| PDF statements | pdf.js in the browser (opens password-protected PDFs) | Statement never needs heavy server work |
| Charts | Recharts | |
| Tests | Vitest for money / duplicate / cattle-count logic; Playwright for 4–5 key flows | |
| Deploy | Push to GitHub `main` → auto deploy; every branch gets a preview link | |

### Why mobile + PIN and not OTP

SMS OTP in India needs DLT registration (paperwork, days of approval, one-time fees quoted around ₹5,000–5,900) and then ₹0.12–0.20 per SMS. WhatsApp OTP is about ₹0.115 + GST per message and needs a Meta Business setup. Neither is needed: villagers already use a PIN for UPI. Rules: 6-digit PIN, admin creates the account and first PIN, user changes it on first login, 5 wrong tries locks for 15 minutes, the phone stays logged in for 90 days, admin can reset a PIN. WhatsApp OTP can be added later for "forgot PIN" if wanted.

### Things deliberately **not** in the design

No microservices, no separate mobile apps, no double-entry accounting engine, no workflow engine, no per-field permission system, no AI in the core. Each can be added later if a real need appears.

---

## 5. Building blocks shared by every module

These five ideas are what keep the system small and easy to extend.

1. **Units.** Everything belongs to a unit: `Virdi Gavshala`, `Nandishala`, `Dhun Mandal 1/2/3`, `Trust (general)`. Adding a fourth mandal or a third location is adding one row. Reports can show one unit or all combined. A person can belong to many units.
2. **People.** One list of all people — trustees, volunteers, doctor, hired staff. A person _may_ have a login; many will not need one.
3. **One expense screen** used by volunteers, doctor, managers and mandals. Only the default category and unit differ.
4. **Master lists in the database, not in code:** expense categories, cattle types, movement reasons, payment modes, donation purposes, responsibility areas, land uses — each with Gujarati name, English name and icon. Admin can add or hide items.
5. **Audit log.** One table. Every change writes a row in the same database transaction as the change itself: who, when, what record, old values, new values, device. Every record has a "History" button. Financial records have no delete — only "Cancel" with a reason.

Attachments (photos, PDFs) are one shared mechanism that any record can use.

---

## 6. Modules (your 10 points)

### 6.1 Bank accounts and statement upload _(point 1)_

- Any number of bank accounts. Each has name, bank, account number (masked on screen), type, opening balance.
- **Upload flow:** choose account → choose file → preview → confirm.
  - **Excel / CSV first** (every Indian net-banking site offers this download, and it is the most accurate). The app finds the header row and the Date / Description / Ref No. / Debit / Credit / Balance columns by itself. The mapping is saved per account, so the next upload is one tap. A new bank format needs no code change.
  - **PDF second:** text PDFs read in the browser, including password-protected ones. Scanned (photo) PDFs are not supported at first.
- **Duplicate handling** (statements can overlap or be uploaded twice, in any order):
  - Each line gets a fingerprint from account + date + amount + debit/credit + reference no. + cleaned description + running balance.
  - Identical lines inside one statement (two ₹500 UPI credits on the same day) are kept apart by their order.
  - The preview says: **"42 new, 18 already present"**. Only new ones are saved.
  - Re-uploading the very same file is detected by file hash.
- **Checks:** opening balance + lines = closing balance; warning if dates are missing between two uploads ("12–18 Aug not uploaded").
- **Bank status:** balance of every account as of the last uploaded date, and how old that is.
- Every upload is a batch: the original file is kept, and the batch can be undone.
- **Matching** (simple): tag a bank line with a category, or link it to an expense, a donation, a salary payment or a subsidy receipt. Rules like "description contains X → category Y" can be saved.

### 6.2 Assets _(point 2)_

- **Fixed deposits:** bank, FD number, principal, interest rate, start date, maturity date, maturity amount, receipt photo, status (active / matured / renewed / closed). Reminder 30 and 7 days before maturity.
- **Cash in hand:** worked out from cash donations collected minus cash handed over, per person (see slip books).
- **Dashboard:** bank balances + FDs + cash in hand = total, with one line per item. Other assets (vehicle, equipment) as a simple list.

### 6.3 Expenses _(points 3, 4, 10)_

- Fields: amount, date, category (picture), unit, paid how (Gavshala cash / own pocket / bank / UPI), vendor (optional), bill photo, note.
- Status: Entered → Approved / Rejected. Whether approval is needed, and above what amount, is a setting.
- "Paid from own pocket" expenses show as owed to that person until marked paid back.
- **Doctor** uses the same screen with "દવા / સારવાર" preselected.
- Views: by category, by unit, by person, by month; export to Excel.

### 6.4 Dhun Mandals _(point 4)_

- A mandal is a unit with members (a person can be in several mandals).
- **Programs:** date, place, host, type of event, donation received (cash / online), members who attended.
- **Expenses:** the same expense screen, unit = that mandal.
- **Equipment:** simple list (item, bought on, cost, condition, with whom).
- Per-mandal summary: programs, collected, spent, net given to the Gavshala.

### 6.5 Cattle count _(point 5)_

- Cattle types are a list (ગાય, વાછરડું, નંદી/બળદ, ભેંસ, પાડો …) with a flag "counts for government aid".
- The register is a list of **movements**: date, location, type, **+ or −**, number, reason, note, optional photo.
  - **+** reasons: birth, rescued/brought in, donated, moved from other location.
  - **−** reasons: death, given away, moved to other location.
  - A move between Virdi and Nandishala is one entry that writes both sides.
- The count for any day is calculated from the movements, so the day-wise table can never disagree with the entries.
- **Reports:** day-wise count for a month or any date range, by location and type; chart; Excel and print/PDF.
- **Government aid (₹30 per animal per day):** rate, eligible types, per-institution cap and claim period are settings. The app shows "eligible animal-days × rate = expected amount" for a period, records each claim and the amount actually received, and shows what is pending.

What I could confirm about the scheme (Mukhyamantri Gau Mata Poshan Yojana), **from a secondary source only — the official portal was down when I checked**: ₹30 per animal per day for cows and buffaloes; only trusts registered under the Public Trust Act; maximum 3,000 animals per institution; application on the iKhedut portal, then a printout with documents to the Deputy Animal Husbandry Officer within 21 days; branches in different villages with separate land records can claim separately (relevant for Virdi and Nandishala). The claim period and exact register format were not clear. **Please share the form and register you submit today** and the report will be made to match it exactly.

### 6.6 Members, organisation chart and responsibilities _(point 6)_

- **Directory** visible to every logged-in user: photo, name, mobile, role in the trust, units. Tap to call or WhatsApp.
- **Organisation chart:** tree from "reports to" links, drawn automatically.
- **Responsibilities:** a list of areas (ચારો, લાઈટ, પાણી, દવાખાનું, બાંધકામ, હિસાબ, પાવતી બુક, ધૂન મંડળ …) per location, each with a main person and a backup. The answer to "who looks after fodder at Nandishala?" is one screen.
- A simple to-do list with an assignee and due date can be added later if wanted; it is not in the first build.

### 6.7 Slip books _(point 7)_

- **Book:** book number, serial from–to (e.g. 1–100), cycle (e.g. 2026-27), given to whom, given on, status (in stock / issued / returned / archived). A book can be moved to another volunteer, with history.
- **Volunteer's digital book:** a grid of the slip numbers, coloured: empty / filled / cancelled. Tap a number → amount, donor name, village, mobile (optional), purpose, **payment mode** (cash / UPI / card / cheque / bank transfer) with reference number, photo of the slip, optional payment screenshot.
- A torn or spoiled slip is marked **cancelled** with a photo, so every number is accounted for.
- **Cash handover:** the volunteer records "gave ₹X to treasurer" or "deposited in bank"; the treasurer confirms. The app always shows how much cash is with each volunteer.
- **Live combined view** for stakeholders: total by book, volunteer, payment mode, purpose, date; slips not yet used; numbers skipped.
- **Yearly cycle (March):** "Close cycle" walks through each book — returned? every number filled or cancelled? cash settled? — then archives it. Archived books stay readable but cannot be edited. A book can also be archived at any other time.
- Online donations that never had a paper slip (direct bank transfer, QR) are entered as donations without a book.
- Optional later: if the trust has 80G approval, capture donor PAN and export the yearly donor statement (Form 10BD, due 31 May).

The new books go out around April 2027, so this module should be live before March.

### 6.8 Staff and salaries _(point 8)_

- Hired people: role, location, joining date, monthly salary, payment mode.
- Monthly salary sheet: generate for the month, record paid date and mode, advances and deductions.
- Visible only with `salary.view`. In general expense reports others see one total line "Salary", not names and amounts.

### 6.9 Land _(point 9)_

- **Locations:** Virdi Gavshala, Nandishala (more can be added), with map position.
- **Parcels:** survey number, area (vigha / guntha / acre / sq m), owned / leased / donated, papers (7/12, 8-A) as attachments.
- **Use:** each parcel split into uses — cow shed, fodder crop (which crop, which season), godown, water, housing, open — with area and note.
- **Map (your idea):** a map with the two places; a tap shows that place's cattle count, staff, land and month's expense, and "both together" on top. Leaflet + OpenStreetMap, no cost. Scheduled for the last phase.

---

## 7. Data model (main tables)

```
Core      people, users, sessions, roles, role_permissions, user_roles(unit?)
          units, unit_members, master_items, settings, attachments, audit_log
People    responsibility_areas, responsibility_assignments, staff, salary_payments
Money     bank_accounts, statement_imports, bank_transactions, match_rules
          fixed_deposits, other_assets
          expenses, donations, slip_books, cash_handovers
Cattle    cattle_movements, aid_claims
Mandal    programs, program_attendance, equipment
Land      locations, land_parcels, land_uses
```

Conventions: every table has `id`, `created_at`, `created_by`, `updated_at`; money is stored in paise as whole numbers (no rounding errors); dates in IST; cancelled records keep `cancelled_at`, `cancelled_by`, `cancel_reason`. A slip is a `donations` row with `book_id` + `slip_no` (unique together).

---

## 8. Safety of the data

- HTTPS everywhere; PINs stored only as salted hashes; lockout on wrong tries.
- Files are private; every download passes a permission check.
- Backup and restore, by what can go wrong:

| What goes wrong | How it is recovered | What is lost |
|---|---|---|
| One wrong entry or edit | The record's History screen: correct it or bring back the old values | Nothing |
| A bug or bad update damages many records | **Time Travel:** rewind the database to any minute in the last 30 days (7 on free) | Entries made after that minute |
| Problem noticed after 30 days | **Nightly copy** kept in R2 (30 daily + 12 monthly + yearly): load it beside the live database and copy back what is needed | Up to 1 day |
| Cloudflare account lost or locked | **Weekly automatic copy outside Cloudflare** (trust's Google Drive), database + photos | Up to 1 week |
| A photo deleted or replaced | Not possible: the app never deletes files and a lock rule on the bucket blocks delete and overwrite | Nothing |

  Limits to know: Time Travel rewinds the **whole** database in place (it cannot restore one table or make a copy), so it is for disasters, not single mistakes; the rewind itself can be undone. It is one command run by a technical admin, not a button. Photos have no point-in-time restore, which is why they are locked and copied off-site. An admin "Download everything" button (Excel + files) is also provided.
- A restore is practised once at go-live and once a year. An untested backup is not a backup.
- The Cloudflare, GitHub and domain accounts should be registered on a **trust-owned email with two admins and 2-step login**, not on one person's personal account.

---

## 9. Build order

Each phase ends with something people can use. Order is by daily value and by the March slip-book deadline.

| Phase | What | Result |
|---|---|---|
| **0. Foundation** | Project setup, deploy pipeline, login, people / users / roles / units, Gujarati + English, audit log, icon set, home screen. Prototype tested with 2–3 volunteers. | People can log in and see the directory |
| **1. Daily register** | Members + org chart + responsibilities; expenses (all units, doctor, mandals); cattle register with day-wise report | Daily work is digital |
| **2. Donations** | Slip books, digital slips, cash handover, combined view, cycle close; dhun mandal programs + equipment | Ready before the April 2027 book cycle |
| **3. Finance** | Bank accounts, statement upload with duplicate handling, matching; FDs and assets dashboard; staff and salaries | Trustees see the full money picture |
| **4. Extras** | Land module, map, aid-claim tracking polish, WhatsApp share, offline entry | |
| **Later, if wanted** | Per-animal records with tag numbers and treatment history; medicine stock; 80G / Form 10BD export; AI reading of scanned statements; to-do tasks | |

---

## 10. What I need from you

These do not block starting Phase 0, but they change details:

1. **Name:** is "ગૌ ચોપડો" fine, or one of the alternatives?
2. **Banks:** which banks are the accounts in? One sample statement per bank (Excel if possible; numbers can be blacked out) lets the import be tested on real formats.
3. **Government aid:** a copy of the form / register you submit now, and how often you receive the money.
4. **Users:** roughly how many people will log in, and do most have a smartphone?
5. **Expense approval:** should someone approve expenses? Who, and above what amount?
6. **Cattle:** only counts, or do you also want each animal recorded with its tag number?
7. **80G:** does the trust have 80G approval (so donors need PAN-based receipts)?
8. **Accounts:** a trust-owned email to register Cloudflare and the domain.

---

## Sources

Hosting and pricing (official pages, read 11 Dec 2026):
[Cloudflare Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/) ·
[Workers limits](https://developers.cloudflare.com/workers/platform/limits/) ·
[D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/) ·
[D1 limits](https://developers.cloudflare.com/d1/platform/limits) ·
[D1 free-tier enforcement](https://developers.cloudflare.com/changelog/post/2026-09-01-d1-free-tier-limit-enforcement/) ·
[D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/) ·
[R2 pricing](https://developers.cloudflare.com/r2/pricing/) ·
[Netlify pricing](https://netlify.com/pricing) ·
[Netlify credit plans](https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/credit-based-pricing-plans/) ·
[Supabase pricing](https://supabase.com/pricing) ·
[Supabase project pausing](https://supabase.com/docs/guides/platform/free-project-pausing) ·
[Neon pricing](https://neon.com/pricing)

OTP costs (vendor blogs — indicative only):
[SMS vs WhatsApp OTP in India](https://ominiflow.com/blog/whatsapp-vs-sms-for-otp-india) ·
[A2P SMS pricing India](https://www.messagecentral.com/en-in/blog/a2p-sms-pricing-india) ·
[WhatsApp API pricing India](https://whautomate.com/whatsapp-business-api-pricing-india) ·
[DLT entity registration](https://smsgatewayhub.freshdesk.com/support/solutions/articles/3000100336-entity-registration-under-new-regulation-of-trai-dlt-in-india)

Government aid scheme (secondary sources; official portal `gauseva.gujarat.gov.in` was unreachable):
[sarkariyojana.com summary](https://sarkariyojana.com/gau-mata-poshan-yojana/) ·
[Lokmat Times: eligibility broadened](https://www.lokmattimes.com/national/gujarat-broadens-eligibility-for-gaumata-poshan-yojana-with-new-registration-cut-off)

80G donor statements:
[Income Tax Dept: Form 10BD / 10BE](https://www.incometax.gov.in/iec/foportal/help/statutory-forms/popular-form/form10bd-10be) ·
[ClearTax: Form 10BD](https://cleartax.in/s/form-10-bd-of-income-tax-act)
