# Admin panel plan

Status: plan only, nothing built yet. The page at `/admin` is a placeholder today.

## What it is for

One private place, at `/admin`, where your team logs in and controls everything a buyer sees: every floor, every home on it, its price, carpet area and status, and every "Book a visit" request that comes in. A change saved here shows on the public site within seconds, with no developer involved.

Today the site reads its data from a file in the code (`packages/shared/src/mock/aravaliCrest.ts`): 2 towers, 74 floors, 222 homes, all sample data. "Book a visit" saves nothing. The admin panel replaces that file with a database.

**Words used below.** A *home* is a flat you sell (you called it a room, for example 2801). A *room* is a room inside it (living, kitchen, bedroom).

## Decisions I need from you

My suggestion is in the last column. If you agree with all of it, just say "go with your suggestions".

| # | Question | My suggestion |
|---|---|---|
| 1 | Who logs in? | Three roles: **Owner** (everything), **Manager** (homes, prices, enquiries), **Sales** (enquiries and status only, cannot change prices) |
| 2 | How do they log in? | Email and password, plus a 6-digit code from an authenticator app for Owners |
| 3 | What happens to a home on hold? | A hold has a name, a reason and an end date. It returns to Available by itself when the date passes, and the owner of the hold is told a day before |
| 4 | Do buyers see prices of sold homes? | No: "Sold", no price |
| 5 | Can a price be hidden? | Yes, per home: "Price on request" |
| 6 | How should a new enquiry reach you? | Email at once, and a badge in the panel. WhatsApp later, because it needs a paid business account |
| 7 | How long are enquiries kept? | 24 months after the last contact, then the personal details are erased and only the counts stay |
| 8 | One project or many? | Build for one project now, but store data so that more can be added later |

## The screens

### 1. Login: `/admin`

- Email, password, "Forgot password".
- Five wrong tries locks that email for 15 minutes.
- Signed out after 12 hours, or after 30 minutes without use on a shared computer.
- There is no public sign-up. The Owner invites people from inside.

### 2. Dashboard: `/admin`, after login

The first thing you see each morning.

- **Homes:** total, available, on hold, sold, each a link to that list; the same split by tower and by 2 BHK / 3 BHK.
- **Value:** total price of what is left, and of what is sold.
- **Enquiries:** new today, waiting for a first call, visits today and this week.
- **Needs attention:** enquiries nobody has called for 24 hours, holds that end soon, homes with no price.
- **Chart:** enquiries per week, and homes sold per month.
- **Latest changes:** who changed what, from the activity log.

### 3. Inventory: `/admin/homes`

All 222 homes, in two views:

- **Tower view:** a grid with a row for each floor and a cell for each home, coloured by status. It reads like the building, so a sold-out floor is obvious. Click a cell to edit that home.
- **Table view:** tower, floor, home, type, carpet area, price, status, last changed. Search, sort, and filter by any of them.

**Changing many at once**, because editing 222 homes one by one is not realistic:

- Select homes (or a whole floor, or floors 20 to 30) and set the status.
- Change prices by an amount, a percentage, or a rate per sq ft with a rise for each floor. You see every old and new price before you confirm.
- Export to Excel, edit there, and import it back. The import shows what will change, and any mistakes, before anything is saved.

### 4. A floor: `/admin/towers/a/floors/28`

- Floor number, which floor plan it uses, and whether it is shown on the site.
- The plan itself, with its three homes coloured by status.
- Each home's status and price, editable right there.

### 5. A home: `/admin/homes/2801`

| Section | Fields |
|---|---|
| **Basics** | Home number, tower, floor, type (2 or 3 BHK), facing, side, shown on the site or not |
| **Areas** | Carpet area, balcony area, built-up area (optional). Comes from the type, and can be overridden for one home |
| **Rooms** | Every room inside: name, length, width, area, flooring, note. Comes from the type, and can be overridden |
| **Price** | Base price, floor rise, parking, other charges, GST, total. Price per sq ft is worked out. "Price on request" switch |
| **Status** | Available, on hold (who for, until when, why) or sold (date, buyer reference) |
| **Extras** | Parking spaces, furnishing, possession date, private notes the public never sees |
| **History** | Every change to this home: what, who, when |

"Preview" opens the public page as the buyer would see it.

> Changing a room's size here changes the *numbers* on the site. The 3D home and the walkthrough are pictures made from the floor plan, so a real change of layout still needs a new render.

### 6. Home types: `/admin/types`

3 BHK (1,098 sq ft) and 2 BHK (812 sq ft): beds, baths, areas, room list and sizes. Change it once here and every home of that type follows, except where a home has its own value.

### 7. Enquiries: `/admin/enquiries`

Every "Book a visit" submission lands here.

- **List:** name, phone, preferred day, the home or floor they were looking at, time received, stage, who is handling it. New ones on top, in bold.
- **Stages:** New → Called → Visit booked → Visited → Negotiating → Booked, or Not interested.
- **Open one** to see the full details, what they were viewing, notes, the next follow-up date, and buttons to call or open WhatsApp.
- **Link a home:** marking an enquiry Booked offers to mark that home sold.
- **Repeat visitors:** the same phone number is shown as one person with several enquiries.
- **Calendar** of booked visits by day.
- **Export** to Excel (Owner and Manager only; each export is recorded).
- **Consent:** the exact wording they agreed to, and when. One button erases a person's details if they ask.

### 8. Settings: `/admin/settings`

- **Project:** name, tagline, address, places nearby, amenities.
- **Contact:** phone, WhatsApp, email for new enquiries.
- **Legal:** RERA number, authority, website, disclaimer and privacy text.
- **People:** invite, change role, switch off (Owner only).
- **Activity log:** every change, searchable. It cannot be edited or deleted, by anyone.

## What each role can do

| | Owner | Manager | Sales |
|---|:-:|:-:|:-:|
| See dashboard and homes | ✓ | ✓ | ✓ |
| Put on hold, release a hold | ✓ | ✓ | ✓ |
| Mark sold, or undo it | ✓ | ✓ | – |
| Change prices and areas | ✓ | ✓ | – |
| Work on enquiries | ✓ | ✓ | Their own, and unassigned |
| Export data | ✓ | ✓ | – |
| Project, contact and legal settings | ✓ | – | – |
| People and activity log | ✓ | – | – |

These rules are checked on the server. Hiding a button is not protection by itself.

## How it works underneath

```
Buyer's browser ──► public site ──► GET /api/public/project ──┐
                                └─► POST /api/public/enquiries ├──► API ──► Postgres database
Your team ──► /admin (login) ─────► /api/admin/...  ──────────┘       └──► email for new enquiries
```

- **Same website, same look.** `/admin` is part of the existing React app, but loads separately, so buyers never download it.
- **API:** Node with Fastify, in `apps/api`, as the README already planned.
- **Database:** Postgres on Neon, through Prisma.
- **Hosting:** the site is set up for Vercel; the API can run there too, so there is one place to manage. Neon and Vercel both have free plans to start on. Check their current limits, and Vercel's rules on commercial use, before launch.
- **If the API is down,** the public site shows the last saved copy of the data rather than an empty page.

### Database tables

| Table | Holds |
|---|---|
| `projects` | Name, contact, location, amenities, RERA and legal text |
| `towers`, `floors` | Each tower; each floor, its plan, shown or hidden |
| `unit_types`, `unit_type_rooms` | 2 BHK and 3 BHK, areas, rooms and sizes |
| `units` | Each home: number, floor, type, facing, status, price parts, overrides, version |
| `unit_rooms` | Only the rooms that differ from the type |
| `holds` | Home, person, reason, start, end, released by |
| `enquiries` | Name, phone, day, home, stage, assigned to, consent wording and time |
| `enquiry_notes` | Notes and calls, by whom and when |
| `users`, `sessions` | Team members, roles, logins |
| `activity_log` | Who, what, old value, new value, when |

Two details that prevent real problems:

- **Money is stored as whole rupees**, never as decimals, so totals never drift.
- **Every home has a version number.** If two people edit home 2801 at once, the second is told it changed and sees both versions, instead of silently overwriting the first. The same check stops one home being sold twice.

### Security and privacy

- Passwords stored only as Argon2 hashes; login cookies the page's scripts cannot read.
- Every admin request is checked for login and role; every field is checked before saving.
- The Book a visit form gets a limit per visitor and a hidden trap field against spam.
- The public address returns only public fields: no notes, no buyer names, no hold details.
- Personal details never appear in the server's logs. Daily database backups.
- India's data protection law (DPDP Act, 2023) covers the enquiry details: consent is recorded, details can be erased on request, and old ones are removed on schedule. Please have a lawyer confirm the final wording.

## Build order

Each phase ends with something you can open and try, and nothing is pushed until you say so.

| Phase | What you get | Done when |
|---|---|---|
| **1. Base** | Database, API, today's 222 homes moved in, login, roles | You can log in, a wrong password is refused, and the public site looks exactly as before but reads from the database |
| **2. Homes** | Inventory, floor and home pages, types, changing many at once, history | You change a price or status and see it on the site |
| **3. Enquiries** | Book a visit saves, email alert, inbox, stages, notes, erase | A test booking on the site appears in the panel and in your email |
| **4. Dashboard** | Counts, value, charts, needs attention | The numbers match the inventory exactly |
| **5. Settings and import** | Project details, people, activity log, Excel in and out | You add a team member and import a price list |
| **6. Launch check** | Security review, permission tests for each role, backup restored once as a test, phone layout | Everything above tested on the live address |

Phases 1 to 3 make it useful. 4 and 5 make it comfortable.

**Kept out for now:** online payments, buyer logins, WhatsApp automation, uploading new floor plans or renders, several projects on one site. Each can be added later without redoing this work.

## What I will need from you

1. Your answers to the decisions above.
2. A Neon account and the Vercel project it should run on. You create these and keep the passwords; I only need the connection set as a secret.
3. The email address new enquiries should go to, and the first Owner's email.
4. The real price list, statuses, RERA number and phone numbers. Until then it runs on the sample data, and the "demo" notice stays on the site.
