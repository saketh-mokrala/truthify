# TRUTHIFY — Multiplayer web starter

A React + Firebase starter for private Truth or Dare rooms, capped at 13 players, with anonymous sign-in and real-time text chat.

## Important current limitations

- This is a starter project, not a hosted public website.
- Live room membership and text chat use Firebase once configured.
- The starter does **not** include live voice calling. A voice provider (for example, a hosted WebRTC/SFU service) and its credentials must be selected and configured before 13-person voice can work reliably. Do not expose provider secrets in browser code.
- The current turn/score UI is intentionally basic and needs further server-side validation before public use. Do not treat client-side game actions as cheat-proof.

## 1. Configure Firebase

1. In Firebase Console, open Project settings → General → Your apps → TRUTHIFY Web.
2. Copy the web app config values into a new file named `.env` in this project folder, using `.env.example` as the template. Keep the `VITE_` prefixes.
3. In Firebase Console → Authentication → Sign-in method, enable Anonymous.
4. In Firestore Database → Rules, publish the contents of `firestore.rules` after reviewing them. These rules are a starter and should be reviewed and tested before public launch.

## 2. Run locally

Install Node.js (LTS), then in Terminal from this folder:

```bash
npm install
npm run dev
```

Open the local URL printed by Vite, usually `http://localhost:5173`.

## 3. Build for hosting

```bash
npm run build
```

The production files will be in `dist/`. Deploy `dist/` to a static host such as Firebase Hosting. Configure the host's environment variables with the same Firebase web config values.

## Firebase configuration fields

- `VITE_FIREBASE_API_KEY`
- `VITE_FIREBASE_AUTH_DOMAIN`
- `VITE_FIREBASE_PROJECT_ID`
- `VITE_FIREBASE_STORAGE_BUCKET`
- `VITE_FIREBASE_MESSAGING_SENDER_ID`
- `VITE_FIREBASE_APP_ID`

Never share Google passwords, service-account JSON files, private keys, or verification codes.
