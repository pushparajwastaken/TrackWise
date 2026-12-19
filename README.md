# TrackWise 💸

A personal finance app built with Next.js: record spending and income, keep to a budget, stay on top of recurring bills and save towards goals.

Built as the first project in my **30 Projects in 30 Weeks** challenge, TrackWise focuses on real-world full-stack development practices including authentication, database management, API design, and data visualization.

## Features

* 🔐 Google sign-in
* 💰 Add, edit and delete spending and income, with suggested categories
* 💬 Paste bank SMS, review what was read, then add it; duplicates are spotted
* 🎯 Monthly budget and optional daily limit
* 🗂️ Optional monthly limit for each spending category
* 📊 Spending by category and by week
* 🧾 Recurring bills with due dates, part payments and history; payments count as spending
* 🏦 Savings goals with contributions and deadlines
* 📱 Installable on phones (PWA), with an offline notice

Dates follow Indian time (Asia/Kolkata) and amounts are in rupees.

## Tech Stack

* **App:** Next.js (App Router), React, TypeScript, Tailwind CSS, shadcn/ui, Recharts
* **Server:** Next.js route handlers, NextAuth.js (Google), Zod
* **Database:** PostgreSQL, using `pg`
* **Tests:** Vitest

## Getting Started

You need Node.js 24 and a PostgreSQL database.

### 1. Install

```bash
git clone https://github.com/pushparajwastaken/TrackWise.git
cd TrackWise
npm install
```

### 2. Configure

Create a `.env.local` file in the project root.

```env
DB_CONNECTION_URI=

GOOGLECLIENT_ID=
GOOGLECLIENT_SECRET=

NEXTAUTH_SECRET=
NEXTAUTH_URL=http://localhost:3000
```

In the Google Cloud console, add `http://localhost:3000/api/auth/callback/google` as an authorised redirect URI. If a setting is missing, the server logs its name when it starts and pages return an error. `NEXTAUTH_URL` is not needed on Vercel.

### 3. Create the tables

In a **new, empty** database, run every `*.up.sql` file in `db/migrations` in filename order:

```bash
for f in db/migrations/*.up.sql; do psql "$DB_CONNECTION_URI" -v ON_ERROR_STOP=1 -f "$f"; done
```

For a database that already has data, read each file first and run only the ones it has not had. Most have a matching `*.down.sql` file that undoes them.

### 4. Run

```bash
npm run dev
```

Open <http://localhost:3000>.

## Checks

```bash
npx tsc --noEmit
npx eslint src
npm test
npm run build
```

The API tests need a throwaway PostgreSQL database and are skipped without one. They **delete and rebuild every table**, so they only accept a database on your own machine:

```bash
docker run -d --rm --name trackwise-test -e POSTGRES_PASSWORD=postgres -p 5433:5432 postgres:17
TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5433/postgres npm test
```

GitHub Actions runs the same checks on every push to `main` and every pull request.

## Project Structure

```text
db/migrations/       database schema, in order
public/              icons and the service worker
src/
├── app/             pages: dashboard, expenses, import, bills, savings
│   └── api/         route handlers and their tests
├── components/      UI, grouped by feature
├── lib/             money, dates, categories, bills, savings, database
├── schema/          request validation
├── test/            test database helper
├── instrumentation.ts   checks settings when the server starts
└── proxy.ts         redirects signed-out visitors
```

## Contributing

Contributions, issues, and feature requests are welcome. Feel free to fork the repository and submit a pull request.

---

If you found this project helpful, consider giving it a ⭐ on GitHub.
