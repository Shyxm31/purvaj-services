# Self-Hosting Guide (Docker & Zero-Dependency Node.js)

If you prefer running everything on a single VPS or PaaS instead of Cloudflare + Supabase, the entire website, Web CRM, REST API, and SQLite database run from `crm/Dockerfile`.

---

## Option 1 — Local Development (Node.js 22.5+)

```bash
cp crm/app/supabase-config.example.js crm/app/supabase-config.js
node crm/server.mjs
```

- Website: `http://localhost:3001/`
- Web CRM: `http://localhost:3001/crm/`
- SQLite DB: `crm/data/crm.sqlite` (created automatically)

In non-production mode, Forgot Password prints the 6-digit reset code to stdout (never returned in the API response).

---

## Option 2 — Docker Deployment (Render, Railway, Fly.io, VPS)

1. Build using `crm/Dockerfile` with the **repo root (`.`)** as build context.
2. Mount a **persistent volume** at `/data` (required so leads and labour logs survive redeploys).
3. Configure environment variables from [`crm/.env.example`](../crm/.env.example):

```env
NODE_ENV=production
TRUST_PROXY=true
DATABASE_PATH=/data/crm.sqlite
DEFAULT_SITE_KEY=purvaj-services-live
ALLOW_SIGNUP=false
APP_ORIGIN=https://your-crm-domain.com

# Optional: pre-create the owner login on first boot
# ADMIN_NAME=Owner Name
# ADMIN_EMAIL=owner@example.com
# ADMIN_PASSWORD=replace-with-strong-unique-password

# Forgot Password email delivery (Resend HTTPS API)
# RESEND_API_KEY=re_xxxxxxxxxxxx
# EMAIL_FROM=Purvaj CRM <no-reply@your-verified-domain.com>
```

Alternative email relay: set `RESET_WEBHOOK_URL` to a Zapier, Make, or n8n webhook URL.

---

## Pre-Handoff Checklist

- [ ] Verify HTTPS and `TRUST_PROXY=true` are enabled.
- [ ] Confirm `ALLOW_SIGNUP=false` and a persistent `/data` volume is mounted.
- [ ] Test a website lead submission end-to-end, then delete the test record.
- [ ] Test Forgot Password delivery to confirm reset codes arrive by email.
- [ ] Restrict `allowed_origins` to your live `https://` domain.
- [ ] Remind the client to periodically export CSV backups for Leads & Labour.
