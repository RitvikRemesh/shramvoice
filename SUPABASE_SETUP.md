# Supabase phone sign-in and sync

## 1. Prepare the Supabase project

1. Create a Supabase project and enable **Phone** under **Authentication → Sign In / Providers**.
2. Configure an SMS provider and its credentials in Supabase. Phone OTP cannot send until this is enabled.
3. Run [`supabase/schema.sql`](./supabase/schema.sql) in the Supabase SQL Editor. It creates the wage-record table and restricts every row to its authenticated owner with Row Level Security.
4. In **Project Settings → API**, copy the project URL and the public anon/publishable key.

## 2. Connect ShramVoice

1. Serve this folder from a local web server (for example, `python -m http.server 8000`) and open `http://localhost:8000`. Use HTTPS when hosting publicly. Service workers, offline caching, and app installation require HTTPS or localhost; opening `index.html` directly with `file://` will not enable them.
2. Open **Account & sync**, enter the Supabase project URL and public anon/publishable key, then save the settings.
3. Enter a phone number in international format (for example, `+919876543210`), request the SMS code, and verify it.

The public key and session are stored in this browser's local storage. **Never enter a `service_role` or secret key**; the app rejects common service-key formats. Do not publish private backend credentials in frontend code.

## Sync behavior

- Records continue to save locally when offline or signed out. After sign-in, local records are merged with cloud records; newer edits win based on their update time.
- Sync runs after local saves, on sign-in, when the app returns online, and from **Sync now**. A failed request leaves local records intact and reports the error in the account dialog.
- Signing out does not delete local records. After phone sign-in, the browser associates this device's records with that Supabase project/account and will not upload them to a different account automatically, even if the first sync failed. Switching accounts requires an explicit confirmation to replace device records with the signed-in account's cloud records.
- Example/demo records are never uploaded.

Supabase phone-auth SMS delivery, provider charges/limits, and project configuration are managed in your Supabase account. This frontend does not contain a server-side secret or background push service.

## Install and offline use

- On a supported browser, use the **Install** button when it appears, or choose the browser's install option from its menu. On iPhone/iPad, use **Share → Add to Home Screen**.
- The app caches its static interface for offline use. Cloud sync still requires an internet connection; wage records remain saved on the device while offline and sync when connected.
