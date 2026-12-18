# Screens

Pictures of the app as it is today, taken on a phone-sized screen with demo data.
Retake them with `node scripts/screenshots.cjs` whenever a screen changes.

Retaken on 17 Dec 2026 after a pass over every screen at 360 and 390 px on a phone and 1366 px on a computer,
in Gujarati and English:
- Every screen has the same big "add" button and the same plain buttons.
- Buttons are at least 44 px tall.
- Long names and titles wrap instead of being cut off.
- Each empty list says what to press, and a list that could not load says so, with "try again".
- Each icon means one thing everywhere.
- Fields that may be left empty say "(હોય તો)".
- The app now opens with about half the download it needed before. Each screen loads when it is first opened.

Retaken on 18 Dec 2026 after making long screens easy to scan:
- Lists open as a short menu, then one list at a time.
- Equipment, duties and an event's work fold away by group, each with a count.
- The rights in a role sit in groups showing "n of m on".
- Search and "show more" are on members, mandal members, expenses, receipt books, donations, cash, pledges,
  bank lines, salaries, cattle entries and aid claims.
- Lists that grow every year (donations, bank lines, events, claims, pay-backs) come from the server a page at a time.

Retaken again on 18 Dec 2026 after the phone menu, tables, receipts and land boundaries:
- A ☰ button at the top of every phone screen opens all parts of the app, with language and log out.
- Long lists are sortable tables with numbered pages on a computer, and cards that load more as you scroll on a phone.
- Bills, slips and payment proofs can be photos or PDFs, and open full screen inside the app.
- The organisation chart starts folded and opens branch by branch with + and −.
- Each piece of land can carry its boundary, drawn on the map or by walking its corners.

## New on 18 Dec 2026

| Phone menu (☰ at the top) | Organisation chart, branches opened with + | Drawing a land boundary on the map |
|---|---|---|
| <img src="screenshots/03b-phone-menu.png" width="250" alt="Phone menu with every part of the app"> | <img src="screenshots/37b-org-chart-open.png" width="250" alt="Organisation chart with branches opened"> | <img src="screenshots/73b-land-boundary.png" width="250" alt="Drawing a land boundary by tapping corners on the map"> |

| A PDF bill read inside the app | A slip photo full screen |
|---|---|
| <img src="screenshots/82-bill-pdf-viewer.png" width="250" alt="A PDF bill read inside the app"> | <img src="screenshots/83-slip-photo-viewer.png" width="250" alt="A slip photo full screen"> |

| Members as a table on a computer: headers sort | Donations: sortable table with numbered pages |
|---|---|
| <img src="screenshots/desktop-8-people.png" width="420" alt="Members as a sortable table on a computer"> | <img src="screenshots/desktop-9-donations.png" width="420" alt="Donations as a sortable table with pages"> |

| Organisation chart on a computer: boxes joined by lines, folded at first |
|---|
| <img src="screenshots/desktop-10-org-chart.png" width="420" alt="Organisation chart drawn top-down on a computer"> |

## On a computer screen

The same app, the same buttons and the same words. On a wide screen a menu of all parts stays at the left,
and list screens show their totals and main buttons beside the list. Nothing is different on a phone.

| Home on a computer: every part of the app in the left menu | Expenses: totals and buttons stay at the left, the list scrolls beside them |
|---|---|
| <img src="screenshots/desktop-1-home.png" width="420" alt="Home on a computer: every part of the app in the left menu"> | <img src="screenshots/desktop-2-expenses.png" width="420" alt="Expenses: totals and buttons stay at the left, the list scrolls beside them"> |

| Cattle count | Bank accounts and FDs |
|---|---|
| <img src="screenshots/desktop-3-cattle.png" width="420" alt="Cattle count"> | <img src="screenshots/desktop-4-bank.png" width="420" alt="Bank accounts and FDs"> |

| Day-wise cattle report for the aid claim | Forms stay narrow so they are easy to fill |
|---|---|
| <img src="screenshots/desktop-5-cattle-report.png" width="420" alt="Day-wise cattle report for the aid claim"> | <img src="screenshots/desktop-6-expense-form.png" width="420" alt="Forms stay narrow so they are easy to fill"> |

| Land and map: totals and use at the left, the map and the land of each place beside them |
|---|
| <img src="screenshots/desktop-7-land.png" width="420" alt="Land and map on a computer"> |

## Login

| Mobile number | 6-digit PIN on a big number pad | Changing the PIN |
|---|---|---|
| <img src="screenshots/01-login-phone.png" width="250" alt="Mobile number"> | <img src="screenshots/02-login-pin.png" width="250" alt="6-digit PIN on a big number pad"> | <img src="screenshots/17-change-pin.png" width="250" alt="Changing the PIN"> |

## Home

| Admin's home | A volunteer sees fewer tiles | The same screen in English |
|---|---|---|
| <img src="screenshots/03-home.png" width="250" alt="Admin's home"> | <img src="screenshots/20-home-volunteer.png" width="250" alt="A volunteer sees fewer tiles"> | <img src="screenshots/18-home-english.png" width="250" alt="The same screen in English"> |

## Members

| Everyone, with one-tap call | One member, with login and roles (admin view) | A hidden number, as a volunteer sees it |
|---|---|---|
| <img src="screenshots/04-members.png" width="250" alt="Everyone, with one-tap call"> | <img src="screenshots/05-member.png" width="250" alt="One member, with login and roles (admin view)"> | <img src="screenshots/21-member-hidden-number.png" width="250" alt="A hidden number, as a volunteer sees it"> |

## Adding and editing a member

| New member | Edit member | Members list in English |
|---|---|---|
| <img src="screenshots/07-member-add.png" width="250" alt="New member"> | <img src="screenshots/06-member-edit.png" width="250" alt="Edit member"> | <img src="screenshots/19-members-english.png" width="250" alt="Members list in English"> |

## Dhun Mandals

| The mandals | Members of one mandal | Choosing the lead and members |
|---|---|---|
| <img src="screenshots/08-mandals.png" width="250" alt="The mandals"> | <img src="screenshots/09-mandal.png" width="250" alt="Members of one mandal"> | <img src="screenshots/10-mandal-edit.png" width="250" alt="Choosing the lead and members"> |

## Cattle count

| Today's count by place and type, with the three things people do | Animals came: place, type, how many, reason, day | Animals left. The app will not let the count go below zero |
|---|---|---|
| <img src="screenshots/22-cattle.png" width="250" alt="Today's count by place and type, with the three things people do"> | <img src="screenshots/23-cattle-came.png" width="250" alt="Animals came: place, type, how many, reason, day"> | <img src="screenshots/24-cattle-left.png" width="250" alt="Animals left. The app will not let the count go below zero"> |

## Cattle count: moves, entries and the day-wise register

| Moving animals between the two places writes both sides | A wrong entry is cancelled with a reason, never erased | Day-wise register for a month, with the expected aid |
|---|---|---|
| <img src="screenshots/25-cattle-move.png" width="250" alt="Moving animals between the two places writes both sides"> | <img src="screenshots/27-cattle-entry-cancelled.png" width="250" alt="A wrong entry is cancelled with a reason, never erased"> | <img src="screenshots/28-cattle-report.png" width="250" alt="Day-wise register for a month, with the expected aid"> |

## Cattle count: lists and settings

| All entries | Types and reasons an admin can add to or hide | Rates and limits |
|---|---|---|
| <img src="screenshots/26-cattle-entries.png" width="250" alt="All entries"> | <img src="screenshots/29-lists.png" width="250" alt="Types and reasons an admin can add to or hide"> | <img src="screenshots/30-aid.png" width="250" alt="Aid rate and cap"> |

## Expenses

| The month's expenses, with what is not yet checked | Adding an expense: amount, kind, for whom, where the money came from, bill photo | One expense with its bill. Someone else checks it; a large one needs a trustee |
|---|---|---|
| <img src="screenshots/31-expenses.png" width="250" alt="The month's expenses, with what is not yet checked"> | <img src="screenshots/33-expense-add.png" width="250" alt="Adding an expense: amount, kind, for whom, where the money came from, bill photo"> | <img src="screenshots/32-expense.png" width="250" alt="One expense with its bill. Someone else checks it; a large one needs a trustee"> |

## Expenses: the month added up

| By kind, for whom, and where the money came from, with an Excel file | Home screen with the cattle and expense tiles | Rates and limits: aid rate, cap, and the amount above which a trustee checks |
|---|---|---|
| <img src="screenshots/34-expense-report.png" width="250" alt="By kind, for whom, and where the money came from, with an Excel file"> | <img src="screenshots/03-home.png" width="250" alt="Home screen with the cattle and expense tiles"> | <img src="screenshots/30-aid.png" width="250" alt="Rates and limits: aid rate, cap, and the amount above which a trustee checks"> |

## Who looks after what, and the organisation chart

Both open from the two buttons at the top of the members list.

| Each kind of work, place by place, with a main person and a backup to call | Adding a responsibility | The organisation chart, drawn from "works under" |
|---|---|---|
| <img src="screenshots/35-duties.png" width="250" alt="Each kind of work, place by place, with a main person and a backup to call"> | <img src="screenshots/36-duty-add.png" width="250" alt="Adding a responsibility"> | <img src="screenshots/37-org-chart.png" width="250" alt="The organisation chart, drawn from works under"> |

## Receipt books (પાવતી બુક): what a volunteer sees

| Cash in hand and my books | One book: every slip number, empty, filled or cancelled | Filling a slip |
|---|---|---|
| <img src="screenshots/38-slips-home.png" width="250" alt="Cash in hand and my books"> | <img src="screenshots/39-slip-book.png" width="250" alt="One book: every slip number, empty, filled or cancelled"> | <img src="screenshots/40-slip-add.png" width="250" alt="Filling a slip"> |

| One donation with the photo of its slip | My cash, and what is waiting to be confirmed | Handing cash to the treasurer or the bank |
|---|---|---|
| <img src="screenshots/41-slip.png" width="250" alt="One donation with the photo of its slip"> | <img src="screenshots/42-cash-mine.png" width="250" alt="My cash, and what is waiting to be confirmed"> | <img src="screenshots/43-cash-give.png" width="250" alt="Handing cash to the treasurer or the bank"> |

## Receipt books: what the treasurer and trustees see

| All books of the year, with whom, and how full | The month's donations added up | Who holds how much cash, and cash to confirm |
|---|---|---|
| <img src="screenshots/44-books.png" width="250" alt="All books of the year, with whom, and how full"> | <img src="screenshots/45-donations-month.png" width="250" alt="The month's donations added up"> | <img src="screenshots/46-cash-all.png" width="250" alt="Who holds how much cash, and cash to confirm"> |

## Programs and big events

| Programs and events, coming and finished | One event: money so far, who does what, what was announced | The event account, open to every member |
|---|---|---|
| <img src="screenshots/47-events.png" width="250" alt="Programs and events, coming and finished"> | <img src="screenshots/48-event.png" width="250" alt="One event: money so far, who does what, what was announced"> | <img src="screenshots/49-event-account.png" width="250" alt="The event account, open to every member"> |

| Donations announced and things given | Giving out a duty with helpers | A volunteer's home screen shows their duty |
|---|---|---|
| <img src="screenshots/50-pledges.png" width="250" alt="Donations announced and things given"> | <img src="screenshots/51-event-duty-add.png" width="250" alt="Giving out a duty with helpers"> | <img src="screenshots/20-home-volunteer.png" width="250" alt="A volunteer's home screen shows their duty"> |

## Bank accounts and FDs

Only trustees and the treasurer see this tile. A balance is typed in from the passbook, or comes from an uploaded bank statement.

| Everything in banks: accounts, FDs, what matures soon | One account: writing today's balance | One FD, with days left |
|---|---|---|
| <img src="screenshots/52-money.png" width="250" alt="Everything in banks: accounts, FDs, what matures soon"> | <img src="screenshots/53-bank-account.png" width="250" alt="One account: writing today's balance"> | <img src="screenshots/54-fd.png" width="250" alt="One FD, with days left"> |

## Bank statement upload

The treasurer downloads the statement from the bank as CSV and chooses the file. The app shows what it found and how much of it is new before anything is saved; rows already stored are never added twice.

| The check before adding: entries found, how many are new | An account's money in and out, month by month |
|---|---|
| <img src="screenshots/64-statement-upload.png" width="250" alt="The check before adding: entries found, how many are new"> | <img src="screenshots/63-statement.png" width="250" alt="An account's money in and out, month by month"> |

## Salaries (પગાર)

Trustees and the treasurer see everyone's salary; only the treasurer can change it. A paid worker sees only their own, under "my details".

| The month: who is paid, who is waiting | One worker, month by month, with a cancelled entry | Recording salary, an advance or a bonus |
|---|---|---|
| <img src="screenshots/59-pay.png" width="250" alt="The month: who is paid, who is waiting"> | <img src="screenshots/60-pay-person.png" width="250" alt="One worker, month by month, with a cancelled entry"> | <img src="screenshots/61-pay-give.png" width="250" alt="Recording salary, an advance or a bonus"> |

| What a worker sees of their own salary |
|---|
| <img src="screenshots/62-my-pay.png" width="250" alt="What a worker sees of their own salary"> |

## Payment photos and giving money back (પાછા આપવાના પૈસા)

A slip or donation that came by UPI, cheque or bank can carry a photo of the payment, apart from the slip photo.
An expense can carry a payment screenshot, apart from the bill. When a member pays from their own pocket,
the expense shows up for the treasurer once it is checked; the treasurer records giving the money back, with a
screenshot, and the member sees that it came.

| Donation by cheque with a photo of the cheque | Expense paid by UPI with the payment screenshot | Treasurer: how much is still to be given back |
|---|---|---|
| <img src="screenshots/70-slip-pay-photo.png" width="250" alt="Donation by cheque with a photo of the cheque"> | <img src="screenshots/69-expense-pay-photo.png" width="250" alt="Expense paid by UPI with the payment screenshot"> | <img src="screenshots/65-expenses-payback-card.png" width="250" alt="Treasurer: how much is still to be given back"> |

| Who is owed how much, and what was given | Giving a member their money back, with a screenshot | The expense shows the money has come back |
|---|---|---|
| <img src="screenshots/66-payback.png" width="250" alt="Who is owed how much, and what was given"> | <img src="screenshots/67-payback-give.png" width="250" alt="Giving a member their money back, with a screenshot"> | <img src="screenshots/68-expense-paid-back.png" width="250" alt="The expense shows the money has come back"> |

| What a volunteer sees of their own money |
|---|
| <img src="screenshots/71-my-payback.png" width="250" alt="What a volunteer sees of their own money"> |

## Land and map (જમીન અને નકશો)

Every member can see the land of the two places and where they are. The manager and treasurer add land and
its use; an admin puts each place on the map. The map pins in the demo data are rough spots, not the real ones.

| Total land, the map of the two places, land by place and by use | One piece of land: size, ownership, what each part is used for, papers | Adding land with its uses |
|---|---|---|
| <img src="screenshots/72-land.png" width="250" alt="Total land, the map of the two places, land by place and by use"> | <img src="screenshots/73-land-parcel.png" width="250" alt="One piece of land: size, ownership, what each part is used for, papers"> | <img src="screenshots/74-land-add.png" width="250" alt="Adding land with its uses"> |

| Putting a place on the map: stand there and press the button, or touch the map |
|---|
| <img src="screenshots/75-place-on-map.png" width="250" alt="Putting a place on the map"> |

## Government aid claims (સરકારી સહાય)

The amount comes from the cattle register. A claim is saved when it is made and marked when the money comes.

| What is awaited and what has come | Marking that the money came | A new claim: the app works out the amount |
|---|---|---|
| <img src="screenshots/76-aid-claims.png" width="250" alt="What is awaited and what has come"> | <img src="screenshots/77-aid-claim-money-came.png" width="250" alt="Marking that the money came"> | <img src="screenshots/78-aid-claim-add.png" width="250" alt="A new claim: the app works out the amount"> |

## Photos on cattle entries and WhatsApp messages

| A photo with a cattle entry | The entry shows its photo | Thanking a donor on WhatsApp from the slip |
|---|---|---|
| <img src="screenshots/79-cattle-came-photo.png" width="250" alt="A photo with a cattle entry"> | <img src="screenshots/80-cattle-entry-photo.png" width="250" alt="The entry shows its photo"> | <img src="screenshots/81-slip-thank-on-whatsapp.png" width="250" alt="Thanking a donor on WhatsApp from the slip"> |

## Equipment (સાધન સામગ્રી)

Every member can see what the two places, each mandal and the trust own, and who keeps it.

| Adding an FD | Equipment by place and mandal, with what needs repair | Adding equipment |
|---|---|---|
| <img src="screenshots/55-fd-add.png" width="250" alt="Adding an FD"> | <img src="screenshots/56-things.png" width="250" alt="Equipment by place and mandal, with what needs repair"> | <img src="screenshots/57-thing-add.png" width="250" alt="Adding equipment"> |

| A mandal's page lists its own equipment |
|---|
| <img src="screenshots/58-team-things.png" width="250" alt="A mandal's page lists its own equipment"> |

## Settings

| Settings menu | Places | Roles and what each may do |
|---|---|---|
| <img src="screenshots/11-settings.png" width="250" alt="Settings menu"> | <img src="screenshots/12-places.png" width="250" alt="Places"> | <img src="screenshots/13-roles.png" width="250" alt="Roles and what each may do"> |

## Roles, history and my details

| Editing a role's rights | History: who changed what, old and new value | My details: language, hide my number, PIN, log out |
|---|---|---|
| <img src="screenshots/14-role-edit.png" width="250" alt="Editing a role's rights"> | <img src="screenshots/15-history.png" width="250" alt="History: who changed what, old and new value"> | <img src="screenshots/16-me.png" width="250" alt="My details: language, hide my number, PIN, log out"> |
