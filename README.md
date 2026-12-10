# Secret Santa

A lightweight Secret Santa app for running multiple gift exchanges. Create an event for each occasion, choose its participants and rules, and share one permanent personal link per participant. Each link shows all of that person's current and future events.

## Features

- Create and manage multiple events with separate participant lists, themes, budgets, dates, and custom rules.
- Reuse a participant across events while keeping one personal link for them.
- Randomly assign each participant to someone else. No one is assigned to themselves.
- Reveal each event's recipient only when the participant chooses to open that draw.
- Keep assignments on the server instead of exposing them in participant links.
- Copy an individual participant link or all links at once.
- Responsive interface for desktop and mobile.

## Run locally

Requires Node.js 20 or later. No third-party packages are needed.

```powershell
npm start
```

Open <http://localhost:3000>. The server creates its private data directory next to the project folder by default. To choose another location, set `DATA_DIR` before starting the server.

Run the automated tests with:

```powershell
npm test
```

## Deploy

This app requires a Node.js server and persistent storage. **GitHub Pages alone cannot run the backend** or preserve event data.

For example, to deploy on Render:

1. Push the project to a GitHub repository and create a Render **Web Service** from it.
2. Select the Node runtime, set the build command to `npm install`, and the start command to `npm start`.
3. Add a persistent disk to the service, mounted at `/var/data`.
4. Add the environment variable `DATA_DIR=/var/data`.
5. Deploy and use the HTTPS URL provided by Render.

Keep the persistent disk attached. It stores all events and the signing key used to validate personal links. Losing or replacing that disk invalidates participant links and deletes the event data.

## Sharing links

Add each participant to the organizer's people list once. Select the people joining each event, configure that event's rules, and create its draw. The same personal link will show that participant's events, including any events added later. Send each link privately to the matching participant.

The organizer's management session is saved in that browser's local storage. Use the same browser to manage events and copy participant links.

## Privacy

Assignments are stored on the backend and are not included in the participant's link or in the event list response. The recipient for an event is returned only when its participant link requests that specific reveal. Anyone who obtains a participant's private link can access that participant's events and reveal their assignments, so share links privately.
