# Deploy ShramVoice to Vercel

ShramVoice is a static HTML, CSS, and JavaScript app. It has no build step or server-side secrets; `vercel.json` publishes the project root and sets the manifest and service-worker response headers needed by the PWA.

## Deploy with the Vercel CLI

1. Install Node.js and sign in to a Vercel account.
2. Open PowerShell in this project folder and run:

   ```powershell
   npx vercel
   ```

3. Follow the prompts to link this folder to a Vercel project and create a preview deployment.
4. Publish the production deployment:

   ```powershell
   npx vercel --prod
   ```

The CLI stores project-link metadata in `.vercel/`, which is excluded from Git. No `npm install` or build command is required.

## Verify the deployment

- Open the HTTPS deployment URL and confirm the app loads.
- Check that `/manifest.webmanifest`, `/service-worker.js`, and both files under `/icons/` return successfully.
- In a supported browser, confirm the service worker is active, then reload once while offline.
- Installation and offline caching do not work when opening the files with `file://`.

To enable cloud sync, configure Supabase in **Account & sync** in the deployed app and apply the database setup in [`SUPABASE_SETUP.md`](./SUPABASE_SETUP.md). Use only the public anon/publishable key; never put a `service_role` or other secret in this static site.
