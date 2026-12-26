/**
 * Lightweight Supabase Auth + PostgREST Adapter for Purvaj CRM (Zero Dependencies)
 * Maps all /api/v1/* calls directly to Supabase when window.PURVAJ_CONFIG has
 * supabaseUrl and supabaseAnonKey set.
 */
(function () {
  'use strict';

  var SESSION_STORAGE_KEY = 'purvaj_sb_session_v1';

  function getCfg() {
    var c = window.PURVAJ_CONFIG || {};
    var url = String(c.supabaseUrl || '').trim().replace(/\/+$/, '');
    var key = String(c.supabaseAnonKey || '').trim();
    return { url: url, key: key, enabled: Boolean(url && key) };
  }

  function loadSession() {
    try {
      return JSON.parse(localStorage.getItem(SESSION_STORAGE_KEY) || 'null');
    } catch (_) {
      return null;
    }
  }

  function saveSession(s) {
    try {
      if (!s) localStorage.removeItem(SESSION_STORAGE_KEY);
      else localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(s));
    } catch (_) {}
  }

  function generateSiteKey(name) {
    var base = String(name || 'site')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 20) || 'site';
    var bytes = new Uint8Array(6);
    crypto.getRandomValues(bytes);
    var hex = Array.from(bytes).map(function (b) { return b.toString(16).padStart(2, '0'); }).join('');
    return base + '-' + hex;
  }

  function csvCell(val) {
    var s = String(val === null || val === undefined ? '' : val);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return '"' + s.replace(/"/g, '""') + '"';
  }

  function makeErr(message, status) {
    var err = new Error(message || 'Request failed');
    err.status = status || 400;
    return err;
  }

  async function sbFetch(path, opts, useAccessToken) {
    var cfg = getCfg();
    var headers = Object.assign({ apikey: cfg.key, Accept: 'application/json' }, (opts && opts.headers) || {});
    if (opts && opts.body && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
    if (useAccessToken) {
      var s = await ensureValidSession();
      if (!s || !s.access_token) throw makeErr('Authentication required.', 401);
      headers.Authorization = 'Bearer ' + s.access_token;
    }
    var res = await fetch(cfg.url + path, Object.assign({}, opts, { headers: headers }));
    var text = await res.text();
    var data = {};
    if (text) {
      try { data = JSON.parse(text); } catch (_) { data = {}; }
    }
    if (!res.ok) {
      var msg = data.error_description || data.msg || data.message || data.error || ('Request failed (' + res.status + ')');
      throw makeErr(msg, res.status);
    }
    return data;
  }

  async function ensureValidSession() {
    var s = loadSession();
    if (!s || !s.access_token) return null;
    // Refresh token if within 60s of expiry
    if (s.expires_at && Date.now() > (s.expires_at * 1000 - 60000) && s.refresh_token) {
      try {
        var refreshed = await sbFetch('/auth/v1/token?grant_type=refresh_token', {
          method: 'POST',
          body: JSON.stringify({ refresh_token: s.refresh_token })
        }, false);
        var next = {
          access_token: refreshed.access_token,
          refresh_token: refreshed.refresh_token,
          expires_at: Math.floor(Date.now() / 1000) + (refreshed.expires_in || 3600),
          user: refreshed.user
        };
        saveSession(next);
        return next;
      } catch (_) {
        saveSession(null);
        return null;
      }
    }
    return s;
  }

  async function ensureWorkspace(workspaceName) {
    return sbFetch('/rest/v1/rpc/bootstrap_owner_workspace', {
      method: 'POST',
      body: JSON.stringify({ p_workspace_name: workspaceName || 'Purvaj Services' })
    }, true);
  }

  function formatUser(sbUser) {
    var meta = (sbUser && sbUser.user_metadata) || {};
    return {
      id: sbUser.id,
      full_name: meta.full_name || (sbUser.email || 'Owner').split('@')[0],
      email: sbUser.email || '',
      role: 'owner'
    };
  }

  function mapLeadRow(row) {
    var site = row.sites || {};
    return {
      id: row.id,
      site_id: row.site_id,
      site_name: site.name || row.site_name || 'Website',
      site_key: site.site_key || '',
      site_accent: site.accent_color || '#9E6327',
      reference_id: row.reference_id,
      full_name: row.full_name,
      phone: row.phone,
      email: row.email || '',
      city_area: row.city_area || '',
      service_needed: row.service_needed || '',
      preferred_date: row.preferred_date || null,
      estimated_range: row.estimated_range || '',
      quoted_amount: row.quoted_amount === null || row.quoted_amount === undefined ? null : Number(row.quoted_amount),
      message: row.message || '',
      source_page: row.source_page || '',
      custom_fields: row.custom_fields || {},
      status: row.status || 'new',
      priority: row.priority || 'normal',
      follow_up_date: row.follow_up_date || null,
      created_at: row.created_at,
      updated_at: row.updated_at
    };
  }

  function mapLabourRow(row) {
    var payable = Number(row.wage_payable || 0);
    var adv = Number(row.advance_paid || 0);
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
      advance_paid: adv,
      wage_payable: payable,
      balance_due: row.payment_status === 'paid' ? 0 : Math.max(0, Math.round((payable - adv) * 100) / 100),
      payment_status: row.payment_status || 'unpaid',
      notes: row.notes || '',
      created_at: row.created_at,
      updated_at: row.updated_at
    };
  }

  function parseOrigins(val) {
    if (Array.isArray(val)) return val.length ? val : ['*'];
    if (typeof val === 'string') {
      var list = val.split(/[\n,]/).map(function (s) { return s.trim(); }).filter(Boolean);
      return list.length ? list : ['*'];
    }
    return ['*'];
  }

  async function api(rawPath, opts) {
    opts = opts || {};
    var method = (opts.method || 'GET').toUpperCase();
    var body = opts.body ? (typeof opts.body === 'string' ? JSON.parse(opts.body) : opts.body) : {};
    var u = new URL(rawPath, 'https://local.invalid');
    var pathname = u.pathname;
    var sp = u.searchParams;

    // ---------- AUTH ----------
    if (pathname === '/api/v1/auth/status' && method === 'GET') {
      // On Supabase, owner creates account in Dashboard or via sign-in screen (signup disabled for safety)
      return { initialized: true, signup_enabled: false, provider: 'supabase' };
    }

    if (pathname === '/api/v1/auth/login' && method === 'POST') {
      var tok = await sbFetch('/auth/v1/token?grant_type=password', {
        method: 'POST',
        body: JSON.stringify({ email: body.email, password: body.password })
      }, false);
      saveSession({
        access_token: tok.access_token,
        refresh_token: tok.refresh_token,
        expires_at: Math.floor(Date.now() / 1000) + (tok.expires_in || 3600),
        user: tok.user
      });
      var ws = await ensureWorkspace('Purvaj Services');
      return { ok: true, user: formatUser(tok.user), workspace: ws };
    }

    if (pathname === '/api/v1/auth/logout' && method === 'POST') {
      try { await sbFetch('/auth/v1/logout', { method: 'POST' }, true); } catch (_) {}
      saveSession(null);
      return { ok: true };
    }

    if (pathname === '/api/v1/auth/forgot-password' && method === 'POST') {
      await sbFetch('/auth/v1/recover', {
        method: 'POST',
        body: JSON.stringify({ email: body.email })
      }, false);
      return { ok: true, message: 'If an account exists for that email, a 6-digit recovery code (or reset email) has been sent.' };
    }

    if (pathname === '/api/v1/auth/reset-password' && method === 'POST') {
      var verified = await sbFetch('/auth/v1/verify', {
        method: 'POST',
        body: JSON.stringify({ type: 'recovery', email: body.email, token: String(body.code || '').trim() })
      }, false);
      if (!verified || !verified.access_token) throw makeErr('Invalid or expired reset code.', 400);
      await sbFetch('/auth/v1/user', {
        method: 'PUT',
        headers: { Authorization: 'Bearer ' + verified.access_token },
        body: JSON.stringify({ password: body.new_password })
      }, false);
      saveSession(null);
      return { ok: true, message: 'Password updated! Please sign in with your new password.' };
    }

    if (pathname === '/api/v1/auth/change-password' && method === 'POST') {
      if (!body.new_password || String(body.new_password).length < 8) {
        throw makeErr('Password must be at least 8 characters long.', 400);
      }
      await sbFetch('/auth/v1/user', {
        method: 'PUT',
        body: JSON.stringify({ password: body.new_password })
      }, true);
      return { ok: true, message: 'Password updated successfully.' };
    }

    if (pathname === '/api/v1/auth/me' && method === 'GET') {
      var s = await ensureValidSession();
      if (!s) throw makeErr('Authentication required.', 401);
      var me = await sbFetch('/auth/v1/user', { method: 'GET' }, true);
      var wsMe = await ensureWorkspace('Purvaj Services');
      return { user: formatUser(me), workspace: wsMe };
    }

    // ---------- STATS ----------
    if (pathname === '/api/v1/stats' && method === 'GET') {
      var siteFilter = sp.get('site_id') ? '&site_id=eq.' + encodeURIComponent(sp.get('site_id')) : '';
      var allLeads = await sbFetch('/rest/v1/leads?select=status,created_at' + siteFilter, { method: 'GET' }, true);
      var sitesArr = await sbFetch('/rest/v1/sites?select=id', { method: 'GET' }, true);
      var today = new Date().toISOString().slice(0, 10);
      return {
        total: allLeads.length,
        new_count: allLeads.filter(function (l) { return l.status === 'new'; }).length,
        site_visit_count: allLeads.filter(function (l) { return l.status === 'site_visit'; }).length,
        quoted_count: allLeads.filter(function (l) { return l.status === 'quoted'; }).length,
        won_count: allLeads.filter(function (l) { return l.status === 'won'; }).length,
        today_count: allLeads.filter(function (l) { return String(l.created_at || '').slice(0, 10) === today; }).length,
        site_count: sitesArr.length
      };
    }

    // ---------- SITES ----------
    if (pathname === '/api/v1/sites' && method === 'GET') {
      var sRows = await sbFetch('/rest/v1/sites?select=*&order=created_at.asc', { method: 'GET' }, true);
      var lCounts = await sbFetch('/rest/v1/leads?select=site_id,status', { method: 'GET' }, true);
      var sites = sRows.map(function (site) {
        var matched = lCounts.filter(function (l) { return l.site_id === site.id; });
        return Object.assign({}, site, {
          domain: site.domain || '',
          webhook_url: site.webhook_url || '',
          lead_count: matched.length,
          new_count: matched.filter(function (l) { return l.status === 'new'; }).length
        });
      });
      return { sites: sites };
    }

    if (pathname === '/api/v1/sites' && method === 'POST') {
      var wsCreate = await ensureWorkspace('Purvaj Services');
      var inserted = await sbFetch('/rest/v1/sites', {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({
          workspace_id: wsCreate.id,
          name: String(body.name || '').trim(),
          domain: String(body.domain || '').trim() || null,
          site_key: generateSiteKey(body.name),
          accent_color: /^#[0-9a-fA-F]{6}$/.test(body.accent_color || '') ? body.accent_color : '#9E6327',
          allowed_origins: parseOrigins(body.allowed_origins),
          webhook_url: String(body.webhook_url || '').trim() || null,
          is_active: true
        })
      }, true);
      return { site: inserted[0] };
    }

    var rotM = pathname.match(/^\/api\/v1\/sites\/([^/]+)\/rotate-key$/);
    if (rotM && method === 'POST') {
      var existingS = await sbFetch('/rest/v1/sites?id=eq.' + encodeURIComponent(rotM[1]) + '&select=name', { method: 'GET' }, true);
      if (!existingS.length) throw makeErr('Website not found.', 404);
      var rot = await sbFetch('/rest/v1/sites?id=eq.' + encodeURIComponent(rotM[1]), {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({ site_key: generateSiteKey(existingS[0].name) })
      }, true);
      return { site: rot[0] };
    }

    var siteM = pathname.match(/^\/api\/v1\/sites\/([^/]+)$/);
    if (siteM && method === 'PATCH') {
      var patchObj = {};
      if (body.is_active !== undefined) patchObj.is_active = Boolean(body.is_active);
      if (body.name !== undefined) patchObj.name = body.name;
      if (body.domain !== undefined) patchObj.domain = body.domain || null;
      if (body.allowed_origins !== undefined) patchObj.allowed_origins = parseOrigins(body.allowed_origins);
      var updS = await sbFetch('/rest/v1/sites?id=eq.' + encodeURIComponent(siteM[1]), {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify(patchObj)
      }, true);
      return { site: updS[0] };
    }

    // ---------- LEADS ----------
    if (pathname === '/api/v1/leads' && method === 'GET') {
      var qsParts = ['select=*,sites(name,site_key,accent_color)', 'order=created_at.desc', 'limit=' + encodeURIComponent(sp.get('limit') || '150')];
      if (sp.get('site_id')) qsParts.push('site_id=eq.' + encodeURIComponent(sp.get('site_id')));
      if (sp.get('status')) qsParts.push('status=eq.' + encodeURIComponent(sp.get('status')));
      var qVal = (sp.get('q') || '').trim().toLowerCase();
      var rows = await sbFetch('/rest/v1/leads?' + qsParts.join('&'), { method: 'GET' }, true);
      var mapped = rows.map(mapLeadRow);
      if (qVal) {
        mapped = mapped.filter(function (l) {
          return (l.full_name + ' ' + l.phone + ' ' + l.city_area + ' ' + l.reference_id + ' ' + l.service_needed)
            .toLowerCase().indexOf(qVal) !== -1;
        });
      }
      return { leads: mapped };
    }

    var leadNotesM = pathname.match(/^\/api\/v1\/leads\/([^/]+)\/notes$/);
    if (leadNotesM && method === 'POST') {
      var curUser = await ensureValidSession();
      var wsNote = await ensureWorkspace('Purvaj Services');
      var author = (curUser && curUser.user && curUser.user.user_metadata && curUser.user.user_metadata.full_name) || 'Owner';
      var insN = await sbFetch('/rest/v1/lead_notes', {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({
          workspace_id: wsNote.id,
          lead_id: leadNotesM[1],
          author_name: author,
          body: String(body.body || '').trim()
        })
      }, true);
      return { note: insN[0] };
    }

    var leadM = pathname.match(/^\/api\/v1\/leads\/([^/]+)$/);
    if (leadM) {
      var lid = encodeURIComponent(leadM[1]);
      if (method === 'GET') {
        var lRows = await sbFetch('/rest/v1/leads?id=eq.' + lid + '&select=*,sites(name,site_key,accent_color)', { method: 'GET' }, true);
        if (!lRows.length) throw makeErr('Lead not found.', 404);
        var notes = await sbFetch('/rest/v1/lead_notes?lead_id=eq.' + lid + '&order=created_at.desc', { method: 'GET' }, true);
        return { lead: mapLeadRow(lRows[0]), notes: notes };
      }
      if (method === 'PATCH') {
        var lp = {};
        if (body.status !== undefined) lp.status = body.status;
        if (body.priority !== undefined) lp.priority = body.priority;
        if (body.follow_up_date !== undefined) lp.follow_up_date = body.follow_up_date || null;
        if (body.quoted_amount !== undefined) lp.quoted_amount = body.quoted_amount === '' ? null : body.quoted_amount;
        var updL = await sbFetch('/rest/v1/leads?id=eq.' + lid + '&select=*,sites(name,site_key,accent_color)', {
          method: 'PATCH',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify(lp)
        }, true);
        return { lead: mapLeadRow(updL[0]) };
      }
      if (method === 'DELETE') {
        await sbFetch('/rest/v1/leads?id=eq.' + lid, { method: 'DELETE' }, true);
        return { ok: true };
      }
    }

    // ---------- WORKERS ----------
    if (pathname === '/api/v1/workers' && method === 'GET') {
      var wRows = await sbFetch('/rest/v1/workers?select=*&order=is_active.desc,full_name.asc', { method: 'GET' }, true);
      return { workers: wRows };
    }
    if (pathname === '/api/v1/workers' && method === 'POST') {
      var wsW = await ensureWorkspace('Purvaj Services');
      var insW = await sbFetch('/rest/v1/workers', {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({
          workspace_id: wsW.id,
          full_name: String(body.full_name || '').trim(),
          phone: String(body.phone || '').trim() || null,
          role: String(body.role || 'Painter').trim(),
          default_daily_wage: Number(body.default_daily_wage || 0),
          is_active: true
        })
      }, true);
      return { worker: insW[0] };
    }
    var wrkM = pathname.match(/^\/api\/v1\/workers\/([^/]+)$/);
    if (wrkM && method === 'DELETE') {
      await sbFetch('/rest/v1/workers?id=eq.' + encodeURIComponent(wrkM[1]), { method: 'DELETE' }, true);
      return { ok: true };
    }

    // ---------- LABOUR LOGS ----------
    if (pathname === '/api/v1/labour-logs' && method === 'GET') {
      var lq = ['select=*', 'order=work_date.desc,created_at.desc', 'limit=' + encodeURIComponent(sp.get('limit') || '200')];
      if (sp.get('date')) lq.push('work_date=eq.' + encodeURIComponent(sp.get('date')));
      if (sp.get('shift')) lq.push('shift=eq.' + encodeURIComponent(sp.get('shift')));
      if (sp.get('payment_status')) lq.push('payment_status=eq.' + encodeURIComponent(sp.get('payment_status')));
      var labRows = await sbFetch('/rest/v1/labour_logs?' + lq.join('&'), { method: 'GET' }, true);
      var logs = labRows.map(mapLabourRow);
      var qLab = (sp.get('q') || '').trim().toLowerCase();
      if (qLab) {
        logs = logs.filter(function (x) {
          return (x.worker_name + ' ' + x.work_site + ' ' + x.role + ' ' + x.notes).toLowerCase().indexOf(qLab) !== -1;
        });
      }
      var summary = logs.reduce(function (acc, item) {
        acc.total_entries += 1;
        if (item.attendance !== 'absent') acc.present_count += 1;
        if (item.shift === 'day' || item.shift === 'both') acc.day_count += 1;
        if (item.shift === 'night' || item.shift === 'both') acc.night_count += 1;
        acc.total_payable = Math.round((acc.total_payable + item.wage_payable) * 100) / 100;
        acc.total_advance = Math.round((acc.total_advance + item.advance_paid) * 100) / 100;
        acc.balance_due = Math.round((acc.balance_due + item.balance_due) * 100) / 100;
        return acc;
      }, { total_entries: 0, present_count: 0, day_count: 0, night_count: 0, total_payable: 0, total_advance: 0, balance_due: 0 });
      return { logs: logs, summary: summary };
    }

    if (pathname === '/api/v1/labour-logs' && method === 'POST') {
      var wsL = await ensureWorkspace('Purvaj Services');
      var wId = body.worker_id || null;
      if (!wId && body.save_worker) {
        var newW = await sbFetch('/rest/v1/workers', {
          method: 'POST',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify({
            workspace_id: wsL.id,
            full_name: String(body.worker_name || '').trim(),
            role: body.role || 'Painter',
            default_daily_wage: Number(body.daily_wage || 0),
            is_active: true
          })
        }, true);
        wId = newW[0] && newW[0].id;
      }
      var insL = await sbFetch('/rest/v1/labour_logs', {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({
          workspace_id: wsL.id,
          worker_id: wId,
          worker_name: String(body.worker_name || '').trim(),
          role: body.role || 'Painter',
          work_site: String(body.work_site || '').trim(),
          work_date: body.work_date || new Date().toISOString().slice(0, 10),
          shift: body.shift || 'day',
          attendance: body.attendance || 'present',
          daily_wage: Number(body.daily_wage || 0),
          overtime_pay: Number(body.overtime_pay || 0),
          advance_paid: Number(body.advance_paid || 0),
          payment_status: body.payment_status || 'unpaid',
          notes: String(body.notes || '').trim() || null
        })
      }, true);
      return { log: mapLabourRow(insL[0]) };
    }

    var labM = pathname.match(/^\/api\/v1\/labour-logs\/([^/]+)$/);
    if (labM) {
      var labId = encodeURIComponent(labM[1]);
      if (method === 'PATCH') {
        var updLab = await sbFetch('/rest/v1/labour_logs?id=eq.' + labId, {
          method: 'PATCH',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify(body)
        }, true);
        return { log: mapLabourRow(updLab[0]) };
      }
      if (method === 'DELETE') {
        await sbFetch('/rest/v1/labour_logs?id=eq.' + labId, { method: 'DELETE' }, true);
        return { ok: true };
      }
    }

    throw makeErr('Unsupported operation: ' + method + ' ' + pathname, 404);
  }

  async function downloadCsv(kind) {
    var headers;
    var lines;
    if (kind === 'labour') {
      var lab = await api('/api/v1/labour-logs?limit=1000');
      headers = ['Date', 'Worker Name', 'Role', 'Work Site', 'Shift', 'Attendance', 'Daily Wage', 'Overtime', 'Total Payable', 'Advance Paid', 'Balance Due', 'Payment Status', 'Notes'];
      lines = [headers.map(csvCell).join(',')].concat(lab.logs.map(function (r) {
        return [r.work_date, r.worker_name, r.role, r.work_site, r.shift, r.attendance, r.daily_wage, r.overtime_pay, r.wage_payable, r.advance_paid, r.balance_due, r.payment_status, r.notes].map(csvCell).join(',');
      }));
    } else {
      var ld = await api('/api/v1/leads?limit=1000');
      headers = ['Reference ID', 'Website', 'Client Name', 'Phone', 'Email', 'City / Area', 'Service', 'Status', 'Priority', 'Preferred Date', 'Estimate Range', 'Quoted Amount', 'Message', 'Created At'];
      lines = [headers.map(csvCell).join(',')].concat(ld.leads.map(function (r) {
        return [r.reference_id, r.site_name, r.full_name, r.phone, r.email, r.city_area, r.service_needed, r.status, r.priority, r.preferred_date || '', r.estimated_range, r.quoted_amount ?? '', r.message, r.created_at].map(csvCell).join(',');
      }));
    }
    var blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    var link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = kind === 'labour' ? 'labour-logs.csv' : 'leads-export.csv';
    document.body.appendChild(link);
    link.click();
    setTimeout(function () { URL.revokeObjectURL(link.href); link.remove(); }, 100);
  }

  window.PurvajSupabase = {
    isEnabled: function () { return getCfg().enabled; },
    getConfig: getCfg,
    api: api,
    downloadCsv: downloadCsv
  };
})();
