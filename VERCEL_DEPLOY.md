# Deploying FinCore Accounting to Vercel

FinCore is a static Vite + React SPA backed directly by Firebase Authentication (Google Sign-In) and Cloud Firestore. No backend server process is required on Vercel.

## 1. Push to GitHub & Import into Vercel

1. Push this repository to GitHub (or deploy directly with the Vercel CLI: `npx vercel --prod`).
2. In Vercel, click **Add New → Project** and select your repository.
3. Vercel automatically reads `vercel.json`:
   - **Framework Preset:** Vite
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
4. Click **Deploy**.

## 2. Authorize Your Vercel Domain in Firebase Auth (Required)

Google Sign-In popups will fail with `auth/unauthorized-domain` until your Vercel domain is allowlisted:

1. Open the [Firebase Console](https://console.firebase.google.com/) and select your project (`gen-lang-client-0166087232`, or your own project).
2. Go to **Authentication → Settings → Authorized domains**.
3. Click **Add domain** and add:
   - Your production domain (e.g. `your-app.vercel.app`)
   - Any custom domain you attach in Vercel.

`vercel.json` already sets `Cross-Origin-Opener-Policy: same-origin-allow-popups` so Google Sign-In popups work cleanly in production browsers.

## 3. Environment Variables (Optional)

By default, the app uses `firebase-applet-config.json` (which only holds public client-side Firebase identifiers). No environment variables are required to deploy against your existing Firestore database.

If you want to point your Vercel deployment at a **separate** Firebase project, set these variables under **Vercel → Project Settings → Environment Variables** (see `.env.example`):

- `VITE_FIREBASE_API_KEY`
- `VITE_FIREBASE_AUTH_DOMAIN`
- `VITE_FIREBASE_PROJECT_ID`
- `VITE_FIREBASE_DATABASE_ID`
- `VITE_FIREBASE_STORAGE_BUCKET`
- `VITE_FIREBASE_MESSAGING_SENDER_ID`
- `VITE_FIREBASE_APP_ID`
- `VITE_FIREBASE_MEASUREMENT_ID` (optional)

If deploying against a new Firebase project, remember to deploy `firestore.rules` to that project as well using the Firebase CLI (`firebase deploy --only firestore:rules`).
