import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const CRM_APP_DIR = path.join(__dirname, 'app');

const PORT = Number(process.env.PORT || 3001);
const HOST = process.env.HOST || '0.0.0.0';
const IS_PROD = process.env.NODE_ENV === 'production';
const TRUST_PROXY = process.env.TRUST_PROXY === 'true';
const DB_PATH = process.env.DATABASE_PATH || path.join(__dirname, 'data', 'crm.sqlite');
const ALLOW_SIGNUP = process.env.ALLOW_SIGNUP === 'true';
const DEFAULT_SITE_KEY = (process.env.DEFAULT_SITE_KEY || 'purvaj-services-live').trim();
const APP_ORIGIN = (process.env.APP_ORIGIN || '').trim().replace(/\/+$/, '').toLowerCase();
const RESEND_API_KEY = (process.env.RESEND_API_KEY || '').trim();
const EMAIL_FROM = (process.env.EMAIL_FROM || 'Purvaj CRM <no-reply@purvajservices.com>').trim();
const RESET_WEBHOOK_URL = (process.env.RESET_WEBHOOK_URL || '').trim();
const SESSION_COOKIE = 'purvaj_crm_sid';
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 30; // 30 days for phone convenience
const RESET_TTL_MS = 1000 * 60 * 15; // 15-minute password reset code expiry
const MAX_BODY_BYTES = 64 * 1024;
const WEAK_PASSWORDS = new Set(['12345678', '123456789', '1234567890', 'password', 'password123', 'qwerty123', 'admin123', 'purvaj123']);
const DUMMY_PASSWORD_HASH = hashPassword(crypto.randomBytes(18).toString('hex'));
const VALID_STATUSES = ['new', 'contacted', 'site_visit', 'quoted', 'won', 'lost'];
const VALID_PRIORITIES = ['low', 'normal', 'high'];
const VALID_SHIFTS = ['day', 'night', 'both'];
const VALID_ATTENDANCE = ['present', 'half_day', 'absent'];
const VALID_PAY_STATUSES = ['unpaid', 'partial', 'paid'];

// Ensure data directory exists
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

// ---------- Initialize SQLite Database ----------
const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
  CREATE TABLE IF NOT EXISTS workspaces (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    slug TEXT UNIQUE NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    full_name TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'owner',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    user_agent TEXT,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sites (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    domain TEXT,
    site_key TEXT UNIQUE NOT NULL,
    accent_color TEXT NOT NULL DEFAULT '#9E6327',
    allowed_origins TEXT NOT NULL DEFAULT '["*"]',
    webhook_url TEXT,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS leads (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
    reference_id TEXT NOT NULL,
    full_name TEXT NOT NULL,
    phone TEXT NOT NULL,
    email TEXT,
    city_area TEXT,
    service_needed TEXT,
    preferred_date TEXT,
    estimated_range TEXT,
    quoted_amount REAL,
    message TEXT,
    source_page TEXT,
    custom_fields TEXT NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'new',
    priority TEXT NOT NULL DEFAULT 'normal',
    follow_up_date TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_leads_workspace_created ON leads(workspace_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_leads_site_status ON leads(site_id, status);
  CREATE INDEX IF NOT EXISTS idx_sites_workspace ON sites(workspace_id);
  CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

  CREATE TABLE IF NOT EXISTS lead_notes (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    lead_id TEXT NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
    author_name TEXT NOT NULL,
    body TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_notes_lead ON lead_notes(lead_id, created_at DESC);

  CREATE TABLE IF NOT EXISTS workers (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    full_name TEXT NOT NULL,
    phone TEXT,
    role TEXT NOT NULL DEFAULT 'Painter',
    default_shift TEXT NOT NULL DEFAULT 'day',
    default_daily_wage REAL NOT NULL DEFAULT 0,
    photo_data TEXT,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_workers_workspace ON workers(workspace_id, full_name);

  CREATE TABLE IF NOT EXISTS labour_logs (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    worker_id TEXT REFERENCES workers(id) ON DELETE SET NULL,
    worker_name TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'Painter',
    work_site TEXT NOT NULL,
    work_date TEXT NOT NULL,
    shift TEXT NOT NULL DEFAULT 'day',
    attendance TEXT NOT NULL DEFAULT 'present',
    daily_wage REAL NOT NULL DEFAULT 0,
    overtime_pay REAL NOT NULL DEFAULT 0,
    advance_paid REAL NOT NULL DEFAULT 0,
    wage_payable REAL NOT NULL DEFAULT 0,
    payment_status TEXT NOT NULL DEFAULT 'unpaid',
    notes TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_labour_workspace_date ON labour_logs(workspace_id, work_date DESC, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_labour_site ON labour_logs(workspace_id, work_site);

  CREATE TABLE IF NOT EXISTS password_resets (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    code_hash TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    used_at TEXT,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_pw_reset_user ON password_resets(user_id, created_at DESC);
`);

// ---------- Security & Utility Helpers ----------
function nowISO() {
  return new Date().toISOString();
}

function newId(prefix = '') {
  return prefix + crypto.randomUUID();
}

function slugify(value) {
  return String(value || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'site';
}

function generateSiteKey(name) {
  const base = slugify(name).slice(0, 20);
  return `${base}-${crypto.randomBytes(6).toString('hex')}`;
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  if (!stored || typeof stored !== 'string') return false;
  const parts = stored.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hashHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hashHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function hashResetCode(resetId, code) {
  return crypto.createHash('sha256').update(`${resetId}:${String(code).trim()}`).digest('hex');
}

function timingSafeHexEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
}

function validatePasswordStrength(password) {
  if (typeof password !== 'string' || password.length < 8) {
    return 'Password must be at least 8 characters long.';
  }
  if (password.length > 128) {
    return 'Password is too long.';
  }
  if (WEAK_PASSWORDS.has(password.toLowerCase())) {
    return 'Please choose a stronger password.';
  }
  return '';
}

function cleanStr(val, maxLen = 200) {
  if (val === null || val === undefined) return '';
  return String(val).replace(/\0/g, '').trim().slice(0, maxLen);
}

function parseOrigins(raw) {
  try {
    const arr = JSON.parse(raw || '["*"]');
    if (Array.isArray(arr) && arr.length) return arr.map((s) => String(s).trim()).filter(Boolean);
  } catch {}
  return ['*'];
}

function normalizeOriginsInput(input) {
  if (Array.isArray(input)) {
    const cleaned = input.map((s) => String(s).trim()).filter(Boolean).slice(0, 20);
    return cleaned.length ? cleaned : ['*'];
  }
  if (typeof input === 'string') {
    const cleaned = input
      .split(/[\n,]/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 20);
    return cleaned.length ? cleaned : ['*'];
  }
  return ['*'];
}

function isOriginAllowed(origin, allowedList) {
  if (!origin) return true; // Non-browser / same-origin server calls
  if (allowedList.includes('*')) return true;
  const norm = origin.replace(/\/+$/, '').toLowerCase();
  return allowedList.some((entry) => {
    const e = entry.replace(/\/+$/, '').toLowerCase();
    return e === norm;
  });
}

function isSafeWebhookUrl(urlStr) {
  if (!urlStr) return false;
  try {
    const u = new URL(urlStr);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    const h = u.hostname.toLowerCase();
    // Block obvious loopback / cloud metadata SSRF targets
    if (
      h === 'localhost' ||
      h === '127.0.0.1' ||
      h === '0.0.0.0' ||
      h === '::1' ||
      h === '169.254.169.254' ||
      h.startsWith('10.') ||
      h.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(h)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function csvCell(val) {
  let s = String(val ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return `"${s.replace(/"/g, '""')}"`;
}

function nonNegNum(val, fallback = 0) {
  if (val === null || val === undefined || val === '') return fallback;
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : fallback;
}

function computeWagePayable(attendance, dailyWage, overtimePay) {
  const mult = attendance === 'present' ? 1 : attendance === 'half_day' ? 0.5 : 0;
  return Math.round(((dailyWage * mult) + overtimePay) * 100) / 100;
}

function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

function formatWorker(row) {
  return {
    id: row.id,
    full_name: row.full_name,
    phone: row.phone || '',
    role: row.role || 'Painter',
    default_shift: VALID_SHIFTS.includes(row.default_shift) ? row.default_shift : 'day',
    default_daily_wage: Number(row.default_daily_wage || 0),
    photo_data: row.photo_data || '',
    is_active: Boolean(row.is_active),
    created_at: row.created_at
  };
}

function formatLabourLog(row) {
  const payable = Number(row.wage_payable || 0);
  const advance = Number(row.advance_paid || 0);
  return {
    id: row.id,
    worker_id: row.worker_id || '',
    worker_name: row.worker_name,
    role: row.role || 'Painter',
    work_site: row.work_site,
    work_date: row.work_date,
    shift: row.shift || 'day',
    attendance: row.attendance || 'present',
    daily_wage: Number(row.daily_wage || 0),
    overtime_pay: Number(row.overtime_pay || 0),
    advance_paid: advance,
    wage_payable: payable,
    balance_due: row.payment_status === 'paid' ? 0 : Math.max(0, Math.round((payable - advance) * 100) / 100),
    payment_status: row.payment_status || 'unpaid',
    notes: row.notes || '',
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

// ---------- Rate Limiter (In-Memory Sliding Window) ----------
const rateBuckets = new Map();
function checkRateLimit(bucketKey, maxHits, windowMs) {
  const now = Date.now();
  let hits = rateBuckets.get(bucketKey);
  if (!hits) {
    hits = [];
    rateBuckets.set(bucketKey, hits);
  }
  const cutoff = now - windowMs;
  while (hits.length && hits[0] < cutoff) hits.shift();
  if (hits.length >= maxHits) return false;
  hits.push(now);
  return true;
}

setInterval(() => {
  const now = Date.now();
  for (const [k, hits] of rateBuckets.entries()) {
    if (!hits.length || hits[hits.length - 1] < now - 15 * 60 * 1000) rateBuckets.delete(k);
  }
  // Prune expired sessions periodically
  try {
    db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(nowISO());
    db.prepare('DELETE FROM password_resets WHERE expires_at < ? OR used_at IS NOT NULL').run(nowISO());
  } catch {}
}, 5 * 60 * 1000).unref();

// ---------- Optional Env Bootstrap ----------
function bootstrapFromEnv() {
  const userCount = db.prepare('SELECT COUNT(*) AS count FROM users').get().count;
  if (userCount > 0) return;

  const email = cleanStr(process.env.ADMIN_EMAIL, 160).toLowerCase();
  const password = process.env.ADMIN_PASSWORD || '';
  const name = cleanStr(process.env.ADMIN_NAME, 80) || 'Purvaj Owner';
  const workspaceName = cleanStr(process.env.WORKSPACE_NAME, 100) || 'Purvaj Services';

  if (email && password.length >= 8) {
    const ts = nowISO();
    const wsId = newId('ws_');
    const userId = newId('usr_');
    const siteId = newId('site_');

    db.prepare('INSERT INTO workspaces (id, name, slug, created_at) VALUES (?, ?, ?, ?)')
      .run(wsId, workspaceName, `${slugify(workspaceName)}-${crypto.randomBytes(2).toString('hex')}`, ts);
    db.prepare('INSERT INTO users (id, workspace_id, full_name, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(userId, wsId, name, email, hashPassword(password), 'owner', ts);
    db.prepare('INSERT INTO sites (id, workspace_id, name, domain, site_key, accent_color, allowed_origins, is_active, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)')
      .run(siteId, wsId, 'Purvaj Painting & Polishing Services', 'purvajservices.com', DEFAULT_SITE_KEY, '#9E6327', JSON.stringify(['*']), ts);

    console.log(`[CRM] Bootstrapped owner account (${email}) and default site (${DEFAULT_SITE_KEY}).`);
  }
}
bootstrapFromEnv();

// ---------- HTTP Helpers ----------
function getClientIp(req) {
  if (TRUST_PROXY) {
    const fwd = req.headers['x-forwarded-for'];
    if (typeof fwd === 'string' && fwd.trim()) return fwd.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

function parseCookies(req) {
  const raw = req.headers.cookie || '';
  const out = {};
  raw.split(';').forEach((part) => {
    const idx = part.indexOf('=');
    if (idx === -1) return;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  });
  return out;
}

function isHttps(req) {
  return IS_PROD || (TRUST_PROXY && req.headers['x-forwarded-proto'] === 'https');
}

function isSameOriginForCsrf(req) {
  const origin = req.headers.origin;
  if (!origin) return true; // Non-browser / native mobile app requests have no Origin header
  const normOrigin = origin.replace(/\/+$/, '').toLowerCase();
  if (APP_ORIGIN && normOrigin === APP_ORIGIN) return true;
  const host = req.headers.host;
  if (!host) return false;
  try {
    return new URL(normOrigin).host.toLowerCase() === host.toLowerCase();
  } catch {
    return false;
  }
}

function securityHeaders(req, { frameDeny = false, isHtml = false } = {}) {
  const h = {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()'
  };
  if (isHttps(req)) {
    h['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  }
  if (frameDeny) {
    h['X-Frame-Options'] = 'DENY';
    if (isHtml) {
      h['Content-Security-Policy'] =
        "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'";
    }
  }
  return h;
}

function setSessionCookie(req, res, token) {
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`
  ];
  if (isHttps(req)) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(req, res) {
  const parts = [`${SESSION_COOKIE}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0'];
  if (isHttps(req)) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function sendJson(res, status, data, extraHeaders = {}, req = null) {
  const body = JSON.stringify(data);
  const base = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin'
  };
  if (req && isHttps(req)) {
    base['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  }
  res.writeHead(status, { ...base, ...extraHeaders });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('Request payload too large.'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      if (!text.trim()) return resolve({});
      try {
        const parsed = JSON.parse(text);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return resolve(parsed);
        reject(Object.assign(new Error('JSON body must be an object.'), { status: 400 }));
      } catch {
        reject(Object.assign(new Error('Invalid JSON payload.'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function getSessionFromReq(req) {
  let token = '';
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ')) {
    token = auth.slice(7).trim();
  } else {
    const cookies = parseCookies(req);
    token = cookies[SESSION_COOKIE] || '';
  }
  if (!token || token.length < 20) return null;

  const row = db.prepare(`
    SELECT s.token_hash, s.user_id, s.workspace_id, s.expires_at,
           u.full_name, u.email, u.role,
           w.name AS workspace_name, w.slug AS workspace_slug
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    JOIN workspaces w ON w.id = s.workspace_id
    WHERE s.token_hash = ?
  `).get(hashToken(token));

  if (!row) return null;
  if (row.expires_at < nowISO()) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(row.token_hash);
    return null;
  }
  return row;
}

function createSession(req, user) {
  const token = crypto.randomBytes(32).toString('hex');
  const ts = nowISO();
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
  db.prepare(`
    INSERT INTO sessions (token_hash, user_id, workspace_id, user_agent, expires_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(hashToken(token), user.id, user.workspace_id, cleanStr(req.headers['user-agent'], 200), expiresAt, ts);
  return { token, expiresAt };
}

function formatSite(site) {
  return {
    id: site.id,
    name: site.name,
    domain: site.domain || '',
    site_key: site.site_key,
    accent_color: site.accent_color,
    allowed_origins: parseOrigins(site.allowed_origins),
    webhook_url: site.webhook_url || '',
    is_active: Boolean(site.is_active),
    lead_count: site.lead_count ?? undefined,
    new_count: site.new_count ?? undefined,
    created_at: site.created_at
  };
}

function formatLead(row) {
  let custom = {};
  try {
    custom = JSON.parse(row.custom_fields || '{}');
  } catch {}
  return {
    id: row.id,
    site_id: row.site_id,
    site_name: row.site_name,
    site_key: row.site_key,
    site_accent: row.site_accent,
    reference_id: row.reference_id,
    full_name: row.full_name,
    phone: row.phone,
    email: row.email || '',
    city_area: row.city_area || '',
    service_needed: row.service_needed || '',
    preferred_date: row.preferred_date || null,
    estimated_range: row.estimated_range || '',
    quoted_amount: row.quoted_amount,
    message: row.message || '',
    source_page: row.source_page || '',
    custom_fields: custom,
    status: row.status,
    priority: row.priority,
    follow_up_date: row.follow_up_date || null,
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

// ---------- Static File Serving ----------
const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.mp4': 'video/mp4'
};

function serveStaticFile(req, res, baseDir, relPath, { frameDeny = false } = {}) {
  const safeRel = decodeURIComponent(relPath.split('?')[0]);
  const resolved = path.resolve(baseDir, '.' + path.sep + safeRel);
  if (!resolved.startsWith(baseDir + path.sep) && resolved !== baseDir) {
    res.writeHead(403, { 'Content-Type': 'text/plain' });
    res.end('Forbidden');
    return true;
  }
  let target = resolved;
  if (fs.existsSync(target) && fs.statSync(target).isDirectory()) {
    target = path.join(target, 'index.html');
  }
  if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
    return false;
  }
  const ext = path.extname(target).toLowerCase();
  const headers = {
    'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
    ...securityHeaders(req, { frameDeny, isHtml: ext === '.html' })
  };
  if (ext === '.html' || ext === '.js' || ext === '.css' || ext === '.webmanifest' || safeRel.endsWith('sw.js')) {
    headers['Cache-Control'] = 'no-cache';
  } else {
    headers['Cache-Control'] = 'public, max-age=86400';
  }
  res.writeHead(200, headers);
  fs.createReadStream(target).pipe(res);
  return true;
}

// ---------- Password Reset Email Delivery (Resend API / Webhook / Dev Log) ----------
async function deliverPasswordResetCode({ email, fullName, code }) {
  const subject = 'Purvaj CRM — Password Reset Code';
  const text = `Hello ${fullName || 'Owner'},\n\nYour password reset code for Purvaj CRM is: ${code}\n\nThis code expires in 15 minutes. If you did not request this, you can safely ignore this email.`;

  if (RESEND_API_KEY) {
    const resp = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${RESEND_API_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from: EMAIL_FROM,
        to: [email],
        subject,
        text
      }),
      signal: AbortSignal.timeout(8000)
    });
    if (!resp.ok) {
      const msg = await resp.text().catch(() => '');
      console.error('[CRM] Resend email error:', resp.status, msg.slice(0, 200));
      return false;
    }
    return true;
  }

  if (RESET_WEBHOOK_URL && isSafeWebhookUrl(RESET_WEBHOOK_URL)) {
    const resp = await fetch(RESET_WEBHOOK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ event: 'auth.password_reset', to: email, full_name: fullName, subject, text, code }),
      signal: AbortSignal.timeout(8000)
    });
    return resp.ok;
  }

  if (!IS_PROD) {
    console.log(`\n[CRM DEV] Password reset code for ${email}: ${code} (expires in 15 min)\n`);
    return true;
  }

  console.error('[CRM] Password reset requested in production, but RESEND_API_KEY / RESET_WEBHOOK_URL is not configured!');
  return false;
}

// ---------- Non-blocking Webhook Notifier ----------
function dispatchWebhook(webhookUrl, eventPayload) {
  if (!isSafeWebhookUrl(webhookUrl)) return;
  fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(eventPayload),
    signal: AbortSignal.timeout(5000)
  }).catch((err) => {
    console.warn('[CRM] Webhook delivery failed:', err.message);
  });
}

// ---------- Main HTTP Router ----------
const server = http.createServer(async (req, res) => {
  try {
    const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = reqUrl.pathname;
    const method = req.method || 'GET';

    // Handle public health check
    if (pathname === '/api/v1/health' && method === 'GET') {
      return sendJson(res, 200, { ok: true, service: 'purvaj-leads-crm', time: nowISO() });
    }

    // Serve reusable embed SDK with open CORS so any connected website can load it
    if ((pathname === '/embed.js' || pathname === '/crm/embed.js') && method === 'GET') {
      const embedPath = path.join(__dirname, 'embed.js');
      if (fs.existsSync(embedPath)) {
        res.writeHead(200, {
          'Content-Type': 'text/javascript; charset=utf-8',
          'Access-Control-Allow-Origin': '*',
          'Cache-Control': 'public, max-age=300',
          'X-Content-Type-Options': 'nosniff'
        });
        return fs.createReadStream(embedPath).pipe(res);
      }
    }

    // ---------- PUBLIC MULTI-SITE INGEST ENDPOINT ----------
    const ingestMatch = pathname.match(/^\/api\/v1\/ingest\/([a-zA-Z0-9_-]{3,80})$/);
    if (ingestMatch) {
      const siteKey = ingestMatch[1];
      const origin = req.headers.origin || '';
      const site = db.prepare('SELECT * FROM sites WHERE site_key = ?').get(siteKey);

      const allowedOrigins = site ? parseOrigins(site.allowed_origins) : [];
      const corsHeaders = {};
      if (site && origin && isOriginAllowed(origin, allowedOrigins)) {
        corsHeaders['Access-Control-Allow-Origin'] = allowedOrigins.includes('*') ? origin : origin;
        corsHeaders['Vary'] = 'Origin';
      } else if (!site && method === 'OPTIONS') {
        corsHeaders['Access-Control-Allow-Origin'] = '*';
      }
      corsHeaders['Access-Control-Allow-Methods'] = 'POST, OPTIONS';
      corsHeaders['Access-Control-Allow-Headers'] = 'Content-Type';

      if (method === 'OPTIONS') {
        res.writeHead(204, corsHeaders);
        return res.end();
      }
      if (method !== 'POST') {
        return sendJson(res, 405, { error: 'Method not allowed.' }, corsHeaders);
      }
      if (!site || !site.is_active) {
        return sendJson(res, 404, { error: 'Unknown or paused website key.' }, corsHeaders);
      }
      if (origin && !isOriginAllowed(origin, allowedOrigins)) {
        return sendJson(res, 403, { error: 'Origin not allowed for this website key.' }, corsHeaders);
      }

      const ip = getClientIp(req);
      if (!checkRateLimit(`ingest:${ip}:${site.id}`, 30, 10 * 60 * 1000)) {
        return sendJson(res, 429, { error: 'Too many requests. Please wait a few minutes and try again.' }, corsHeaders);
      }

      const body = await readJsonBody(req);

      // Silent honeypot spam drop
      if (cleanStr(body.website, 100) || cleanStr(body._hp, 100)) {
        return sendJson(res, 200, { ok: true, reference_id: 'PVJ-' + Math.floor(100000 + Math.random() * 900000) }, corsHeaders);
      }

      const fullName = cleanStr(body.full_name || body.name, 100);
      const rawPhone = cleanStr(body.phone || body.mobile || body.tel, 30);
      const phone = rawPhone.replace(/[^\d+]/g, '').slice(0, 16);
      const email = cleanStr(body.email, 160).toLowerCase();
      const cityArea = cleanStr(body.city_area || body.city || body.location, 120);
      const serviceNeeded = cleanStr(body.service_needed || body.service || body.subject, 120);
      const preferredDate = cleanStr(body.preferred_date || body.date, 30) || null;
      const estimatedRange = cleanStr(body.estimated_range || body.estimate, 80);
      const message = cleanStr(body.message || body.details || body.notes, 2000);
      const sourcePage = cleanStr(body.source_page || req.headers.referer || '', 260);

      if (fullName.length < 2) {
        return sendJson(res, 400, { error: 'Please provide a valid full name.' }, corsHeaders);
      }
      if (phone.replace(/\D/g, '').length < 7) {
        return sendJson(res, 400, { error: 'Please provide a valid phone number.' }, corsHeaders);
      }

      // Collect any extra custom fields sent by other websites
      const knownKeys = new Set([
        'reference_id', 'full_name', 'name', 'phone', 'mobile', 'tel', 'email',
        'city_area', 'city', 'location', 'service_needed', 'service', 'subject',
        'preferred_date', 'date', 'estimated_range', 'estimate', 'message',
        'details', 'notes', 'source_page', 'website', '_hp'
      ]);
      const customFields = {};
      for (const [k, v] of Object.entries(body)) {
        if (knownKeys.has(k)) continue;
        if (Object.keys(customFields).length >= 15) break;
        const ck = cleanStr(k, 40);
        if (ck && (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean')) {
          customFields[ck] = typeof v === 'string' ? cleanStr(v, 300) : v;
        }
      }

      const refPrefix = site.name.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase() || 'LD';
      const referenceId = cleanStr(body.reference_id, 32) || `${refPrefix}-${Math.floor(100000 + Math.random() * 900000)}`;
      const ts = nowISO();
      const leadId = newId('lead_');

      db.prepare(`
        INSERT INTO leads (
          id, workspace_id, site_id, reference_id, full_name, phone, email,
          city_area, service_needed, preferred_date, estimated_range,
          message, source_page, custom_fields, status, priority, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', 'normal', ?, ?)
      `).run(
        leadId, site.workspace_id, site.id, referenceId, fullName, phone, email || null,
        cityArea || null, serviceNeeded || null, preferredDate, estimatedRange || null,
        message || null, sourcePage || null, JSON.stringify(customFields), ts, ts
      );

      if (site.webhook_url) {
        dispatchWebhook(site.webhook_url, {
          event: 'lead.created',
          site: { id: site.id, name: site.name, site_key: site.site_key },
          lead: {
            id: leadId,
            reference_id: referenceId,
            full_name: fullName,
            phone,
            email,
            city_area: cityArea,
            service_needed: serviceNeeded,
            preferred_date: preferredDate,
            estimated_range: estimatedRange,
            message,
            created_at: ts
          }
        });
      }

      return sendJson(res, 201, { ok: true, id: leadId, reference_id: referenceId }, corsHeaders);
    }

    // ---------- AUTH ENDPOINTS ----------
    if (pathname === '/api/v1/auth/status' && method === 'GET') {
      const count = db.prepare('SELECT COUNT(*) AS count FROM users').get().count;
      return sendJson(res, 200, { initialized: count > 0, signup_enabled: ALLOW_SIGNUP });
    }

    if ((pathname === '/api/v1/auth/setup' || pathname === '/api/v1/auth/register') && method === 'POST') {
      const userCount = db.prepare('SELECT COUNT(*) AS count FROM users').get().count;
      if (pathname.endsWith('/setup') && userCount > 0) {
        return sendJson(res, 403, { error: 'CRM is already initialized. Please sign in.' });
      }
      if (pathname.endsWith('/register') && userCount > 0 && !ALLOW_SIGNUP) {
        return sendJson(res, 403, { error: 'Public signup is disabled on this server.' });
      }

      const ip = getClientIp(req);
      if (!checkRateLimit(`auth_setup:${ip}`, 10, 15 * 60 * 1000)) {
        return sendJson(res, 429, { error: 'Too many attempts. Try again later.' });
      }

      const body = await readJsonBody(req);
      const fullName = cleanStr(body.full_name, 80);
      const email = cleanStr(body.email, 160).toLowerCase();
      const password = String(body.password || '');
      const workspaceName = cleanStr(body.workspace_name, 100) || (userCount === 0 ? 'Purvaj Services' : `${fullName}'s Workspace`);

      if (fullName.length < 2) return sendJson(res, 400, { error: 'Please enter your full name.' });
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return sendJson(res, 400, { error: 'Please enter a valid email address.' });
      const pwErr = validatePasswordStrength(password);
      if (pwErr) return sendJson(res, 400, { error: pwErr }, {}, req);

      const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
      if (existing) return sendJson(res, 409, { error: 'An account with this email already exists.' });

      const ts = nowISO();
      const wsId = newId('ws_');
      const userId = newId('usr_');
      const siteId = newId('site_');
      const isFirst = userCount === 0;
      const siteKey = isFirst ? DEFAULT_SITE_KEY : generateSiteKey(workspaceName);
      const siteName = isFirst ? 'Purvaj Painting & Polishing Services' : cleanStr(body.site_name, 100) || workspaceName;
      const siteDomain = isFirst ? 'purvajservices.com' : cleanStr(body.site_domain, 160);

      db.prepare('INSERT INTO workspaces (id, name, slug, created_at) VALUES (?, ?, ?, ?)')
        .run(wsId, workspaceName, `${slugify(workspaceName)}-${crypto.randomBytes(2).toString('hex')}`, ts);
      db.prepare('INSERT INTO users (id, workspace_id, full_name, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(userId, wsId, fullName, email, hashPassword(password), 'owner', ts);
      db.prepare('INSERT INTO sites (id, workspace_id, name, domain, site_key, accent_color, allowed_origins, is_active, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)')
        .run(siteId, wsId, siteName, siteDomain, siteKey, '#9E6327', JSON.stringify(['*']), ts);

      const user = { id: userId, workspace_id: wsId, full_name: fullName, email, role: 'owner' };
      const session = createSession(req, user);
      setSessionCookie(req, res, session.token);

      return sendJson(res, 201, {
        ok: true,
        token: session.token,
        user: { id: user.id, full_name: user.full_name, email: user.email, role: user.role },
        workspace: { id: wsId, name: workspaceName }
      });
    }

    if (pathname === '/api/v1/auth/login' && method === 'POST') {
      const ip = getClientIp(req);
      if (!checkRateLimit(`login:${ip}`, 15, 10 * 60 * 1000)) {
        return sendJson(res, 429, { error: 'Too many login attempts. Please wait a few minutes.' });
      }
      const body = await readJsonBody(req);
      const email = cleanStr(body.email, 160).toLowerCase();
      const password = String(body.password || '');

      const user = db.prepare(`
        SELECT u.*, w.name AS workspace_name
        FROM users u
        JOIN workspaces w ON w.id = u.workspace_id
        WHERE u.email = ?
      `).get(email);

      const validPw = user
        ? verifyPassword(password, user.password_hash)
        : verifyPassword(password, DUMMY_PASSWORD_HASH);
      if (!user || !validPw) {
        return sendJson(res, 401, { error: 'Invalid email or password.' }, {}, req);
      }

      const session = createSession(req, user);
      setSessionCookie(req, res, session.token);
      return sendJson(res, 200, {
        ok: true,
        token: session.token,
        user: { id: user.id, full_name: user.full_name, email: user.email, role: user.role },
        workspace: { id: user.workspace_id, name: user.workspace_name }
      });
    }

    // ---------- FORGOT / RESET PASSWORD ----------
    if (pathname === '/api/v1/auth/forgot-password' && method === 'POST') {
      const ip = getClientIp(req);
      if (!checkRateLimit(`forgot_ip:${ip}`, 8, 15 * 60 * 1000)) {
        return sendJson(res, 429, { error: 'Too many reset requests. Please wait a few minutes.' }, {}, req);
      }

      const body = await readJsonBody(req);
      const email = cleanStr(body.email, 160).toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return sendJson(res, 400, { error: 'Please enter a valid email address.' }, {}, req);
      }
      if (!checkRateLimit(`forgot_email:${email}`, 5, 15 * 60 * 1000)) {
        return sendJson(res, 429, { error: 'Too many reset requests for this email. Try again later.' }, {}, req);
      }

      const user = db.prepare('SELECT id, full_name, email FROM users WHERE email = ?').get(email);
      if (user) {
        const ts = nowISO();
        // Invalidate previous unused codes
        db.prepare('DELETE FROM password_resets WHERE user_id = ? AND used_at IS NULL').run(user.id);
        const resetId = newId('rst_');
        const code = String(crypto.randomInt(100000, 1000000));
        const expiresAt = new Date(Date.now() + RESET_TTL_MS).toISOString();
        db.prepare(`
          INSERT INTO password_resets (id, user_id, code_hash, attempts, used_at, expires_at, created_at)
          VALUES (?, ?, ?, 0, NULL, ?, ?)
        `).run(resetId, user.id, hashResetCode(resetId, code), expiresAt, ts);

        deliverPasswordResetCode({ email: user.email, fullName: user.full_name, code }).catch((err) => {
          console.error('[CRM] Failed to send reset code:', err.message);
        });
      }

      // Always return the same generic message to prevent email enumeration!
      return sendJson(res, 200, {
        ok: true,
        message: 'If an account exists for that email, a 6-digit reset code has been sent.'
      }, {}, req);
    }

    if (pathname === '/api/v1/auth/reset-password' && method === 'POST') {
      const ip = getClientIp(req);
      if (!checkRateLimit(`reset_ip:${ip}`, 15, 15 * 60 * 1000)) {
        return sendJson(res, 429, { error: 'Too many attempts. Please wait a few minutes.' }, {}, req);
      }

      const body = await readJsonBody(req);
      const email = cleanStr(body.email, 160).toLowerCase();
      const code = cleanStr(body.code, 12).replace(/\D/g, '');
      const newPassword = String(body.new_password || '');

      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return sendJson(res, 400, { error: 'Please enter a valid email address.' }, {}, req);
      }
      if (!/^\d{6}$/.test(code)) {
        return sendJson(res, 400, { error: 'Please enter the 6-digit reset code.' }, {}, req);
      }
      const pwErr = validatePasswordStrength(newPassword);
      if (pwErr) return sendJson(res, 400, { error: pwErr }, {}, req);

      const user = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
      if (!user) {
        return sendJson(res, 400, { error: 'Invalid or expired reset code.' }, {}, req);
      }

      const resetRow = db.prepare(`
        SELECT * FROM password_resets
        WHERE user_id = ? AND used_at IS NULL AND expires_at > ?
        ORDER BY created_at DESC
        LIMIT 1
      `).get(user.id, nowISO());

      if (!resetRow || resetRow.attempts >= 5) {
        return sendJson(res, 400, { error: 'Invalid or expired reset code. Request a new one.' }, {}, req);
      }

      const candidateHash = hashResetCode(resetRow.id, code);
      if (!timingSafeHexEqual(candidateHash, resetRow.code_hash)) {
        db.prepare('UPDATE password_resets SET attempts = attempts + 1 WHERE id = ?').run(resetRow.id);
        return sendJson(res, 400, { error: 'Incorrect reset code. Please check and try again.' }, {}, req);
      }

      const ts = nowISO();
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(newPassword), user.id);
      db.prepare('UPDATE password_resets SET used_at = ? WHERE id = ?').run(ts, resetRow.id);
      // Revoke ALL active sessions across every device for safety
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
      clearSessionCookie(req, res);

      return sendJson(res, 200, {
        ok: true,
        message: 'Password updated! Please sign in with your new password.'
      }, {}, req);
    }

    if (pathname === '/api/v1/auth/logout' && method === 'POST') {
      const session = getSessionFromReq(req);
      if (session) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(session.token_hash);
      clearSessionCookie(req, res);
      return sendJson(res, 200, { ok: true });
    }

    // ---------- AUTHENTICATED CRM API ----------
    if (pathname.startsWith('/api/v1/')) {
      const session = getSessionFromReq(req);
      if (!session) {
        return sendJson(res, 401, { error: 'Authentication required.' }, {}, req);
      }
      // Basic CSRF defense for cookie-authenticated mutations
      const usingBearer = (req.headers.authorization || '').startsWith('Bearer ');
      if (!usingBearer && method !== 'GET' && method !== 'HEAD' && !isSameOriginForCsrf(req)) {
        return sendJson(res, 403, { error: 'Cross-site request blocked.' }, {}, req);
      }
      const wsId = session.workspace_id;

      if (pathname === '/api/v1/auth/change-password' && method === 'POST') {
        const body = await readJsonBody(req);
        const currentPw = String(body.current_password || '');
        const newPw = String(body.new_password || '');
        const pwErr = validatePasswordStrength(newPw);
        if (pwErr) return sendJson(res, 400, { error: pwErr }, {}, req);

        const userRow = db.prepare('SELECT id, workspace_id, full_name, email, role, password_hash FROM users WHERE id = ?').get(session.user_id);
        if (!userRow || !verifyPassword(currentPw, userRow.password_hash)) {
          return sendJson(res, 400, { error: 'Current password is incorrect.' }, {}, req);
        }

        db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(newPw), userRow.id);
        // Log out all other devices and issue a fresh session
        db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userRow.id);
        const fresh = createSession(req, userRow);
        setSessionCookie(req, res, fresh.token);
        return sendJson(res, 200, { ok: true, token: fresh.token, message: 'Password updated successfully.' }, {}, req);
      }

      if (pathname === '/api/v1/auth/me' && method === 'GET') {
        return sendJson(res, 200, {
          user: { id: session.user_id, full_name: session.full_name, email: session.email, role: session.role },
          workspace: { id: session.workspace_id, name: session.workspace_name, slug: session.workspace_slug }
        });
      }

      // --- Dashboard Stats ---
      if (pathname === '/api/v1/stats' && method === 'GET') {
        const siteIdFilter = cleanStr(reqUrl.searchParams.get('site_id'), 80);
        const where = siteIdFilter ? 'workspace_id = ? AND site_id = ?' : 'workspace_id = ?';
        const args = siteIdFilter ? [wsId, siteIdFilter] : [wsId];

        const totals = db.prepare(`
          SELECT
            COUNT(*) AS total,
            SUM(CASE WHEN status = 'new' THEN 1 ELSE 0 END) AS new_count,
            SUM(CASE WHEN status = 'site_visit' THEN 1 ELSE 0 END) AS site_visit_count,
            SUM(CASE WHEN status = 'quoted' THEN 1 ELSE 0 END) AS quoted_count,
            SUM(CASE WHEN status = 'won' THEN 1 ELSE 0 END) AS won_count,
            SUM(CASE WHEN date(created_at) = date('now') THEN 1 ELSE 0 END) AS today_count
          FROM leads
          WHERE ${where}
        `).get(...args);

        const siteCount = db.prepare('SELECT COUNT(*) AS count FROM sites WHERE workspace_id = ?').get(wsId).count;

        return sendJson(res, 200, {
          total: totals.total || 0,
          new_count: totals.new_count || 0,
          site_visit_count: totals.site_visit_count || 0,
          quoted_count: totals.quoted_count || 0,
          won_count: totals.won_count || 0,
          today_count: totals.today_count || 0,
          site_count: siteCount || 0
        });
      }

      // --- Connected Websites (Multi-Site SaaS) ---
      if (pathname === '/api/v1/sites' && method === 'GET') {
        const rows = db.prepare(`
          SELECT s.*,
            (SELECT COUNT(*) FROM leads l WHERE l.site_id = s.id) AS lead_count,
            (SELECT COUNT(*) FROM leads l WHERE l.site_id = s.id AND l.status = 'new') AS new_count
          FROM sites s
          WHERE s.workspace_id = ?
          ORDER BY s.created_at ASC
        `).all(wsId);
        return sendJson(res, 200, { sites: rows.map(formatSite) });
      }

      if (pathname === '/api/v1/sites' && method === 'POST') {
        const body = await readJsonBody(req);
        const name = cleanStr(body.name, 100);
        const domain = cleanStr(body.domain, 160);
        const accentColor = /^#[0-9a-fA-F]{6}$/.test(cleanStr(body.accent_color, 10))
          ? cleanStr(body.accent_color, 10)
          : '#9E6327';
        const allowedOrigins = normalizeOriginsInput(body.allowed_origins);
        const webhookUrl = cleanStr(body.webhook_url, 300);

        if (name.length < 2) return sendJson(res, 400, { error: 'Website name is required.' });
        if (webhookUrl && !isSafeWebhookUrl(webhookUrl)) {
          return sendJson(res, 400, { error: 'Webhook URL must be a valid public http(s) URL.' });
        }

        const id = newId('site_');
        const siteKey = generateSiteKey(name);
        const ts = nowISO();

        db.prepare(`
          INSERT INTO sites (id, workspace_id, name, domain, site_key, accent_color, allowed_origins, webhook_url, is_active, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
        `).run(id, wsId, name, domain || null, siteKey, accentColor, JSON.stringify(allowedOrigins), webhookUrl || null, ts);

        const created = db.prepare('SELECT * FROM sites WHERE id = ?').get(id);
        return sendJson(res, 201, { site: formatSite({ ...created, lead_count: 0, new_count: 0 }) });
      }

      const siteRotateMatch = pathname.match(/^\/api\/v1\/sites\/([a-zA-Z0-9_-]+)\/rotate-key$/);
      if (siteRotateMatch && method === 'POST') {
        const siteId = siteRotateMatch[1];
        const site = db.prepare('SELECT * FROM sites WHERE id = ? AND workspace_id = ?').get(siteId, wsId);
        if (!site) return sendJson(res, 404, { error: 'Website not found.' });
        const newKey = generateSiteKey(site.name);
        db.prepare('UPDATE sites SET site_key = ? WHERE id = ? AND workspace_id = ?').run(newKey, siteId, wsId);
        const updated = db.prepare('SELECT * FROM sites WHERE id = ?').get(siteId);
        return sendJson(res, 200, { site: formatSite(updated) });
      }

      const siteItemMatch = pathname.match(/^\/api\/v1\/sites\/([a-zA-Z0-9_-]+)$/);
      if (siteItemMatch && method === 'PATCH') {
        const siteId = siteItemMatch[1];
        const site = db.prepare('SELECT * FROM sites WHERE id = ? AND workspace_id = ?').get(siteId, wsId);
        if (!site) return sendJson(res, 404, { error: 'Website not found.' });
        const body = await readJsonBody(req);

        const name = body.name !== undefined ? cleanStr(body.name, 100) : site.name;
        const domain = body.domain !== undefined ? cleanStr(body.domain, 160) : site.domain;
        const accent = body.accent_color !== undefined && /^#[0-9a-fA-F]{6}$/.test(body.accent_color)
          ? body.accent_color
          : site.accent_color;
        const allowed = body.allowed_origins !== undefined
          ? JSON.stringify(normalizeOriginsInput(body.allowed_origins))
          : site.allowed_origins;
        const isActive = body.is_active !== undefined ? (body.is_active ? 1 : 0) : site.is_active;
        const webhookUrl = body.webhook_url !== undefined ? cleanStr(body.webhook_url, 300) : (site.webhook_url || '');

        if (name.length < 2) return sendJson(res, 400, { error: 'Website name cannot be empty.' });
        if (webhookUrl && !isSafeWebhookUrl(webhookUrl)) {
          return sendJson(res, 400, { error: 'Webhook URL must be a valid public http(s) URL.' });
        }

        db.prepare(`
          UPDATE sites
          SET name = ?, domain = ?, accent_color = ?, allowed_origins = ?, webhook_url = ?, is_active = ?
          WHERE id = ? AND workspace_id = ?
        `).run(name, domain || null, accent, allowed, webhookUrl || null, isActive, siteId, wsId);

        const updated = db.prepare('SELECT * FROM sites WHERE id = ?').get(siteId);
        return sendJson(res, 200, { site: formatSite(updated) });
      }

      // --- Export Leads CSV ---
      if (pathname === '/api/v1/leads/export.csv' && method === 'GET') {
        const siteId = cleanStr(reqUrl.searchParams.get('site_id'), 80);
        const clauses = ['l.workspace_id = ?'];
        const args = [wsId];
        if (siteId) {
          clauses.push('l.site_id = ?');
          args.push(siteId);
        }
        const rows = db.prepare(`
          SELECT l.*, s.name AS site_name
          FROM leads l
          JOIN sites s ON s.id = l.site_id
          WHERE ${clauses.join(' AND ')}
          ORDER BY l.created_at DESC
        `).all(...args);

        const headers = ['Reference ID', 'Website', 'Client Name', 'Phone', 'Email', 'City / Area', 'Service', 'Status', 'Priority', 'Preferred Date', 'Estimate Range', 'Quoted Amount', 'Message', 'Created At'];
        const lines = [headers.map(csvCell).join(',')];
        for (const r of rows) {
          lines.push([
            r.reference_id, r.site_name, r.full_name, r.phone, r.email || '',
            r.city_area || '', r.service_needed || '', r.status, r.priority,
            r.preferred_date || '', r.estimated_range || '', r.quoted_amount ?? '',
            r.message || '', r.created_at
          ].map(csvCell).join(','));
        }
        res.writeHead(200, {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': 'attachment; filename="leads-export.csv"',
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'no-store'
        });
        return res.end(lines.join('\r\n'));
      }

      // --- Leads List ---
      if (pathname === '/api/v1/leads' && method === 'GET') {
        const siteId = cleanStr(reqUrl.searchParams.get('site_id'), 80);
        const status = cleanStr(reqUrl.searchParams.get('status'), 30);
        const q = cleanStr(reqUrl.searchParams.get('q'), 100);
        const limit = Math.min(200, Math.max(1, Number(reqUrl.searchParams.get('limit') || 100)));

        const clauses = ['l.workspace_id = ?'];
        const args = [wsId];
        if (siteId) {
          clauses.push('l.site_id = ?');
          args.push(siteId);
        }
        if (status && VALID_STATUSES.includes(status)) {
          clauses.push('l.status = ?');
          args.push(status);
        }
        if (q) {
          clauses.push('(l.full_name LIKE ? OR l.phone LIKE ? OR l.city_area LIKE ? OR l.reference_id LIKE ? OR l.service_needed LIKE ?)');
          const like = `%${q}%`;
          args.push(like, like, like, like, like);
        }
        args.push(limit);

        const rows = db.prepare(`
          SELECT l.*, s.name AS site_name, s.site_key, s.accent_color AS site_accent
          FROM leads l
          JOIN sites s ON s.id = l.site_id
          WHERE ${clauses.join(' AND ')}
          ORDER BY l.created_at DESC
          LIMIT ?
        `).all(...args);

        return sendJson(res, 200, { leads: rows.map(formatLead) });
      }

      // --- Lead Notes ---
      const leadNotesMatch = pathname.match(/^\/api\/v1\/leads\/([a-zA-Z0-9_-]+)\/notes$/);
      if (leadNotesMatch && method === 'POST') {
        const leadId = leadNotesMatch[1];
        const lead = db.prepare('SELECT id FROM leads WHERE id = ? AND workspace_id = ?').get(leadId, wsId);
        if (!lead) return sendJson(res, 404, { error: 'Lead not found.' });
        const body = await readJsonBody(req);
        const noteText = cleanStr(body.body, 1500);
        if (!noteText) return sendJson(res, 400, { error: 'Note text cannot be empty.' });

        const noteId = newId('note_');
        const ts = nowISO();
        db.prepare('INSERT INTO lead_notes (id, workspace_id, lead_id, author_name, body, created_at) VALUES (?, ?, ?, ?, ?, ?)')
          .run(noteId, wsId, leadId, session.full_name, noteText, ts);
        db.prepare('UPDATE leads SET updated_at = ? WHERE id = ? AND workspace_id = ?').run(ts, leadId, wsId);

        return sendJson(res, 201, {
          note: { id: noteId, lead_id: leadId, author_name: session.full_name, body: noteText, created_at: ts }
        });
      }

      // --- Labour Roster (Workers) ---
      if (pathname === '/api/v1/workers' && method === 'GET') {
        const rows = db.prepare(`
          SELECT * FROM workers
          WHERE workspace_id = ?
          ORDER BY is_active DESC, full_name ASC
        `).all(wsId);
        return sendJson(res, 200, { workers: rows.map(formatWorker) });
      }

      if (pathname === '/api/v1/workers' && method === 'POST') {
        const body = await readJsonBody(req);
        const fullName = cleanStr(body.full_name, 100);
        const phone = cleanStr(body.phone, 24).replace(/[^\d+]/g, '').slice(0, 16);
        const role = cleanStr(body.role, 60) || 'Painter';
        const defaultShift = VALID_SHIFTS.includes(body.default_shift) ? body.default_shift : 'day';
        const defaultWage = nonNegNum(body.default_daily_wage, 0);
        const photoData = typeof body.photo_data === 'string' && body.photo_data.startsWith('data:image/')
          ? body.photo_data.slice(0, 500000)
          : null;
        if (fullName.length < 2) return sendJson(res, 400, { error: 'Worker name is required.' });

        const id = newId('wrk_');
        const ts = nowISO();
        db.prepare(`
          INSERT INTO workers (id, workspace_id, full_name, phone, role, default_shift, default_daily_wage, photo_data, is_active, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
        `).run(id, wsId, fullName, phone || null, role, defaultShift, defaultWage, photoData, ts);

        const created = db.prepare('SELECT * FROM workers WHERE id = ?').get(id);
        return sendJson(res, 201, { worker: formatWorker(created) });
      }

      const workerItemMatch = pathname.match(/^\/api\/v1\/workers\/([a-zA-Z0-9_-]+)$/);
      if (workerItemMatch) {
        const workerId = workerItemMatch[1];
        const existing = db.prepare('SELECT * FROM workers WHERE id = ? AND workspace_id = ?').get(workerId, wsId);
        if (!existing) return sendJson(res, 404, { error: 'Worker not found.' });

        if (method === 'PATCH') {
          const body = await readJsonBody(req);
          const fullName = body.full_name !== undefined ? cleanStr(body.full_name, 100) : existing.full_name;
          const phone = body.phone !== undefined ? cleanStr(body.phone, 24).replace(/[^\d+]/g, '').slice(0, 16) : (existing.phone || '');
          const role = body.role !== undefined ? (cleanStr(body.role, 60) || 'Painter') : existing.role;
          const defaultShift = body.default_shift !== undefined && VALID_SHIFTS.includes(body.default_shift) ? body.default_shift : (existing.default_shift || 'day');
          const defaultWage = body.default_daily_wage !== undefined ? nonNegNum(body.default_daily_wage, 0) : existing.default_daily_wage;
          const photoData = body.photo_data !== undefined
            ? (typeof body.photo_data === 'string' && body.photo_data.startsWith('data:image/') ? body.photo_data.slice(0, 500000) : null)
            : (existing.photo_data || null);
          const isActive = body.is_active !== undefined ? (body.is_active ? 1 : 0) : existing.is_active;
          if (fullName.length < 2) return sendJson(res, 400, { error: 'Worker name cannot be empty.' });

          db.prepare(`
            UPDATE workers
            SET full_name = ?, phone = ?, role = ?, default_shift = ?, default_daily_wage = ?, photo_data = ?, is_active = ?
            WHERE id = ? AND workspace_id = ?
          `).run(fullName, phone || null, role, defaultShift, defaultWage, photoData, isActive, workerId, wsId);

          const updated = db.prepare('SELECT * FROM workers WHERE id = ?').get(workerId);
          return sendJson(res, 200, { worker: formatWorker(updated) });
        }

        if (method === 'DELETE') {
          db.prepare('DELETE FROM workers WHERE id = ? AND workspace_id = ?').run(workerId, wsId);
          return sendJson(res, 200, { ok: true });
        }
      }

      // --- Labour Logs CSV Export ---
      if (pathname === '/api/v1/labour-logs/export.csv' && method === 'GET') {
        const rows = db.prepare(`
          SELECT * FROM labour_logs
          WHERE workspace_id = ?
          ORDER BY work_date DESC, created_at DESC
        `).all(wsId);
        const headers = ['Date', 'Worker Name', 'Role', 'Work Site', 'Shift', 'Attendance', 'Daily Wage', 'Overtime', 'Total Payable', 'Advance Paid', 'Balance Due', 'Payment Status', 'Notes'];
        const lines = [headers.map(csvCell).join(',')];
        for (const r of rows) {
          const fmt = formatLabourLog(r);
          lines.push([
            fmt.work_date, fmt.worker_name, fmt.role, fmt.work_site, fmt.shift,
            fmt.attendance, fmt.daily_wage, fmt.overtime_pay, fmt.wage_payable,
            fmt.advance_paid, fmt.balance_due, fmt.payment_status, fmt.notes
          ].map(csvCell).join(','));
        }
        res.writeHead(200, {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': 'attachment; filename="labour-logs.csv"',
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'no-store'
        });
        return res.end(lines.join('\r\n'));
      }

      // --- Daily Labour Logs ---
      if (pathname === '/api/v1/labour-logs' && method === 'GET') {
        const workDate = cleanStr(reqUrl.searchParams.get('date'), 20);
        const workSite = cleanStr(reqUrl.searchParams.get('work_site'), 120);
        const shift = cleanStr(reqUrl.searchParams.get('shift'), 20);
        const payStatus = cleanStr(reqUrl.searchParams.get('payment_status'), 20);
        const workerId = cleanStr(reqUrl.searchParams.get('worker_id'), 80);
        const q = cleanStr(reqUrl.searchParams.get('q'), 100);
        const limit = Math.min(300, Math.max(1, Number(reqUrl.searchParams.get('limit') || 150)));

        const clauses = ['workspace_id = ?'];
        const args = [wsId];
        if (workDate) { clauses.push('work_date = ?'); args.push(workDate); }
        if (workSite) { clauses.push('work_site LIKE ?'); args.push(`%${workSite}%`); }
        if (shift && VALID_SHIFTS.includes(shift)) { clauses.push('shift = ?'); args.push(shift); }
        if (payStatus && VALID_PAY_STATUSES.includes(payStatus)) { clauses.push('payment_status = ?'); args.push(payStatus); }
        if (workerId) { clauses.push('worker_id = ?'); args.push(workerId); }
        if (q) {
          clauses.push('(worker_name LIKE ? OR work_site LIKE ? OR role LIKE ? OR notes LIKE ?)');
          const like = `%${q}%`;
          args.push(like, like, like, like);
        }

        const whereSql = clauses.join(' AND ');
        const rows = db.prepare(`
          SELECT * FROM labour_logs
          WHERE ${whereSql}
          ORDER BY work_date DESC, created_at DESC
          LIMIT ?
        `).all(...args, limit);

        const logs = rows.map(formatLabourLog);
        const summary = logs.reduce((acc, item) => {
          acc.total_entries += 1;
          if (item.attendance !== 'absent') acc.present_count += 1;
          if (item.shift === 'day' || item.shift === 'both') acc.day_count += 1;
          if (item.shift === 'night' || item.shift === 'both') acc.night_count += 1;
          acc.total_payable = Math.round((acc.total_payable + item.wage_payable) * 100) / 100;
          acc.total_advance = Math.round((acc.total_advance + item.advance_paid) * 100) / 100;
          acc.balance_due = Math.round((acc.balance_due + item.balance_due) * 100) / 100;
          return acc;
        }, {
          total_entries: 0,
          present_count: 0,
          day_count: 0,
          night_count: 0,
          total_payable: 0,
          total_advance: 0,
          balance_due: 0
        });

        return sendJson(res, 200, { logs, summary });
      }

      if (pathname === '/api/v1/labour-logs' && method === 'POST') {
        const body = await readJsonBody(req);
        let workerId = cleanStr(body.worker_id, 80) || null;
        let workerName = cleanStr(body.worker_name, 100);
        let role = cleanStr(body.role, 60) || 'Painter';
        let dailyWage = nonNegNum(body.daily_wage, -1);

        if (workerId) {
          const worker = db.prepare('SELECT * FROM workers WHERE id = ? AND workspace_id = ?').get(workerId, wsId);
          if (!worker) return sendJson(res, 404, { error: 'Selected worker not found.' });
          if (!workerName) workerName = worker.full_name;
          if (!body.role) role = worker.role;
          if (dailyWage < 0) dailyWage = Number(worker.default_daily_wage || 0);
        }
        if (dailyWage < 0) dailyWage = 0;

        const workSite = cleanStr(body.work_site, 140);
        const workDate = /^\d{4}-\d{2}-\d{2}$/.test(cleanStr(body.work_date, 20))
          ? cleanStr(body.work_date, 20)
          : todayISO();
        const shift = VALID_SHIFTS.includes(body.shift) ? body.shift : 'day';
        const attendance = VALID_ATTENDANCE.includes(body.attendance) ? body.attendance : 'present';
        const overtimePay = nonNegNum(body.overtime_pay, 0);
        const advancePaid = nonNegNum(body.advance_paid, 0);
        const notes = cleanStr(body.notes, 600);
        const wagePayable = computeWagePayable(attendance, dailyWage, overtimePay);
        const paymentStatus = VALID_PAY_STATUSES.includes(body.payment_status)
          ? body.payment_status
          : (advancePaid >= wagePayable && wagePayable > 0 ? 'paid' : advancePaid > 0 ? 'partial' : 'unpaid');

        if (workerName.length < 2) return sendJson(res, 400, { error: 'Worker name is required.' });
        if (workSite.length < 2) return sendJson(res, 400, { error: 'Work site name is required.' });

        const ts = nowISO();
        if (!workerId && body.save_worker) {
          workerId = newId('wrk_');
          db.prepare(`
            INSERT INTO workers (id, workspace_id, full_name, phone, role, default_daily_wage, is_active, created_at)
            VALUES (?, ?, ?, ?, ?, ?, 1, ?)
          `).run(workerId, wsId, workerName, cleanStr(body.worker_phone, 24).replace(/[^\d+]/g, '').slice(0, 16) || null, role, dailyWage, ts);
        }

        const id = newId('lab_');
        db.prepare(`
          INSERT INTO labour_logs (
            id, workspace_id, worker_id, worker_name, role, work_site, work_date,
            shift, attendance, daily_wage, overtime_pay, advance_paid, wage_payable,
            payment_status, notes, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          id, wsId, workerId, workerName, role, workSite, workDate,
          shift, attendance, dailyWage, overtimePay, advancePaid, wagePayable,
          paymentStatus, notes || null, ts, ts
        );

        const created = db.prepare('SELECT * FROM labour_logs WHERE id = ?').get(id);
        return sendJson(res, 201, { log: formatLabourLog(created) });
      }

      const labourItemMatch = pathname.match(/^\/api\/v1\/labour-logs\/([a-zA-Z0-9_-]+)$/);
      if (labourItemMatch) {
        const logId = labourItemMatch[1];
        const existing = db.prepare('SELECT * FROM labour_logs WHERE id = ? AND workspace_id = ?').get(logId, wsId);
        if (!existing) return sendJson(res, 404, { error: 'Labour log not found.' });

        if (method === 'PATCH') {
          const body = await readJsonBody(req);
          const workerName = body.worker_name !== undefined ? cleanStr(body.worker_name, 100) : existing.worker_name;
          const role = body.role !== undefined ? (cleanStr(body.role, 60) || 'Painter') : existing.role;
          const workSite = body.work_site !== undefined ? cleanStr(body.work_site, 140) : existing.work_site;
          const workDate = body.work_date !== undefined && /^\d{4}-\d{2}-\d{2}$/.test(cleanStr(body.work_date, 20))
            ? cleanStr(body.work_date, 20)
            : existing.work_date;
          const shift = body.shift !== undefined && VALID_SHIFTS.includes(body.shift) ? body.shift : existing.shift;
          const attendance = body.attendance !== undefined && VALID_ATTENDANCE.includes(body.attendance) ? body.attendance : existing.attendance;
          const dailyWage = body.daily_wage !== undefined ? nonNegNum(body.daily_wage, 0) : Number(existing.daily_wage || 0);
          const overtimePay = body.overtime_pay !== undefined ? nonNegNum(body.overtime_pay, 0) : Number(existing.overtime_pay || 0);
          const advancePaid = body.advance_paid !== undefined ? nonNegNum(body.advance_paid, 0) : Number(existing.advance_paid || 0);
          const notes = body.notes !== undefined ? cleanStr(body.notes, 600) : (existing.notes || '');
          const wagePayable = computeWagePayable(attendance, dailyWage, overtimePay);
          const paymentStatus = body.payment_status !== undefined && VALID_PAY_STATUSES.includes(body.payment_status)
            ? body.payment_status
            : existing.payment_status;

          if (workerName.length < 2) return sendJson(res, 400, { error: 'Worker name cannot be empty.' });
          if (workSite.length < 2) return sendJson(res, 400, { error: 'Work site cannot be empty.' });

          const ts = nowISO();
          db.prepare(`
            UPDATE labour_logs
            SET worker_name = ?, role = ?, work_site = ?, work_date = ?, shift = ?,
                attendance = ?, daily_wage = ?, overtime_pay = ?, advance_paid = ?,
                wage_payable = ?, payment_status = ?, notes = ?, updated_at = ?
            WHERE id = ? AND workspace_id = ?
          `).run(
            workerName, role, workSite, workDate, shift,
            attendance, dailyWage, overtimePay, advancePaid,
            wagePayable, paymentStatus, notes || null, ts, logId, wsId
          );

          const updated = db.prepare('SELECT * FROM labour_logs WHERE id = ?').get(logId);
          return sendJson(res, 200, { log: formatLabourLog(updated) });
        }

        if (method === 'DELETE') {
          db.prepare('DELETE FROM labour_logs WHERE id = ? AND workspace_id = ?').run(logId, wsId);
          return sendJson(res, 200, { ok: true });
        }
      }

      // --- Single Lead GET / PATCH / DELETE ---
      const leadItemMatch = pathname.match(/^\/api\/v1\/leads\/([a-zA-Z0-9_-]+)$/);
      if (leadItemMatch) {
        const leadId = leadItemMatch[1];
        if (method === 'GET') {
          const row = db.prepare(`
            SELECT l.*, s.name AS site_name, s.site_key, s.accent_color AS site_accent
            FROM leads l
            JOIN sites s ON s.id = l.site_id
            WHERE l.id = ? AND l.workspace_id = ?
          `).get(leadId, wsId);
          if (!row) return sendJson(res, 404, { error: 'Lead not found.' });
          const notes = db.prepare('SELECT * FROM lead_notes WHERE lead_id = ? AND workspace_id = ? ORDER BY created_at DESC').all(leadId, wsId);
          return sendJson(res, 200, { lead: formatLead(row), notes });
        }

        if (method === 'PATCH') {
          const existing = db.prepare('SELECT * FROM leads WHERE id = ? AND workspace_id = ?').get(leadId, wsId);
          if (!existing) return sendJson(res, 404, { error: 'Lead not found.' });
          const body = await readJsonBody(req);

          const status = body.status !== undefined && VALID_STATUSES.includes(body.status)
            ? body.status
            : existing.status;
          const priority = body.priority !== undefined && VALID_PRIORITIES.includes(body.priority)
            ? body.priority
            : existing.priority;
          const followUpDate = body.follow_up_date !== undefined
            ? (cleanStr(body.follow_up_date, 30) || null)
            : existing.follow_up_date;
          let quotedAmount = existing.quoted_amount;
          if (body.quoted_amount !== undefined) {
            if (body.quoted_amount === null || body.quoted_amount === '') {
              quotedAmount = null;
            } else {
              const num = Number(body.quoted_amount);
              quotedAmount = Number.isFinite(num) && num >= 0 ? num : existing.quoted_amount;
            }
          }

          const ts = nowISO();
          db.prepare(`
            UPDATE leads
            SET status = ?, priority = ?, follow_up_date = ?, quoted_amount = ?, updated_at = ?
            WHERE id = ? AND workspace_id = ?
          `).run(status, priority, followUpDate, quotedAmount, ts, leadId, wsId);

          const row = db.prepare(`
            SELECT l.*, s.name AS site_name, s.site_key, s.accent_color AS site_accent
            FROM leads l
            JOIN sites s ON s.id = l.site_id
            WHERE l.id = ?
          `).get(leadId);
          return sendJson(res, 200, { lead: formatLead(row) });
        }

        if (method === 'DELETE') {
          const result = db.prepare('DELETE FROM leads WHERE id = ? AND workspace_id = ?').run(leadId, wsId);
          if (result.changes === 0) return sendJson(res, 404, { error: 'Lead not found.' });
          return sendJson(res, 200, { ok: true });
        }
      }

      return sendJson(res, 404, { error: 'API route not found.' });
    }

    // ---------- SERVE MOBILE CRM PWA AT /crm/ ----------
    if (pathname === '/crm') {
      res.writeHead(302, { Location: '/crm/' });
      return res.end();
    }
    if (pathname.startsWith('/crm/')) {
      const rel = pathname.slice('/crm/'.length) || 'index.html';
      if (serveStaticFile(req, res, CRM_APP_DIR, rel, { frameDeny: true })) return;
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      return res.end('Not found');
    }

    // ---------- SERVE MAIN PURVAJ WEBSITE AT / (Strict Allowlist) ----------
    if (method === 'GET' || method === 'HEAD') {
      const rel = pathname === '/' ? 'index.html' : pathname.slice(1);
      let decodedRel = rel;
      try { decodedRel = decodeURIComponent(rel); } catch {
        res.writeHead(400, { 'Content-Type': 'text/plain' });
        return res.end('Bad request');
      }
      const isAllowedPublicAsset =
        decodedRel === 'index.html' ||
        decodedRel.startsWith('assets/');
      if (isAllowedPublicAsset && serveStaticFile(req, res, ROOT_DIR, decodedRel)) return;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not found');
  } catch (err) {
    const status = err && Number.isInteger(err.status) ? err.status : 500;
    if (status >= 500) console.error('[CRM Error]', err);
    sendJson(res, status, { error: status >= 500 ? 'Internal server error.' : err.message });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`\nPurvaj Website + Multi-Site CRM Server running!`);
  console.log(`  Website:  http://localhost:${PORT}/`);
  console.log(`  Phone App (CRM): http://localhost:${PORT}/crm/`);
  console.log(`  Database: ${DB_PATH}\n`);
});
