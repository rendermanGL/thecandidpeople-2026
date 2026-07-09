# The Candid People — Website

Photography portfolio site with booking calendar, blog, and admin panel.

## Run it

Requires Node.js 22+.

```bash
cd website
npm install
npm start          # → http://localhost:3000
```

## Admin

- URL: `http://localhost:3000/admin`
- Default login: **admin / candid2026** — change it immediately in Admin → Settings.
- The database (`data/site.db`) is created automatically on first run.

## What's inside

| Area | Details |
|---|---|
| Portfolio | `/portfolio` — 6 categories, masonry galleries, lightbox, lazy loading |
| Contact + booking | `/contact` — clients pick an available date; it's attached to their message as a pending booking |
| Blog | `/blog` — published posts only; drafts stay hidden |
| Admin | Messages (confirm/release booking requests), Calendar (block dates manually), Blog (Quill editor: draft / publish / unpublish / delete), Settings (change password) |

## Photos

- `../organized/<category>/` — your originals, renamed (`newborn-01.jpg`, …)
- `public/images/<category>/full/` — web size (max 1600px, ~q80)
- `public/images/<category>/thumb/` — grid thumbnails (max 640px)

To add photos later: drop web-sized copies into `public/images/<category>/full` and `thumb` (same filename in both). Galleries pick them up automatically on restart.

## Going live — checklist

**Environment variables**

| Var | Value |
|---|---|
| `SITE_URL` | Your real domain, e.g. `https://thecandidpeople.com` — required for correct social previews, sitemap, and secure cookies |
| `ADMIN_PASSWORD` | Strong password, used only when seeding a fresh database |
| `PORT` | Whatever your host expects (defaults to 3000) |

**Hosting — the one big trap:** this site keeps its state on disk (`data/site.db` + `public/images/uploads/`).
Hosts with *ephemeral* filesystems (Render free tier, Heroku, Vercel, Fly without volumes) silently wipe
those on every restart — you would lose all bookings, messages, and blog posts. Use one of:
a small VPS (Hetzner/DigitalOcean, ~$5/mo), Railway with a volume, Render with a paid persistent disk,
or Fly.io with a volume. Mount the disk at the app folder or symlink `data/` and `public/images/uploads/` onto it.

**Steps**

1. Change the admin password immediately (Admin → Settings), even if you set `ADMIN_PASSWORD`.
2. Serve over HTTPS (Caddy or nginx + Let's Encrypt on a VPS; automatic on Railway/Render). Set `SITE_URL` to the https domain — this also switches session cookies to Secure.
3. Keep the process alive: `pm2 start server.js --name candid && pm2 save && pm2 startup` (VPS), or the platform's own supervisor.
4. Backups: `npm run backup` writes timestamped copies of the database + uploads to `../backups` (keeps 14). Schedule it daily: `crontab -e` → `0 3 * * * cd /path/to/website && npm run backup`. Periodically copy the backups folder somewhere off the server.
5. Update `lib/site.js`: real Instagram URL and email.
6. After launch: submit `https://yourdomain/sitemap.xml` in Google Search Console, create a Google Business Profile, and test a link share in WhatsApp to confirm the preview image.

**Built-in protections:** login and contact form are rate-limited per IP, the contact form has a hidden
spam trap, admin APIs require a session, pending holds expire after 7 days, error responses never leak
internals, and security headers are set.
