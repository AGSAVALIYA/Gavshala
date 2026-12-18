# ગૌ સેતુ (Gau Setu)

Management web app for Sitaram Gavshala, Virdi. Phone-first, Gujarati and English,
built so that a volunteer who rarely uses apps can still use it.

- Plan, tech stack and build order: [docs/PLAN.md](docs/PLAN.md)
- What the app looks like today: [docs/SCREENS.md](docs/SCREENS.md)
- Logo: [brand/logo-icon.svg](brand/logo-icon.svg)

## What works today

- Login with mobile number and a 6-digit PIN. No SMS needed. Five wrong tries lock the login for 15 minutes.
- Members list with one-tap call and WhatsApp, visible to every logged-in member. A member can hide their own number.
- Dhun Mandals: members of each mandal and its lead. One volunteer can be in several mandals.
- Cattle count: animals that came or left, by place, type and reason. A move between the two places
  writes both sides. The count can never go below zero. A wrong entry is cancelled with a reason, not erased.
- Day-wise cattle register for any month, with animal-days and the expected government aid
  (₹30 per animal per day by default), as an Excel file or a printout.
- Expenses: amount, kind, for which place or mandal, where the money came from, and the bill as a photo
  or a PDF (photos are shrunk on the phone before upload, so it works on a slow network). Bills, slips and
  payment proofs open full screen inside the app, on a phone too: pinch or double-tap to zoom, swipe to the
  next one, and PDF pages are drawn in the app. A file that only pretends to be a photo or PDF is refused. Volunteers see their own;
  the treasurer, manager and trustees see all.
- An expense counts as soon as it is saved. Someone else then ticks it as checked; nobody can check their
  own, and above ₹10,000 (changeable) a trustee must. A wrong expense is rejected with a reason, not erased.
- The month's expenses added up by kind, by place or mandal, and by where the money came from, with an Excel file.
- "Who looks after what": each kind of work at each place has a main person and someone to ask when they are away, with a call button. Everyone can see it; the manager and admin can change it.
- An organisation chart drawn from "works under" on each member, as boxes joined by lines. It starts folded,
  showing only the top people; + opens a branch and − closes it, and a search opens the way to one person.
- Receipt books (પાવતી બુક): a book with its slip numbers is given to a volunteer, who sees it as a grid of
  numbers: empty, filled or cancelled. Tapping a number fills that slip: amount, how the money came
  (cash, UPI, cheque, bank, card), donor, village, what it is for, and a photo of the paper slip.
  A torn slip is marked cancelled, so every number is accounted for. A donation that came straight
  to the bank is entered without a book.
- Cash with each person: the app adds up the cash each volunteer collected. They record handing it to the
  treasurer or putting it in the bank; it counts once someone else confirms it. One screen shows who holds how much.
- The month's donations added up by how they came, what for and who took them, with an Excel file.
- Programs and events: a dhun program of one mandal or a big event of the whole Gavshala, each with its own
  account. Work is given out duty by duty (main person, backup, helpers) and each volunteer sees
  "your duty" on the home screen. Expenses, donations and a counter receipt book can be marked for the event.
  Donations announced on stage are listed with how much has come and how much is pending; things given
  (grain, oil, fodder) are listed too. The account sheet, money in, money out and what is left, is
  open to every member and can be printed. Closing the event locks its account.
- Bank accounts and FDs, for trustees and the treasurer only: each account with its balance and the day that
  balance was read from the passbook (an old balance is pointed out), each FD with its rate, maturity date and
  days left, a notice when an FD matures within 30 days, and closing an FD with what came back.
- Bank statement upload: the treasurer chooses the CSV file downloaded from the bank. The app finds the
  columns itself, shows how many entries are new, and never stores the same entry twice, even when the same
  or an overlapping statement is uploaded again. The account balance then follows the statement. A made-up
  file to try it with is in `scripts/demo-statement.csv`.
- Salaries (પગાર): monthly pay for each paid worker, and each payment recorded as salary, advance or bonus
  with how and when it was given. The month shows who is paid in full and who is waiting. Trustees and the
  treasurer see all of it, only the treasurer can change it, and each worker sees only their own.
- Works on a computer too: on a wide screen a menu of all parts stays at the left and list screens show
  their totals beside the list. On a phone the ☰ button at the top opens the same menu.
- Long lists: on a computer they are tables whose headers sort, with numbered pages and 25, 50 or 100 rows a
  page. On a phone they are cards with a "sort by" choice that load more as you scroll. The order, page and
  search stay in the link, so going back finds the list as it was left.
- Payment photos: a slip or donation that came by UPI, cheque or bank can carry a photo of the payment
  (screenshot or cheque), and an expense can carry a payment screenshot next to the bill.
- Giving money back (પાછા આપવાના પૈસા): an expense a member paid from their own pocket shows up for the
  treasurer once it is checked. The treasurer records giving the money back (cash, UPI or bank, with a
  screenshot); the member sees that it came. Nobody can record a pay-back to themselves, and a wrong entry
  is cancelled with a reason.
- Land and map (જમીન અને નકશો): each piece of land of the two places with its survey number, size (vigha,
  guntha, acre or square metres), whether it is owned, rented or gifted, what each part is used for (shed,
  fodder, grazing, water…) and photos of its papers. The app adds it up in vigha, by place and by use.
  A map shows both places; tapping one shows its cattle, members and land, with a button that opens the
  way there in Google Maps. An admin puts a place on the map by pressing "use the spot where I am now"
  while standing there, or by touching the map. Everyone can read it; the manager and treasurer can change it.
  Each piece of land can carry its boundary, drawn by walking its corners with the phone's GPS or by tapping
  the map. The map shows the shapes coloured by ownership or use, and the land's page compares the size on
  the map with the size on the papers, pointing out a gap of more than 20%.
- Government aid claims (સરકારી સહાય): for a finished month (or three), the app works out the amount from the
  cattle register. The claim is saved with the day it was made and its number, and later marked "money came"
  with what actually came, or refused with a reason. The same days cannot be claimed twice.
- A photo can be added to a cattle entry (an animal brought in, a birth, a death).
- Kinds of expense carry a small picture, for people who read slowly.
- WhatsApp buttons with the words already typed: thank a donor from their slip (opens their own chat when
  the slip has their number), send today's cattle count, send an event's account.
- Opens fast and with weak network: once the live app has been opened, the phone keeps the app's own screens.
  Lists and saving still need the network; entries cannot be made without it yet.
- Equipment (સાધન સામગ્રી): what each place, each mandal and the trust own, how many, who keeps it and what
  needs repair. Everyone can see it; the treasurer, manager and mandal leads can change it. A mandal's page
  lists its own equipment.
- Books belong to a year (April to March). A book can be moved to another volunteer, taken back, and
  closed at the end of the year; a closed book can be read but not changed.
- Lists (cattle types, reasons, kinds of expense), the aid rate and the expense limit can be changed by an
  admin, without a programmer.
- Roles and rights that an admin can change from the Settings screen.
- History: every change is recorded with who made it, when, and the old and new value.
- Gujarati and English, switchable at any time.

The map needs the internet (it uses OpenStreetMap) and the demo map pins and land shapes are rough made-up
spots near Virdi, not the real ones. One vigha is counted as 16 guntha, as on land papers in Saurashtra; if the trust's papers use
another vigha, it is one number in `src/shared/land.ts`.

## Rules the app keeps

These came out of a full review of every flow, and each one is covered by a test.

- **Logins:** a member who is switched off is logged out at once. Nobody can give a right they do not hold
  themselves, and the last admin cannot be removed. Two members cannot share a phone number. Wrong tries on
  "change PIN" count toward the 15-minute lock.
- **Money:** amounts and numbers can be typed with Gujarati digits (૧૨૩). A cheque needs its number; UPI,
  bank and card need a reference or a screenshot. Cash of ₹2,00,000 or more in one slip is refused (Income
  Tax rule 269ST). Excel files never start a cell with `=`, `+`, `-` or `@`, so a name cannot run as a formula.
- **Receipt books:** two books of the same year cannot share slip numbers, and a slip's date must fall in its
  book's year. Cash that was handed over cannot be undone.
- **Events:** closing an event locks its account: its expenses and donations can no longer be added, changed
  or rejected. Trustees, the treasurer and the manager run every event; a mandal lead runs only their own
  mandal's programs (right `events.manage_all`).
- **Expenses:** changing a checked expense sends it back to "not yet checked". Rejecting one needs the same
  right as checking that amount. A cash expense carries no payment photo. A date before last book year is
  refused. A mandal lead sees their own mandal's expenses.
- **Salaries:** pay is kept month by month, so a raise does not change past months. A worker who left gets
  no pay after their last day; extra paid or still owed carries to the next month.
- **Bank and FDs:** an account with money in it cannot be closed; an FD cannot mature below what was put in;
  a renewal links the old FD and the new one.
- **Cattle, land and aid:** the count never goes below zero, and a place that holds animals cannot be switched
  off. An entry more than a year old is refused. Aid is claimed only for whole months that are over; the same
  days cannot be claimed twice; a claim can be undone. Land cannot be given more uses than its size. Land
  papers are seen only by those who manage land or read history. A place's map spot needs both numbers.
- **History:** every field in every entry has a name in both languages; pages of history follow on with no gaps.

Kept as they are, on purpose:
- The login screen says how many tries are left, which also tells that a number has a login.
- The aid limit applies to each claim; two places claimed separately are checked one by one.
- Two people confirming the same cash at the same moment is not guarded; the treasurer sees both.
- Entries cannot be made with no network yet.

## Public demo

A demo with made-up data runs at https://gau-setu-demo.akshitsoftwares.workers.dev. Its logins, one card per
role, are in [docs/demo-logins.html](docs/demo-logins.html) (open the file in a browser; every PIN is 246810).

It is kept apart from the real app: its own Worker (`gau-setu-demo`), database (`gau-setu-demo-db`) and file
bucket (`gau-setu-demo-files`). `GS_TARGET=demo` switches the build, the migrations and the seed to those names.

```bash
node scripts/demo.mjs update
```

builds and uploads the current code to the demo, keeping its data and PINs.

```bash
node scripts/demo.mjs remove
```

deletes the demo Worker, its database and its bucket, and nothing else in the account. Both need a
Cloudflare API token with Workers, D1 and R2 edit rights in `CLOUDFLARE_API_TOKEN`.

Anyone with the link can log in with the demo PINs and change things, so nothing real belongs there.

## Run it on your computer

You need Node.js 22 or newer. Nothing has to be set up on Cloudflare for this: the
database is a local file under `.cloudflare/`.

```bash
npm install
```

```bash
cp .dev.vars.example .dev.vars
```

```bash
npm run db:migrate:local
```

```bash
npm run dev
```

Then, in a second terminal, fill it with demo data:

```bash
npm run seed
```

Open http://localhost:5173 and log in with any of these, PIN `246810`:

| Mobile number | Who | Sees |
|---|---|---|
| 90000 00001 | મહેશ પટેલ, admin | Everything |
| 90000 00002 | ગીતા જાની, trustee | History, hidden numbers, all expenses; checks large expenses |
| 90000 00003 | કિશોર ગોહિલ, treasurer | All expenses; checks them. Adds and gives out receipt books; confirms cash handed over |
| 90000 00004 | ભરત ડાભી, manager | Adds and edits members, mandals and responsibilities, records cattle entries, sees and checks expenses |
| 90000 00005 | ડૉ. હિતેશ ભટ્ટ, doctor | Records cattle entries and his own expenses (medicine is pre-selected) |
| 90000 00006 | જયેશ વાઘેલા, mandal lead | Has receipt book 1: fills slips, sees his cash, hands it over |
| 90000 00009 | સંજય પરમાર, volunteer | Members, mandals, the cattle count (view only), his own expenses |

All demo names and numbers are made up. The seed script refuses to run against
anything except `localhost`.

To start again from an empty database, stop the dev server and run:

```bash
npm run db:reset:local
```

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Runs the app locally with a local database |
| `npm run seed` | Adds demo members, logins, mandals, six weeks of cattle entries, 15 expenses, 11 responsibilities, six receipt books with about 140 slips, four programs and events (one big event with duties, money and announcements), three bank accounts (one with six weeks of statement lines), four FDs, salaries for four workers, 27 pieces of equipment, payment photos, one pay-back, four pieces of land with rough map pins, and two aid claims to the local app |
| `npm test` | Runs the unit tests |
| `npm run test:e2e` | Runs the whole app in a browser (phone size) on a database of its own, logs in as each role and walks every flow: 74 tests, about two minutes. Your demo database is not touched. |
| `npm run typecheck` | Checks the code for type errors |
| `npm run build` | Builds the app for deployment |
| `npm run db:generate` | Creates a migration after `src/server/db/schema.ts` changes |
| `npm run db:migrate:local` | Applies migrations to the local database |
| `node scripts/screenshots.cjs` | Retakes the pictures in `docs/screenshots` (needs Playwright) |

## Where things are

```
src/shared/   rules used by both sides: permissions, phone and PIN checks, form shapes
src/server/   the API (Hono on Cloudflare Workers), database tables, login, history
src/client/   the screens (React), Gujarati and English text, shared buttons and fields
migrations/   database changes, in order
scripts/      local database, demo data and screenshot helpers
tests/        unit tests; tests/e2e has the browser tests
```

Adding a new permission is one line in `src/shared/permissions.ts`; it then shows up
on the Roles screen by itself. All screen text lives in `src/client/i18n/gu.ts` and `en.ts`.

## Going live (later)

Not needed while building. When the time comes, the steps are:

1. Create a Cloudflare account owned by the trust and sign in with `npx cf auth login`.
2. Create the D1 database (`npx cf d1 create`) and put its id in `database.json`. The file bucket for
   bill photos (`gau-setu-files`) is declared in `cloudflare.config.ts` and is created on deploy.
3. `npm run db:migrate:remote`
4. Store two long random values as Worker secrets named `PIN_PEPPER` and `SETUP_TOKEN`
   (`npx cf workers secrets update`).
5. `npm run deploy`
6. Open the app, enter the setup code once, and create the first admin.

Only the local commands above have been run so far. The Cloudflare commands in this
section come from the CLI's own help and should be checked with `--help` on the day.
Backup and restore are described in [docs/PLAN.md](docs/PLAN.md).
