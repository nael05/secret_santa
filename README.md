# Secret Santa

A lightweight Secret Santa app for organizing multiple gift exchanges. Create an event for each occasion, choose its participants and rules, and share one permanent personal link per participant. Each link lists all of that person's current and future events.

## Features

- Create multiple events with separate participant lists, themes, budgets, dates, and custom rules.
- Reuse participants across events while keeping one personal link per person.
- Randomly assign each participant to someone else. No one is assigned to themselves.
- Let participants reveal each event's recipient separately.
- Store assignments on the server rather than in participant links.
- Copy an individual participant link or all links at once.
- Responsive interface for desktop and mobile.

## Deploy to Vercel

The app uses Vercel Functions for its API and Neon Postgres for persistent event data. GitHub Pages cannot run the backend.

### 1. Create a Neon database

1. Create a project at [Neon](https://neon.tech/).
2. Copy the database connection string from the project's **Connect** dialog.

The app creates its database tables automatically on the first API request.

### 2. Import the GitHub repository into Vercel

1. In [Vercel](https://vercel.com/), choose **Add New → Project** and import this repository.
2. Leave the project root at the repository root. Vercel detects the static site and the `/api` function automatically.
3. Add these environment variables to the Vercel project:

| Variable | Value |
| --- | --- |
| `DATABASE_URL` | The Neon Postgres connection string |
| `PARTICIPANT_SIGNING_KEY` | A new random key generated with the command below |
| `ADMIN_PASSWORD` | The password used to unlock the organizer area |

Generate a signing key locally with Node.js:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
```

Keep the signing key private and do not change it after participants have received their links. Changing or losing it invalidates existing participant links.

4. Deploy the project and open its HTTPS URL.

The organizer area is protected by `ADMIN_PASSWORD`; participant links remain public. Set the password in Vercel's project environment settings, not in source code. Use a unique, strong passphrase for a public deployment; a short password such as `na123` is easy to guess. Admin sessions are stored in an HTTP-only cookie and expire after 12 hours.

Vercel uses Neon for all deployed organizer, participant, event, and assignment data. The local file-based server is only for local development; it does not share data with the Vercel deployment.

## Run locally

Requires Node.js 20 or later.

```powershell
npm install
npm start
```

Open <http://localhost:3000>. Local data and the local link-signing key are saved outside the project folder in `secret-santa-data`. To use another location, set `DATA_DIR` before starting the server.
Set `ADMIN_PASSWORD` in the same shell before running `npm start`.

Run the automated tests with:

```powershell
npm test
```

To run the Vercel API locally against a Neon database, use `vercel dev` after setting `DATABASE_URL` and `PARTICIPANT_SIGNING_KEY` in your Vercel project environment.

## Sharing links

Add each participant to the organizer's people list once. Select the people joining each event, configure that event's rules, and create its draw. The same personal link lists that participant's existing events and any events added later. Send each link privately to the matching participant.

The organizer's management session is saved in that browser's local storage. Use the same browser to manage events and copy participant links.

## Privacy

Assignments are stored in the database and are not included in participant links or organizer event-list responses. A recipient is returned only when their participant link requests that specific reveal. Anyone who obtains a participant's link can access that participant's events and reveal their assignments, so share links privately.

The organizer dashboard displays participant links so they can be shared manually. As a result, an organizer can also open those links and reveal the assignments. This app does not cryptographically prevent the organizer from viewing the results.
