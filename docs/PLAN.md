# Sitaram Gavshala — Management App: Plan & Tech Stack

_Prepared 11 Dec 2026, revised the same day (name, teams, events). Status: proposal — nothing is built yet._

## 1. Decisions at a glance

| Topic | Recommendation |
|---|---|
| **App name** | **ગૌ સેતુ (Gau Setu)** — "the bridge between the Gavshala and everyone who serves it" |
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

**Name: ગૌ સેતુ — Gau Setu.** *Setu* is a bridge. The app is the bridge between the cows and the people who serve them: volunteers, trustees, the doctor, donors. It also joins the two places, Virdi Gavshala and Nandishala, into one picture. For a gavshala named after Sitaram, the word carries its own meaning from the Ramayan — the setu that everyone built together, each carrying a stone.

Full title in the app: **સીતારામ ગૌશાળા · ગૌ સેતુ**. Line under it: _સેવા, હિસાબ અને વિશ્વાસનો સેતુ_ (the bridge of service, accounts and trust).

**Logo concept** (draft in `brand/logo-icon.svg`): a calm cow face with a tilak, a rising sun behind it, standing over a three-arch bridge. It stays readable at the size of a phone icon.

![Logo preview](../brand/logo-preview.png)

Colours: deep red `#8E1B1B` (brand), cream `#FBF1DC`, saffron `#F2A33A` (highlights), tilak `#E4572E`. This is a first concept and can be refined.

---

## 3. Who uses it, and how it stays easy

### Roles (starting set — editable by the admin)

| Role | Can do |
|---|---|
| **Admin** | Everything, plus users, roles, settings |
| **Trustee / Stakeholder** | See everything including salaries, bank and FDs; approve |
| **Treasurer / Accountant** | Bank statements, assets, expenses approval, slip books, salaries |
| **Manager (per place)** | Cattle register, expenses, staff at their place |
| **Doctor** | Add medical expenses, cattle movements (illness, death), treatment notes |
| **Team lead** (dhun mandal) | Programs, donations, expenses and equipment of their team |
| **Event lead** | Duties, budget, money in and out, and the account sheet of their event |
| **Volunteer** (women and men) | Own slip books, own expenses, own duties, members directory |

Permissions are a fixed list in the code (for example `expense.add`, `expense.approve`, `salary.view`, `bank.import`). A role is a set of those permissions, optionally limited to one place, team or event. Admins can make new roles on a settings screen — no code change.

### UX rules (the "super easy" priority)

1. **Phone first.** Designed for a low-cost Android phone on slow 4G. Works on a laptop too for the treasurer.
2. **Home screen = a few big picture tiles**, only the ones that person is allowed to use. A volunteer sees 4 tiles, not 20 menu items.
3. **One question per screen.** Adding an expense is: amount → pick a picture (ચારો / દવા / લાઈટ બિલ…) → take a photo of the bill → Save. No long forms.
4. **Pictures with words, never words alone.** Custom icons drawn in the same style as the logo: cow, calf, buffalo, fodder, medicine, electricity, water, slip book, bank, FD, cash, dholak, land, salary.
5. **Almost no typing.** Number pad for amounts, pick lists for everything else, today's date and the user's own place or team filled in already. Notes can be spoken using the keyboard's mic.
6. **Amount shown in Gujarati words** before saving ("પાંચ હજાર રૂપિયા") to catch an extra zero.
7. **Village Gujarati**, not office Gujarati. Wording to be reviewed by an actual volunteer. Words and pictures fit women and men equally: "સ્વયંસેવક" for all, and ભાઈ / બેન after the name as each person chooses.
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

1. **Places, teams and events.** Three short lists answer "where does this belong?":
   - **Places:** `Virdi Gavshala`, `Nandishala`.
   - **Teams:** `Dhun Mandal 1/2/3` — groups made of the same volunteers, not separate bodies. One volunteer can be in several.
   - **Events:** anything with a date — a dhun program or a big event.

   Every expense and donation is tagged with a place or a team (or "Trust, general"), and optionally an event. A fourth mandal, a third place or next year's mahotsav is one new row. Reports work for any one of them or all combined.
2. **People.** One list of all people — trustees, volunteers, doctor, hired staff. A person _may_ have a login; many will not need one.
3. **One expense screen** used by volunteers, doctor, managers, teams and events. Only the pre-filled category, place, team or event differ.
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

- Fields: amount, date, category (picture), place or team, event (if any), paid how (Gavshala cash / own pocket / bank / UPI), vendor (optional), bill photo, note.
- **No blocking approval.** An expense counts as soon as it is saved and shows "not yet checked" until the treasurer or place manager ticks it. Above a set amount (start value ₹10,000, changeable) a trustee must tick it. Rejected expenses stay visible with the reason.
- **Each person has one running balance with the Gavshala:** cash donations they are holding, advances they were given, bills they paid from their own pocket, and cash they handed over. One screen shows who holds how much and who is owed.
- **Doctor** uses the same screen with "દવા / સારવાર" preselected.
- Views: by category, place, team, event, person, month; export to Excel.

### 6.4 Teams (dhun mandals), programs and big events _(point 4, and events)_

**Teams.** A dhun mandal is a team of the Gavshala's own volunteers: name, lead, members. One volunteer can be in several teams; a new mandal is a new team. Each team has a simple equipment list (item, bought on, cost, condition, with whom).

**Programs and big events are the same thing at two sizes** — a dated activity with its own account:

| | Dhun program | Big event (mahotsav, katha, camp …) |
|---|---|---|
| Entered by | Team lead, one short screen | Event lead, set up in advance |
| Basics | Date, village, host, which team, who came | Name, dates, place, organising people |
| Money in | Donation received (cash / online) | Counter slips, announced donations, sponsors, items given |
| Money out | Usually travel, sound | Budget by head, every bill |
| Work distribution | — | Duties with a lead and volunteers |
| Result | Adds to the team's total | Event account sheet, then closed |

**A big event in detail:**

- **Duties (work distribution).** A list for the event — રસોડું / ભોજન, મંડપ, સ્ટેજ-સાઉન્ડ, પાર્કિંગ, પાણી, સ્વાગત, દાન કાઉન્ટર, સફાઈ … — each with a lead, volunteers and a note. It is the same mechanism as the permanent responsibilities in 6.6. Each volunteer sees "my duty" on the home screen; the full list can be shared on WhatsApp. The duty list of a past event can be copied to start the next one.
- **Budget (optional).** Planned amount per head; the screen shows planned against spent.
- **Money in.**
  - Slip books issued for the event's donation counters.
  - **Announced donations (જાહેરાત):** donor, amount announced, amount received so far, and a list of what is still pending.
  - Sponsors.
  - **Items given (વસ્તુ દાન):** grain, oil, fodder and so on, with quantity and rough value.
- **Money out.** The normal expense screen with the event already chosen. Advances given to volunteers for purchases are settled against their bills.
- **Event account sheet (હિસાબ).** Money in by type, money out by head, balance, pending announcements, cash still with volunteers. One page, printable, shareable on WhatsApp, so everyone sees a clear account.
- **Close event.** Checks that advances are settled and cash is handed over, then locks the event. A later correction needs a trustee and is recorded.
- An event that already happened can be entered afterwards from its bills and slip books.

**Per-team summary:** programs done, collected, spent, net given to the Gavshala.

### 6.5 Cattle count _(point 5)_

- Counts by type, not individual animals, in the first build — that is what the aid register needs. Records per animal with tag number can be added later.
- Cattle types are a list (ગાય, વાછરડું, નંદી/બળદ, ભેંસ, પાડો …) with a flag "counts for government aid".
- The register is a list of **movements**: date, place, type, **+ or −**, number, reason, note, optional photo.
  - **+** reasons: birth, rescued/brought in, donated, moved from the other place.
  - **−** reasons: death, given away, moved to the other place.
  - A move between Virdi and Nandishala is one entry that writes both sides.
- The count for any day is calculated from the movements, so the day-wise table can never disagree with the entries.
- **Reports:** day-wise count for a month or any date range, by place and type; chart; Excel and print/PDF.
- **Government aid (₹30 per animal per day):** rate, eligible types, per-institution cap and claim period are settings. The app shows "eligible animal-days × rate = expected amount" for a period, records each claim and the amount actually received, and shows what is pending.

What I could confirm about the scheme (Mukhyamantri Gau Mata Poshan Yojana), **from a secondary source only — the official portal was down when I checked**: ₹30 per animal per day for cows and buffaloes; only trusts registered under the Public Trust Act; maximum 3,000 animals per institution; application on the iKhedut portal, then a printout with documents to the Deputy Animal Husbandry Officer within 21 days; branches in different villages with separate land records can claim separately (relevant for Virdi and Nandishala). The claim period and exact register format were not clear, so the app produces a day-wise register for any date range; once the form you submit today is shared, the report will be matched to it.

### 6.6 Members, organisation chart and responsibilities _(point 6)_

- **Directory** visible to every logged-in user: photo, name, mobile, role in the trust, place, teams. Tap to call or WhatsApp.
- Volunteers are women and men. Each person chooses ભાઈ / બેન / nothing after their name, and can **hide their own mobile number** from the general directory (trustees and admins still see it).
- **Organisation chart:** tree from "reports to" links, drawn automatically.
- **Responsibilities:** a list of areas (ચારો, લાઈટ, પાણી, દવાખાનું, બાંધકામ, હિસાબ, પાવતી બુક, ધૂન મંડળ …) per place, each with a main person and a backup. The answer to "who looks after fodder at Nandishala?" is one screen. Event duties (6.4) are the same list, attached to an event instead of a place.
- A simple to-do list with an assignee and due date can be added later if wanted; it is not in the first build.

### 6.7 Slip books _(point 7)_

- **Book:** book number, serial from–to (e.g. 1–100), cycle (e.g. 2026-27), given to whom, given on, status (in stock / issued / returned / archived). A book can be moved to another volunteer, with history.
- **Volunteer's digital book:** a grid of the slip numbers, coloured: empty / filled / cancelled. Tap a number → amount, donor name, village, mobile (optional), purpose, **payment mode** (cash / UPI / card / cheque / bank transfer) with reference number, photo of the slip, optional payment screenshot.
- A torn or spoiled slip is marked **cancelled** with a photo, so every number is accounted for.
- **Cash handover:** the volunteer records "gave ₹X to treasurer" or "deposited in bank"; the treasurer confirms. The app always shows how much cash is with each volunteer.
- **Live combined view** for stakeholders: total by book, volunteer, payment mode, purpose, date; slips not yet used; numbers skipped.
- **Yearly cycle (March):** "Close cycle" walks through each book — returned? every number filled or cancelled? cash settled? — then archives it. Archived books stay readable but cannot be edited. A book can also be archived at any other time.
- A book can be issued for an event's donation counter; its slips then count in that event's account.
- Online donations that never had a paper slip (direct bank transfer, QR) are entered as donations without a book.
- **80G:** a public directory lists the trust as 80G-certified (to be confirmed with the trust's CA). So each slip has an optional donor PAN field from day one, and the yearly donor statement (Form 10BD, due 31 May) is exported in the Finance phase.

Assuming the new books go out around April 2027, this module should be live before March.

### 6.8 Staff and salaries _(point 8)_

- Hired people: role, place, joining date, monthly salary, payment mode.
- Monthly salary sheet: generate for the month, record paid date and mode, advances and deductions.
- Visible only with `salary.view`. In general expense reports others see one total line "Salary", not names and amounts.

### 6.9 Land _(point 9)_

- **Places:** Virdi Gavshala, Nandishala (more can be added), with map position.
- **Parcels:** survey number, area (vigha / guntha / acre / sq m), owned / leased / donated, papers (7/12, 8-A) as attachments.
- **Use:** each parcel split into uses — cow shed, fodder crop (which crop, which season), godown, water, housing, open — with area and note.
- **Map (your idea):** a map with the two places; a tap shows that place's cattle count, staff, land and month's expense, and "both together" on top. Leaflet + OpenStreetMap, no cost. Scheduled for the last phase.

---

## 7. Data model (main tables)

```
Core      people, users, sessions, roles, role_permissions, user_roles(scope?)
          places, teams, team_members, events
          master_items, settings, attachments, audit_log
People    duties (per place or per event), duty_assignments, staff, salary_payments
Money     bank_accounts, statement_imports, bank_transactions, match_rules
          fixed_deposits, other_assets
          expenses, donations (money or item), pledges, slip_books
          person_cash (collected / advance / handed over / paid back)
Cattle    cattle_movements, aid_claims
Events    event_attendance, event_budget, equipment
Land      land_parcels, land_uses
```

Conventions: every table has `id`, `created_at`, `created_by`, `updated_at`; money is stored in paise as whole numbers (no rounding errors); dates in IST; cancelled records keep `cancelled_at`, `cancelled_by`, `cancel_reason`. A slip is a `donations` row with `book_id` + `slip_no` (unique together). Expenses and donations carry `place_id` or `team_id`, plus an optional `event_id`.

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

> **Where we are (17 Dec 2026):** Phase 0 and Phase 1 (members with org chart and responsibilities, cattle register, expenses) and Phase 2 (receipt books with slips, direct donations and cash handover; dhun programs and big events with duties, announced donations, things given, account sheet and close) are built and run on a local computer with demo data. From Phase 3, bank accounts with typed-in balances, fixed deposits with maturity reminders, the equipment list (places, mandals, trust) and salaries (monthly pay, advances, bonus, visible by role) are built; bank statement upload (CSV or tab-separated files) with duplicate handling is built too. Still to do in Phase 3: trying the upload with one real statement from each of the trust's banks (only made-up files were used so far; true Excel .xlsx and PDF statements are not read), matching statement lines to slips and expenses, the 80G export, and adding salary payments into the month's expense totals. Also built: an optional photo of the payment (UPI screenshot or cheque) on a slip or donation, a payment screenshot on an expense, and giving own-pocket money back after the expense is checked, with a screenshot and a cancel-with-reason. The app also has a computer-screen layout (left menu, two panes on list screens). Pictures are in [SCREENS.md](SCREENS.md). Still open from Phase 0: putting it live on Cloudflare, and trying it with 2–3 volunteers. Still open from Phase 2: the recent real event has to be entered by the trust (bills, slip books, announcements); bringing own-pocket expenses and advances into each person's cash balance (today the balance covers donation cash only); an event budget; a per-mandal yearly summary; one "close the year" walk through all books (today each book is closed one by one). From Phase 4, built: land of the two places with sizes, ownership, use and papers; a map of the two places with directions; government aid claims worked out from the register, with money received or refused; a photo on a cattle entry; pictures on expense kinds; WhatsApp buttons (thank a donor, today's cattle count, an event's account); and the app's own screens kept on the phone so it opens with weak network. Not built from Phase 4: making entries with no network at all and sending them later (lists and saving still need the network). The map pins in the demo are rough; the real spots are set on site. Bank statement upload stays as it is for now, by the trust's choice. **Review (17 Dec 2026):** every flow was walked end to end, by area (receipt books and events, expenses, money and salaries, cattle and land and aid, logins and settings). The fixes are listed under "Rules the app keeps" in the README. The app now has browser tests that log in as each role on a separate database and walk each flow (`npm run test:e2e`), next to the unit tests.

Each phase ends with something people can use. Order is by daily value and by the March slip-book deadline.

| Phase | What | Result |
|---|---|---|
| **0. Foundation** | Project setup, deploy pipeline, login, people / users / roles / places / teams, Gujarati + English, audit log, icon set, home screen. Prototype tested with 2–3 volunteers. | People can log in and see the directory |
| **1. Daily register** | Members + org chart + responsibilities; expenses (places, teams, doctor); cattle register with day-wise report | Daily work is digital |
| **2. Donations and events** | Slip books, digital slips, cash with each person, combined view, cycle close; dhun programs; big events with duties, announced donations, account sheet and close | Ready before the April 2027 book cycle; the recent big event entered as the first real example |
| **3. Finance** | Bank accounts, statement upload with duplicate handling, matching; FDs and assets dashboard; staff and salaries; 80G donor statement export | Trustees see the full money picture |
| **4. Extras** | Land module, map, aid-claim tracking polish, WhatsApp share, offline entry | |
| **Later, if wanted** | Per-animal records with tag numbers and treatment history; medicine stock; AI reading of scanned statements; to-do tasks | |

---

## 10. Decisions taken, and what is still needed

You asked me to decide the open points and continue. These are the decisions; each is a setting or a small change if the trust wants otherwise.

| Point | Decision | Basis |
|---|---|---|
| Name | ગૌ સેતુ (Gau Setu) | Your choice |
| Banks | Import does not depend on the bank: it finds the columns itself and remembers them per account. Real statements are checked when Phase 3 starts. | Banks not known |
| Government aid report | Day-wise register for any date range; rate, cap and period are settings | Official portal unreachable |
| Number of users | Built for up to a few hundred logins. People without a smartphone are in the directory without a login. | Assumption |
| Expense approval | No blocking approval; "not yet checked" until ticked; trustee tick above ₹10,000 (changeable) | Keeps volunteers unblocked |
| Cattle | Counts by type first; per-animal records later if wanted | What the aid needs |
| 80G | Treated as yes: PAN field on slips from day one | Directory listing; confirm with the CA |
| Volunteers | Women and men: neutral wording, ભાઈ / બેન per person, own number can be hidden | Your note |
| Dhun mandals | Teams of the Gavshala's volunteers, not separate bodies | Your note |
| Events | Programs and big events share one module (6.4) | Your note |

What public sources show about the trust: "Sitaraam Gaushala Trust – Virdi", Mu. Virdi, Tal. Gariyadhar, Dist. Bhavnagar 364505, listed with 80G certification. I could not read the Facebook page (Facebook shows it only after login) and found no news report of the recent event.

Still needed, because it cannot be looked up:

1. **The recent big event:** name, dates, and its bills, slip books and announced donations — or screenshots of the Facebook posts. It becomes the first event entered in the app.
2. **One statement per bank** (Excel if possible) when Phase 3 starts.
3. **The aid form / register** you submit today.
4. **A trust-owned email** for the Cloudflare, GitHub and domain accounts.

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

The trust (directory listing seen in search results; not verified): [Jain Helpline gaushala directory](https://jainhelpline.com/gaushala/) · [Virdi village, Gariadhar taluka](https://villageinfo.in/gujarat/bhavnagar/gariadhar/virdi.html)

80G donor statements:
[Income Tax Dept: Form 10BD / 10BE](https://www.incometax.gov.in/iec/foportal/help/statutory-forms/popular-form/form10bd-10be) ·
[ClearTax: Form 10BD](https://cleartax.in/s/form-10-bd-of-income-tax-act)
