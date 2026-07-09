# The Candid People — Security Audit

**Date:** 9 July 2026 · **Scope:** full codebase, launch-eve review · **Status: cleared for launch**, with conditions listed in §9 and the launch checklist in `LAUNCH-CHECKLIST.md`.

## 1. Architecture & attack surface

Node.js 22 + Express 4.22.2 serving server-rendered pages, a public JSON API (availability, contact), and an authenticated admin API. State lives in one SQLite file (`data/site.db`) plus image files on disk. The only third-party runtime dependency is Express (`npm audit`: **0 vulnerabilities**). Browser-side CDN dependencies: Quill 2.0.3 (admin editor only) and Google Fonts.

Public endpoints: `GET` pages, `GET /api/availability`, `POST /api/contact`, `POST /admin/login`.
Everything under `/api/admin/*` and `/admin/*` (except login) requires a valid session — enforced at router level (`api.use(requireAdmin)`), verified per-route.

## 2. Authentication & sessions — PASS

- Passwords hashed with **scrypt** (per-user random 16-byte salt), compared with `timingSafeEqual` — no plaintext, no timing side-channel.
- Session tokens: 32 random bytes, stored server-side with 12-hour expiry; expired rows purged on every check. Logout deletes the token.
- Cookie: `HttpOnly`, `SameSite=Lax`, `Secure` automatically when `SITE_URL` is https. Not readable by page scripts.
- Login rate-limited to 8 attempts / 15 min / IP. Generic error message (no username enumeration).
- Password change requires the current password.
- **Verified:** unauthenticated API calls return 401; unauthenticated page loads redirect to login; brute-force gets 429.

Residual: single admin account, no 2FA, no account lockout beyond the IP limiter (§9-R1, R2).

## 3. Injection — PASS

- **SQL:** every query uses prepared statements with bound parameters. The two template-string queries in `server.js` interpolate only a static column list; values are bound. No user input reaches SQL text. Verified by grep across the codebase.
- **XSS:** all user-supplied content (names, emails, messages, titles, slugs, notes) passes through an HTML-escaping function both server-side (`lib/render.js esc()`) and in the admin UI (`admin.js esc()`). Tested with `<script>` and `onerror` payloads via the contact form: stored raw, rendered escaped.
  *By-design exception:* published blog HTML renders unescaped — it is authored exclusively by the authenticated admin via Quill. A compromised admin account could inject script; protect the account (§9-R1).
- **Path traversal:** static files served by `express.static` (traversal-safe); upload filenames are stripped to `[a-z0-9-]` and the server generates the stored name; slugs are similarly sanitized.

## 4. Uploads — PASS with note

`POST /api/admin/upload-image` is admin-only, runs **before** parsing a body (auth first), accepts only `data:image/(png|jpe?g|webp|gif)` payloads, caps at 30 MB, and writes server-generated filenames into `public/images/uploads/`. Files are served as images with `X-Content-Type-Options: nosniff`; nothing on the server executes from that directory.
Residual: magic-byte verification is not performed — a renamed non-image would be stored but served inert as an image type (low risk, §9-R5). Disk exhaustion by a hostile *admin* is possible but requires the admin credential.

## 5. Abuse & spam — PASS

- Contact form: 6 submissions / hour / IP + hidden honeypot field (bots filling it get a fake success and nothing is stored — verified).
- Slot squatting: a pending hold blocks the slot immediately but **auto-expires after 7 days**; the admin can release any hold instantly. A distributed attacker rotating IPs could still hold slots temporarily (low likelihood for this site's profile, §9-R4) — recovery is one click per hold.
- Length caps on every stored field (name 120, message 4000, etc.).
- Global JSON body limit 2 MB.

## 6. Information exposure — PASS

- Public availability API returns only busy time intervals — no names, notes, or whether a block is admin vs. customer.
- Error handler returns generic messages; **no stack traces** (verified with malformed JSON and oversized bodies). `X-Powered-By` removed.
- `/admin` pages carry `noindex,nofollow`; `robots.txt` disallows `/admin` and `/api`.
- Hidden portfolio photos are removed from pages but remain fetchable by direct URL if someone already knows the exact filename — hiding is curation, not access control (acceptable; delete files for true removal).

## 7. Transport & headers — CONDITIONAL PASS

Set by the app: `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: strict-origin-when-cross-origin`, `trust proxy` enabled so rate limiting sees real client IPs behind a reverse proxy.
**Conditions:** the site must be served over HTTPS (platform TLS, or Caddy/nginx + Let's Encrypt) and `SITE_URL` must be set to the https domain — this flips cookies to `Secure`. Add HSTS at the proxy. No CSP is set (inline scripts + CDN deps would need careful allow-listing) — recommended post-launch hardening, not a blocker (§9-R6).

## 8. Data protection & integrity — PASS with duties

- PII held: client names, emails, phones, messages, booking dates. Keep the server patched, don't share the DB file, and honor deletion requests (admin Delete button removes message + holds).
- WAL-mode SQLite; `npm run backup` produces safe point-in-time copies of DB + uploads (keeps 14). **Duty:** schedule it daily and copy backups off the server; backups are unencrypted — store them somewhere private.
- Crash behavior: uncaught errors log and exit; run under a supervisor (pm2/systemd) so the site self-restarts.

## 9. Residual risks & recommendations

*Updated 9 July 2026 (launch-eve hardening pass): R3, R5 and R6 are RESOLVED; R1 substantially mitigated. All fixes verified live.*

| # | Risk | Status | Detail |
|---|------|--------|--------|
| R1 | Single admin credential is the crown jewel | **Mitigated** | 12-char minimum enforced; per-username lockout (20 fails/15 min, works across rotating IPs); all other sessions invalidated on password change; "previous sign-in" shown in Settings so a hijack is noticeable. 2FA remains a future option. |
| R2 | No CSRF tokens (relies on SameSite=Lax) | Low, accepted | Add tokens if admin ever needs cross-site embedding |
| R3 | Default seeded password | **Resolved** | Any account on the default password is detected at startup and **forced through a mandatory password change at next login** — dashboard and all admin APIs are unreachable until a new 12+ char password (≠ the default) is set. Cannot be skipped. |
| R4 | Distributed slot-squatting | Low, accepted | 7-day expiry + one-click release; CAPTCHA only if it actually happens |
| R5 | Upload magic-byte check | **Resolved** | File headers verified against the claimed type (JPEG/PNG/GIF/WEBP); mismatches rejected |
| R6 | No CSP header | **Resolved** | Strict CSP shipped: scripts only from self + cdn.jsdelivr.net, no inline script execution (the one inline handler was refactored out), fonts/styles pinned to Google Fonts/jsdelivr, `object-src 'none'`, `frame-ancestors 'self'`. HSTS added automatically when serving over HTTPS. |
| R7 | Availability timestamps use server UTC | Cosmetic | Set server timezone to your local zone or accept ±1 day edge at midnight |

## 10. Verdict

No critical or high vulnerabilities in the code as shipped. The two things that would actually get you hurt are operational, not code: **launching with the default admin password (R3)** and **hosting on an ephemeral disk that wipes the database**. Both are on the launch checklist. Complete the checklist and this site is in materially better security shape than a typical small-studio WordPress install.
