# The Candid People — Launch Checklist (go-live)

Work top to bottom. Items marked **BLOCKER** must be done before DNS points at the new site.

## Content

- [ ] **Photographer's photo on "Who we are?"** — save her portrait as `public/images/preethi.jpg` (portrait orientation, ~1200px tall is plenty), then change the placeholder path in `lib/pages.js` (`about()` → `story-portrait` block) from `/images/placeholder-portrait.svg` to `/images/preethi.jpg`. Ask me and I'll wire it the moment you drop the file in the folder.
- [ ] Real Instagram URL in `lib/site.js` (currently a placeholder handle) — **BLOCKER** (a dead social link on day one looks worse than none)
- [ ] Read the "Who we are?" copy one final time out loud
- [ ] One welcome blog post published (helps SEO + proves the journal isn't abandoned)

## Data & files to the new server

- [ ] **All pictures across** — the portfolio images live on disk, not in the database: copy the whole `website/` folder including `public/images/` (~48 MB). The database only stores *visibility flags* for photos, so images + DB must travel together:
  - `public/images/` (all category folders + `uploads/`)
  - `data/site.db` (bookings, messages, posts, admin login, hidden-photo flags)
- [ ] Do NOT copy `node_modules/` — run `npm install` on the server instead
- [ ] After copying, open the site and spot-check: every category shows photos, hidden photos stay hidden, existing bookings appear in the admin calendar

## Deploy — **BLOCKER**

- [ ] Server has a **persistent disk** (VPS, or Railway/Render/Fly volume) — ephemeral hosting silently wipes bookings/messages on restart
- [ ] Node 22+ on the server (`node --version`)
- [ ] `npm install && npm start` works; then run under a supervisor: `pm2 start server.js --name candid && pm2 save && pm2 startup`
- [ ] Env vars set: `SITE_URL=https://yourdomain.com`, `PORT` as required
- [ ] HTTPS active (platform TLS or Caddy/nginx + Let's Encrypt); add HSTS at the proxy
- [ ] **Change the admin password** — now enforced automatically: your first login after deploy will require setting a new 12+ character password before the dashboard opens. Have one ready (password manager recommended).
- [ ] Daily backup cron: `0 3 * * * cd /path/to/website && npm run backup` — and copy backups off the server weekly

## Domain cutover

- [ ] A few days before: lower the domain's DNS TTL to 300s at the current registrar (makes the switch near-instant and easy to roll back)
- [ ] Point the A/AAAA (or CNAME) record at the new server; keep the old site running until traffic drains
- [ ] Verify `https://yourdomain.com` serves the new site from a phone on mobile data (not your wifi — DNS caches lie)
- [ ] Confirm the old host/website is cancelled only after a week of clean traffic

## Post-cutover (same day)

- [ ] Submit `https://yourdomain.com/sitemap.xml` in Google Search Console
- [ ] Create/update Google Business Profile with the new domain
- [ ] Share the link in WhatsApp to yourself — confirm the preview image and title look right
- [ ] Send one real test booking end-to-end: pick a slot → check it appears in admin → confirm it → verify the slot is blocked for visitors
- [ ] Decide the message-checking routine (dashboard daily) — or tell me to wire email alerts to pt1312@gmail.com (needs a Gmail app password)

## Standing duties

- Weekly: glance at backups folder, copy off-server
- Keep written photo-use consent from every family shown in the portfolio; pull photos via Admin → Portfolio on request
- Reply to booking requests within the promised 48 hours
