# Gather — Event Ticket Booking System

Gather is a full-stack event discovery and ticket booking app built for the Incubyte Event Ticket Booking System assessment. It includes a responsive React single-page app, a REST API, persistent SQLite storage, JWT authentication, user/admin roles, event search, and transactional booking and cancellation flows.

![Gather event discovery page](./screenshots/events-dashboard.png)

## What it does

- Register and sign in with email and password.
- Browse upcoming concerts, conferences, sports, and theatre events.
- Filter by name, venue, category, date range, and ticket price.
- Book one or more tickets, with availability checked and decremented atomically.
- View personal bookings and cancel a booking before its event starts. Cancellation restores its seats.
- See a booking immediately in **My tickets**; ticket details are cached per account in this browser and refreshed from the database when you sign in.
- Manage events as an administrator: create, edit, delete, and add seats.
- Persist user, event, and booking records in a local SQLite database.
- Remember the signed-in email and session on this device without storing a raw password in browser storage.

Ticket prices are displayed in INR; payment processing is intentionally outside this assessment's scope. Account passwords are hashed with bcrypt by the API. Use your browser's built-in password manager if you want to save a password on your device.

## Technology

- **API:** Node.js, TypeScript, Express 5, Zod request validation, JWT, bcrypt
- **Database:** SQLite via `better-sqlite3`; the default database is `data/events.sqlite`
- **Web:** React, TypeScript, Vite, Tailwind CSS 4, Lucide icons
- **Tests:** Node test runner, Supertest, and isolated temporary SQLite databases

## Run locally

Prerequisite: Node.js 22 or later with npm.

1. Copy `.env.example` to `.env`. The API reads `.env` from the repository root, including when started from its workspace.
2. Set `JWT_SECRET` to a random secret of at least 32 characters. Set `ADMIN_EMAIL` and `ADMIN_PASSWORD` to the credentials for your local administrator; choose a strong password of at least 8 characters. `ADMIN_NAME` is optional.
3. Keep `SEED_SAMPLE_EVENTS=true` for a first-run showcase. The five sample events are inserted only when the events table is empty. Set it to `false` to start with a blank event list.
4. Install dependencies and start both apps from the repository root:

   ```powershell
   npm install
   npm run dev
   ```

5. Open [http://localhost:5173](http://localhost:5173). The API listens at [http://localhost:4000](http://localhost:4000).
6. Sign in with the admin credentials from `.env` to manage events, or register a regular account to make bookings.

The API creates the SQLite database and its tables on first start. The database path can be changed with `DATABASE_PATH`; relative paths are resolved from `apps/api`. Admin bootstrap only creates the configured administrator if the account does not already exist. It does not reset an existing account's password.

### Production builds

```powershell
npm run build
npm run start --workspace @ticketing/api
```

The web build is in `apps/web/dist`. For a separate frontend host, set `VITE_API_URL` to the API's public base URL at build time and set the API's `WEB_ORIGIN` to the frontend origin. The local Vite development server proxies `/api` to port 4000.

## API

All JSON errors have an `error` message; validation responses can also contain field-level `details`. Protected routes require `Authorization: Bearer <token>`. New registrations always receive the `user` role; the administrator is provisioned from server environment variables rather than a public registration option.

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| `POST` | `/api/auth/register` | Public | Create a user account |
| `POST` | `/api/auth/login` | Public | Authenticate and receive a JWT |
| `GET` | `/api/events` | Public | List upcoming events |
| `GET` | `/api/events/search` | Public | Search using `name`, `venue`, `category`, `dateFrom`, `dateTo`, `minPrice`, and `maxPrice` |
| `POST` | `/api/events` | Admin | Create an event |
| `PUT` | `/api/events/:id` | Admin | Update an event |
| `DELETE` | `/api/events/:id` | Admin | Delete an event (blocked while bookings reference it) |
| `POST` | `/api/events/:id/book` | User | Book `{ "tickets": 2 }` |
| `POST` | `/api/events/:id/add-seats` | Admin | Add `{ "seats": 50 }` seats |
| `GET` | `/api/bookings/me` | User | List the signed-in user's bookings |
| `POST` | `/api/bookings/:id/cancel` | Booking owner | Cancel a booking before the event starts |
| `GET` | `/api/health` | Public | Health check |

Event codes are unique (case-insensitive). Ticket counts and seat additions must be positive whole numbers. Booking, price capture, and seat decrement run in one SQLite write transaction; cancellation status changes and seat restoration are also atomic.

## Tests and verification

Run the API integration suite:

```powershell
npm test
```

The tests cover registration/login and duplicate accounts, admin authorization and unique event codes, event search filters, event administration, ticket validation and capacity, booking price snapshots, booking ownership, cancellation and seat restoration, past events, and idempotent demo seeding.

### Latest local test report

- API integration tests: **8 passed, 0 failed**
- API TypeScript production build: **passed**
- React TypeScript check and Vite production build: **passed**
- Dependency audit during installation: **0 vulnerabilities reported**

## My AI Usage

- **AI tool:** GitHub Copilot, accessed through the Copilot SDK in VS Code.
- **How I used it:** I asked it to read the assessment PDF before coding, scaffold the API and React app, draft integration tests, implement the booking and admin flows, and help validate the TypeScript builds and test suite.
- **Reflection:** AI assistance helped turn a long requirements document into an executable test checklist and accelerated the initial implementation. The generated work was checked against the assessment's business rules and then validated with local API integration tests and production builds. I would still review the code and discuss the security, data-integrity, and design choices before submission.

### Assessment submission reminder

The assessment requires a **complete, unedited export of every AI chat session** in a root `prompts/` directory. I cannot export the host application's complete raw chat-history artifact from this workspace, so do not treat this README section or a reconstructed transcript as that deliverable. Before submitting, export this session and any other assessment sessions from the Copilot interface exactly as saved by the tool and place those original files in `prompts/`. Redact personal information and local paths if necessary, as the assessment permits.

## Screenshots

The `screenshots/` folder contains captures of the finished application. Refresh them after changing the local app or before making a final submission.
