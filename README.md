# Secret Santa

A lightweight, dependency-free web app for organizing a Secret Santa gift exchange. Add participants, set the theme, budget, exchange date, and custom rules, then create a unique private link for each participant.

## Features

- Add and remove participants; duplicate names are rejected.
- Set an optional theme, gift budget, exchange date, and custom rules.
- Randomly assign each participant to someone else. No one is assigned to themselves.
- Generate a separate, unguessable link for every participant.
- Reveal the recipient and exchange rules on the participant's page.
- Copy an individual link or all links at once.
- Keep generated links in the browser so they are available after a reload.
- Responsive layout for desktop and mobile.

## Run locally

The app is static and requires no dependencies. Start a local web server from the project directory:

```powershell
python -m http.server 8000
```

Open <http://localhost:8000> in your browser. A secure context (`localhost` or HTTPS) is required for the Web Crypto API used to generate and encrypt links.

## Deploy to GitHub Pages

1. Push the project files to the `main` branch of your GitHub repository.
2. Open **Settings → Pages** in the repository.
3. Under **Build and deployment**, select **Deploy from a branch**.
4. Choose the `main` branch and the `/(root)` folder, then save.
5. Once deployment is complete, open the HTTPS URL provided by GitHub Pages and create your draw there.

Share each link privately with the participant whose name appears beside it. Each link opens directly to that participant's reveal page.

## Privacy note

This is a static, client-side app; it does not use a server. Each link contains its participant's assignment encrypted with AES-GCM, but the decryption key is also included in that link. The app does not display assignments on the organizer page, but the person who creates the draw could discover them by inspecting or opening the links. To prevent the organizer from accessing the assignments, a backend would be required to store the draw and reveal each assignment only to the holder of its token.
