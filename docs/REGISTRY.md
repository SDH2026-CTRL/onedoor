# The registry: saving applications to a SQL database

The public site keeps everything on the person's phone. The registry is the optional server that lets a bank's team receive applications. It is one file, `server/server.js`, with no dependencies. It stores applications in a local SQLite database and serves the same app with a "Save my application" step switched on.

## Run it

You need Node 22.5 or newer.

```
node server/server.js
```

It prints the address for this computer, the address for phones on the same Wi-Fi, and where the staff key and database file are.

| Setting | Default | What it does |
| --- | --- | --- |
| `PORT` | `8787` | Port to listen on |
| `STAFF_KEY` | made once, kept in `server/data/staff-key.txt` | Key for the staff screen and staff API |
| `DB_FILE` | `server/data/onedoor.sqlite` | Where the database lives |
| `COUNTRY` | `jamaica` | Which country file the app loads |
| `ALLOW_ORIGIN` | empty | Set to your site's address if the app is hosted somewhere else |

`server/data/` is never committed.

## What the applicant sees

1. They finish the three screens as usual.
2. On the last screen they enter their name and phone number, tick the consent box, and tap "Save my application". Name and phone are required, so the team can follow up and run surveys; the consent text says so.
3. They get an application ID such as `OD-7K3M-9QTX`. The letters leave out 0, O, 1 and I so it can be read over the phone.
4. Later, under "More options" on the first screen, they enter the ID to open the application, change it, and save again under the same ID.

Nothing is saved without a name, a phone number and the consent box.

## What staff see

Open `/staff` and enter the staff key.

- Counts: applications, how many matched nothing, how many have papers missing, and totals by status, parish, type of business, programme and channel.
- A table of applications with filters by status and bank, flags (needs a guarantee, papers missing, entered by a helper), a status to update, and a note.
- "Download all as a spreadsheet" for a CSV file.
- A "PDF" link beside each application ID, for a printable copy of that application with its status and staff note.
- A QR code for the address the page was opened from, so people can scan and try the app.

Statuses: received, being reviewed, sent to lender, approved, not approved, money paid out.

## The database

One table, `applications`, with one row per application. The columns staff filter on are stored separately (`status`, `channel`, `sector`, `region`, `need`, `bank`, `top_match_name`, and so on). The whole application file, in the open `onedoor.application/v1` format described in `DATA_FORMAT.md`, is kept in the `data` column. A second table, `history`, records when an application was created, edited or changed status.

Open it with any SQLite tool:

```
sqlite3 server/data/onedoor.sqlite "select id, status, region, top_match_name from applications;"
```

## API

| Who | Call | What it does |
| --- | --- | --- |
| Applicant | `POST /api/applications` | Save a new application. Body: `{application, contact, consent: true, channel}`. Returns `{id, status}`. |
| Applicant | `GET /api/applications/:id` | Open an application by its ID |
| Applicant | `PUT /api/applications/:id` | Save changes to it |
| Staff | `GET /api/staff/applications` | List applications |
| Staff | `GET /api/staff/applications/:id` | One application with its history |
| Staff | `PATCH /api/staff/applications/:id` | Change `status` or `note` |
| Staff | `GET /api/staff/applications/:id.pdf` | One application as a PDF |
| Staff | `GET /api/staff/stats` | Counts |
| Staff | `GET /api/staff/export.csv` | Everything as CSV |

Staff calls need the key in an `x-staff-key` header or a `?key=` parameter.

## Limits

- This is a pilot registry for testing, not a production system.
- The application ID is the only thing protecting an application. Anyone who has the ID can open and change it. A real service needs a second check, such as a code sent to the person's phone.
- There is one shared staff key, not staff accounts.
- It has no rate limiting and no encryption of the database file. Put it behind HTTPS and review it against the data protection law that applies before using it with real applicants.

## Requests for a person

When someone taps "Ask this bank to call me" or asks for a helper, the request is saved with who it is for (`recipient`), how the person wants to be contacted (`contact_pref`: call, whatsapp or text) and a status (open, contacted, done). On the team view (`/staff`), "Viewing as" shows one bank's or helper's inbox: only the requests sent to them. Everyone uses the same staff key for now; separate sign-ins per bank are not built yet.
