# Admin panel

Status: built, and running on this computer with a database of its own. Not online yet.

One private place, at `/admin`, where your team logs in and controls what a buyer sees: every home, its price, carpet area, room sizes and status, and every "Book a visit" request. A change saved here shows on the public site when a page is opened, or when the buyer comes back to the tab.

**Words used below.** A *home* is a flat you sell, for example 2801. A *room* is a room inside it (living, kitchen, bedroom).

## Open it

1. Run `npm run dev`. It starts the site and the server that keeps the data.
2. Open http://localhost:5173/admin.
3. The first time, it asks you to make the Owner's login: your name, email and a password, then a code from an authenticator app on your phone. Keep the ten spare codes somewhere safe. This page works once.
4. In People, invite the others. You get a link for each to send yourself; no email is sent. While the panel runs only on this computer, those links open only here.

Lost both the phone and the spare codes? Stop the site and run `npm run reset-login -w @re/api -- your@email`.

## What was decided

| # | Question | Answer (29 December 2026) |
|---|---|---|
| 1 | Who logs in? | Three roles: Owner, Manager, Sales |
| 2 | How do they log in? | Email and password; Owners also type a 6-digit code from a phone app |
| 3 | Where does the data live? | On this computer first; online later, on a Postgres server such as Neon |
| 4 | How does a new enquiry reach you? | In the panel, with a count of new ones. No email yet |
| 5 | Do buyers see prices of sold homes? | No: "Sold", with no price anywhere, also not in the data the browser receives |
| 6 | Do holds end by themselves? | No. A home stays on hold until someone changes it |
| 7 | "Price on request" for one home? | No. Every open home shows its price |
| 8 | Are old enquiries erased by themselves? | No. Erase them by hand, in the enquiry |

About 8: the privacy notice says details are kept only as long as the enquiry needs. Until there is an automatic rule, somebody has to look through the old ones now and then.

## The pages

| Page | What it does |
|---|---|
| **Dashboard** | Value still to sell, on hold and sold. Enquiries by week and by stage. How many homes of each tower and type are open. Who needs a call, and the latest changes |
| **Homes** | All 222, as a table or as the towers. Filter, sort, search (`20-30` finds those floors). Choose many to change their status, or their prices by percent, amount or rate per sq ft; you see every old and new price first, and can undo |
| **A floor** | The plan in the colours of the statuses, with each home's price and status beside it |
| **A home** | Status, who it is held for or sold to, price, parking, other charges, GST and the total; areas; every room's size; parking spaces, furnishing, possession and private notes; and its history |
| **Home types** | Name, beds, baths, carpet area and room sizes of the 3 BHK and 2 BHK. Every home follows its type unless it has a value of its own |
| **Enquiries** | Every request from the site: stage, who handles it, visit, follow-up, notes and calls, the wording they agreed to. Visits by day. Marking one Booked offers to mark the home sold. "Add an enquiry" is for people who ring or walk in: how they came, and that they said yes to being called. "Erase this person's details" removes a person for good, from the backups too |
| **Settings** | Name, address, phone, WhatsApp, RERA, places nearby, amenities, and the "imaginary project" notice |
| **People** | Invite, change role, switch off, new password link |
| **Activity** | Who changed what, and when. It cannot be altered or deleted, not even by the Owner |
| **Backups** | A copy of everything each night, kept for 30 days. "Put back" first shows what would change. "Download everything" saves a file on your own computer |
| **Your own page** | Password, phone code, and alerts on this device |

**Alerts:** each person turns them on for each phone or laptop, under their own name in the menu. New enquiries then show up there even with the panel closed: the home and the day, never a name. On an iPhone the panel must first be on the home screen (Share, Add to Home Screen) and opened from there.

**Excel:** "Download for Excel" gives a CSV file, which Excel opens. Change status, prices, charges or areas, save it as CSV and upload it: you see every change, and every mistake, before anything is saved.

**Room sizes** changed here change the *numbers* on the site. The 3D home and the walkthrough are made from the floor plan, so a real change of layout still needs a new render.

## What each role can do

| | Owner | Manager | Sales |
|---|:-:|:-:|:-:|
| See the dashboard and homes | ✓ | ✓ | ✓ |
| Mark homes open, on hold or sold | ✓ | ✓ | ✓ |
| Change prices, areas, rooms and types | ✓ | ✓ | – |
| Work on enquiries | ✓ | ✓ | Their own, and those nobody has taken |
| Erase a person's details, download files | ✓ | ✓ | – |
| Add an enquiry, get alerts | ✓ | ✓ | ✓ |
| Settings, people, activity, backups | ✓ | – | – |

The server checks these on every request; hiding a button is not protection by itself.

## How it is kept safe

- For now any password is accepted, even one character. Passwords are stored only as Argon2id hashes. The login cookie can't be read by scripts. Five wrong tries close a login for 15 minutes. A login lasts 12 hours, or 30 minutes without use on a shared computer.
- If two people edit the same home, the second is told and nothing is overwritten.
- Buyers' browsers receive only what the site shows: no notes, no names, no charges, no sold prices.
- The Book a visit form has a limit per visitor and a hidden trap for spam. Names and phone numbers never go into the activity list.
- If the server is off, the site shows the last copy it had, and the form says that the request could not be sent.

**Backups.** The nightly copies are in the same database as everything else: they undo a mistake. Against losing the database itself, download a copy each month (the dashboard reminds an Owner) and keep it private, as it holds buyers' details. Putting a copy back returns homes, home types and settings to what they were; enquiries that are here stay as they are, and those that are gone come back. Logins and the activity log are not in a copy. To begin again on a new database: make the Owner's login, invite the team, then put the file back. If someone was erased after the file was made, erase them again.

## Not built

Email or WhatsApp messages, holds that end by themselves, "Price on request", automatic erasing, editing the disclaimer and privacy text, hiding a floor or home from the site, homes sold by month, online payments, buyer logins, uploading new plans or renders, several projects on one site. Each can be added without redoing this.

## Going online

The API runs on Vercel beside the site, as a function (`api/index.mjs`, made from `apps/api/src/vercel.ts`), with a Neon database behind it. Until both settings below are there, `/admin` online says what is missing and the site shows the sample homes.

1. In Vercel, open the project, then **Storage**, **Create Database**, **Neon**. Choose the region **Singapore** (Neon has none in India; the API runs there too) and the free plan. Connect it to this project for **Production**, and leave the connection's name or prefix empty: the setting must be called `DATABASE_URL`. Vercel fills it in by itself.
2. In **Settings**, **Environment Variables**, add `SETUP_KEY`: a long random text that only you know, for Production. Whoever has it can make the first Owner.
3. In **Deployments**, choose **Redeploy** on the newest one: settings count only from the next deployment.
4. Open `/admin` at the live address, make the Owner's login with that key, and add the phone code. Tables and sample homes are put in by the first visit.
5. Real price list, statuses, RERA number and phone numbers; then switch off the imaginary-project notice in Settings. The map on the Location panel is made up too (`tools/map/imagine.py`): a real project needs a real one.
6. A lawyer confirms the privacy notice and the consent wording (DPDP Act, 2023).
7. Download a copy from Backups. Test every role at the live address. Then remove the `noindex` that keeps the site out of search engines.

**Before a new version goes live** Vercel checks the types and runs every server test (`npm run check`). If one fails, the version is not put online and the last good one stays. The tests use a database of their own in memory, never the real one.

**Speed.** Vercel keeps the homes and prices close to visitors and answers with them at once, without waking the database. Saving anything that shows on the site throws that copy away before the panel says "saved". If the database can't be reached, visitors still see the last copy. The nightly backup is asked for by Vercel too (`crons` in `vercel.json`, about 2 am in India).

The database on a laptop and the one online are separate: homes, people and enquiries entered in one are not in the other. Online, passwords always need at least 10 characters that aren't easy to guess; on a laptop anything will do until `STRICT_PASSWORDS` in `packages/shared/src/admin.ts` is on. The limits on how often someone may ask are counted by each running copy of the function; the wait after five wrong passwords is kept in the database, so it holds for all of them.

On another host: `npm start -w @re/api` with the settings in `apps/api/.env.example`, and `/api` sent to it.
