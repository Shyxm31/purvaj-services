# Architecture & Data Model

This project supports two interchangeable backends while keeping the exact same public website, Web CRM PWA, and native mobile client UX:

1. **Serverless (\$0/mo):** Cloudflare Pages (static frontend) + Supabase (PostgreSQL, Auth, PostgREST, Row Level Security) + Resend SMTP.
2. **Self-Hosted:** Single Docker container running `crm/server.mjs` (zero-dependency Node.js 22+ with built-in `node:sqlite`).

---

## Entity-Relationship Diagram (`crm/supabase/schema.sql`)

```mermaid
erDiagram
    AUTH_USERS ||--o| WORKSPACES : owns
    WORKSPACES ||--o{ SITES : manages
    WORKSPACES ||--o{ LEADS : collects
    SITES ||--o{ LEADS : originates
    WORKSPACES ||--o{ LEAD_NOTES : scopes
    LEADS ||--o{ LEAD_NOTES : has
    WORKSPACES ||--o{ WORKERS : rosters
    WORKSPACES ||--o{ LABOUR_LOGS : tracks
    WORKERS ||--o{ LABOUR_LOGS : "optional link"

    WORKSPACES {
        uuid id PK
        text name
        uuid owner_id UK
        timestamptz created_at
    }
    SITES {
        uuid id PK
        uuid workspace_id FK
        text name
        text domain
        text site_key UK
        text accent_color
        text[] allowed_origins
        boolean is_active
    }
    LEADS {
        uuid id PK
        uuid workspace_id FK
        uuid site_id FK
        text reference_id
        text full_name
        text phone
        text city_area
        text service_needed
        date preferred_date
        text estimated_range
        numeric quoted_amount
        text status
        text priority
        date follow_up_date
    }
    LEAD_NOTES {
        uuid id PK
        uuid workspace_id FK
        uuid lead_id FK
        text author_name
        text body
        timestamptz created_at
    }
    WORKERS {
        uuid id PK
        uuid workspace_id FK
        text full_name
        text phone
        text role
        text default_shift
        numeric default_daily_wage
        text photo_data
        boolean is_active
    }
    LABOUR_LOGS {
        uuid id PK
        uuid workspace_id FK
        uuid worker_id FK
        text worker_name
        text role
        text work_site
        date work_date
        text shift
        text attendance
        numeric daily_wage
        numeric overtime_pay
        numeric advance_paid
        numeric wage_payable
        text payment_status
        text notes
    }
```

---

## Lead Capture Flow (Write-Only Public Access)

Anonymous website visitors can **never** read `leads`, `workers`, `labour_logs`, or `sites` directly. Instead:

```mermaid
sequenceDiagram
    participant U as Website Visitor
    participant W as index.html (Cloudflare Pages)
    participant S as Supabase Postgres (RPC)
    participant A as Owner CRM (Web / Android / iOS)

    U->>W: Submit consultation form
    W->>W: Honeypot check & phone normalization
    W->>S: rpc("submit_public_lead", { site_key, payload })
    S-->>S: Validate active site_key + insert lead
    S-->>W: Return reference_id (PVJ-XXXXXX)
    W-->>U: Confirmation message
    A->>S: Authenticated SELECT (RLS enforces owner_id = auth.uid())
    S-->>A: Workspace leads & notes
```

---

## Server-Side Wage Calculation

A Postgres trigger (`trg_compute_labour_wage`) calculates `wage_payable` automatically on every `INSERT` or `UPDATE` to `public.labour_logs`:

- `present` → `1.0 × daily_wage + overtime_pay`
- `half_day` → `0.5 × daily_wage + overtime_pay`
- `absent` → `0.0 + overtime_pay`

Balance due is derived client-side as `max(0, wage_payable - advance_paid)`.

---

## Security Controls

| Layer | Control |
|---|---|
| **Supabase RLS & Grants** | All 6 tables enforce Row Level Security scoped to `owner_id = auth.uid()`. `anon` role has zero table grants and can only invoke `submit_public_lead`. |
| **Static Hosting** | `build-cloudflare.sh` publishes only public website files + `/crm/` UI. `_headers` sets CSP, HSTS, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, and `Permissions-Policy`. |
| **Node.js API** | Strict static allowlist, per-user salted `scrypt` hashing with dummy-hash timing defense, weak password blocklist, SHA-256 hashed session & reset tokens, CSRF `Origin` checks, `TRUST_PROXY`-gated IP rate limiting, honeypot spam filtering, and CSV formula-injection neutralization. |
| **Forgot Password** | 6-digit CSPRNG OTP (`password_resets`), 15-min expiry, 5-attempt lockout, single-use invalidation, anti-enumeration responses, and full session revocation on reset/change. |
| **Mobile Apps** | Android release APKs enforce HTTPS-only (`usesCleartextTraffic="false"`); iOS stores session tokens in Apple Keychain. |
