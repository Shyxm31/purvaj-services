# Free Production Deployment — Cloudflare Pages + Supabase + Resend (\$0/month)

Host the public website, Web CRM PWA, PostgreSQL database, and Forgot Password emails for **\$0/month** with commercial use allowed and automatic HTTPS.

---

## 1. Create the Supabase Database

1. Sign up at [supabase.com](https://supabase.com) and create a new project (choose the region closest to your users, e.g., `ap-south-1`).
2. Open **SQL Editor → New Query**.
3. Copy the full contents of [`crm/supabase/schema.sql`](../crm/supabase/schema.sql), paste, and click **Run**.
   *(Creates tables, `compute_labour_wage_payable()` trigger, RLS policies, explicit `GRANT` permissions, `bootstrap_owner_workspace()`, and write-only `submit_public_lead()`.)*
4. Go to **Project Settings → API** and copy:
   - **Project URL** (`https://<project-ref>.supabase.co`)
   - **Publishable / anon key** *(never copy or expose the `service_role` / secret key!)*
5. Go to **Authentication → Users → Add User → Create new user** (enable **Auto Confirm User**).
6. Go to **Authentication → Sign In / Providers → Email** and disable **"Allow new users to sign up"** for single-owner private access.

---

## 2. Configure Resend SMTP for Forgot Password Emails

1. Create a free account at [resend.com](https://resend.com) (3,000 emails/month free), verify your domain, and create an API key.
2. In **Supabase → Authentication → SMTP Settings**, enable **Custom SMTP**:
   - **Host:** `smtp.resend.com`
   - **Port:** `465`
   - **Username:** `resend`
   - **Password:** `<your Resend API key>`
   - **Sender Email:** `no-reply@your-verified-domain.com`
   - **Sender Name:** `Purvaj CRM`
3. Under **Authentication → Email Templates → Reset Password**, replace the reset link template with a 6-digit code message using `{{ .Token }}` so it matches the in-app OTP reset flow.

---

## 3. Configure Frontend Keys

Copy `crm/app/supabase-config.example.js` to `crm/app/supabase-config.js` and fill in your values:

```js
window.PURVAJ_CONFIG = window.PURVAJ_CONFIG || {
  supabaseUrl: 'https://YOUR-PROJECT.supabase.co',
  supabaseAnonKey: 'YOUR-PUBLISHABLE-ANON-KEY',
  siteKey: 'purvaj-services-live',
  crmIngestUrl: ''
};
```

> `crm/app/supabase-config.js` is listed in `.gitignore` so live project URLs and keys stay out of public repositories.

---

## 4. Deploy on Cloudflare Pages

1. Go to [dash.cloudflare.com](https://dash.cloudflare.com) → **Workers & Pages → Create → Pages → Connect to Git**.
2. Select your repository and configure:
   - **Framework preset:** `None`
   - **Build command:** `bash build-cloudflare.sh`
   - **Build output directory:** `dist`
   - **Environment variable:** `SKIP_DEPENDENCY_INSTALL=true`
3. Deploy!

`build-cloudflare.sh` copies only the public website, optimized images, `embed.js`, `_headers`, and `crm/app/` into `dist/`.

- **Public Website:** `https://<project>.pages.dev/`
- **Web CRM PWA:** `https://<project>.pages.dev/crm/`

Sign into `/crm/` once to initialize the owner workspace (`bootstrap_owner_workspace()`) before testing the website consultation form.

---

## 5. Connect Native Android & iOS Apps

Open the app's **Server settings** on the login screen:
1. Enter your **Supabase Project URL** (`https://YOUR-PROJECT.supabase.co`).
2. Paste your **Publishable / anon key**.
3. Tap **Check**, then sign in with your Supabase Auth email and password.

---

## Free-Tier Notes
- **Inactivity pause:** Supabase free projects pause after 7 days with zero database activity (restore anytime from the dashboard).
- **Backups:** Use the built-in **CSV Export** actions in Leads & Labour regularly for offline accounting backups.
