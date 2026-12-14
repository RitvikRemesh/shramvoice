# ShramVoice

ShramVoice is a voice-first, private wage record for everyday work. It runs as a static
progressive web app and keeps workday records in browser local storage.

## Run locally

Serve the project with any static web server:

```powershell
python -m http.server 8080
```

Then open `http://localhost:8080`.

## Features

- Voice or text entry for workdays and overtime
- Monthly wage, payment, and pending-wage summaries
- CSV export and shareable monthly summaries
- Optional browser reminders
- Optional Supabase account sync
- Offline PWA shell and install support
