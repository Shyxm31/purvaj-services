(function () {
  'use strict';

  var API_BASE = (window.CRM_API_BASE || '').replace(/\/+$/, '');
  var POLL_INTERVAL_MS = 15000;

  var state = {
    initialized: true,
    signupEnabled: false,
    authMode: 'login', // login | setup | register
    user: null,
    workspace: null,
    sites: [],
    leads: [],
    workers: [],
    labourLogs: [],
    labourSummary: { total_entries: 0, present_count: 0, day_count: 0, night_count: 0, total_payable: 0, total_advance: 0, balance_due: 0 },
    labShiftFilter: '',
    labPayFilter: '',
    labDateFilter: '',
    labSearchQuery: '',
    selectedSiteId: '',
    selectedStatus: '',
    searchQuery: '',
    activeLead: null,
    knownLeadIds: new Set(),
    hasLoadedOnce: false,
    pollTimer: null,
    deferredInstallPrompt: null
  };

  var STATUS_LABELS = {
    new: 'New',
    contacted: 'Contacted',
    site_visit: 'Site Visit',
    quoted: 'Quoted',
    won: 'Won',
    lost: 'Lost'
  };

  function qs(id) { return document.getElementById(id); }

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'className') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k === 'style' && typeof attrs[k] === 'object') Object.assign(node.style, attrs[k]);
        else if (k.startsWith('on') && typeof attrs[k] === 'function') node.addEventListener(k.slice(2).toLowerCase(), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, String(attrs[k]));
      });
    }
    if (Array.isArray(children)) {
      children.forEach(function (c) {
        if (c === null || c === undefined) return;
        node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
      });
    }
    return node;
  }

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  var toastTimer = null;
  function showToast(msg) {
    var t = qs('toast');
    t.textContent = msg;
    t.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.add('hidden'); }, 2800);
  }

  function formatRelativeTime(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    var diffSec = Math.floor((Date.now() - d.getTime()) / 1000);
    if (diffSec < 60) return 'Just now';
    if (diffSec < 3600) return Math.floor(diffSec / 60) + 'm ago';
    if (diffSec < 86400) return Math.floor(diffSec / 3600) + 'h ago';
    if (diffSec < 604800) return Math.floor(diffSec / 86400) + 'd ago';
    return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  }

  function formatWaPhone(phone) {
    var digits = String(phone || '').replace(/\D/g, '');
    if (digits.length === 10) return '91' + digits;
    return digits;
  }

  async function api(path, opts) {
    if (window.PurvajSupabase && window.PurvajSupabase.isEnabled()) {
      return window.PurvajSupabase.api(path, opts);
    }
    opts = opts || {};
    var headers = Object.assign({}, opts.headers || {});
    if (opts.body && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
    var res = await fetch(API_BASE + path, Object.assign({ credentials: 'same-origin' }, opts, { headers: headers }));
    var data = await res.json().catch(function () { return {}; });
    if (!res.ok) {
      var err = new Error(data.error || ('Request failed (' + res.status + ')'));
      err.status = res.status;
      throw err;
    }
    return data;
  }

  // ---------- Auth Views ----------
  function setAuthMode(mode) {
    state.authMode = mode; // login | setup | register | forgot | reset
    var setupFields = qs('setupFields');
    var pwField = qs('authPasswordField');
    var resetFields = qs('resetFields');
    var note = qs('authModeNote');
    var submitBtn = qs('authSubmitBtn');
    var switchRow = qs('authSwitchRow');
    var toggleBtn = qs('authToggleBtn');
    var forgotRow = qs('authForgotRow');
    var forgotBtn = qs('authForgotBtn');
    qs('authError').classList.add('hidden');
    qs('authSuccess').classList.add('hidden');

    if (mode === 'setup') {
      setupFields.classList.remove('hidden');
      pwField.classList.remove('hidden');
      resetFields.classList.add('hidden');
      note.textContent = 'First-time setup: create your owner login. This automatically connects your Purvaj Painting & Polishing website.';
      note.classList.remove('hidden');
      submitBtn.textContent = 'Create Owner Account';
      qs('authSubtitle').textContent = 'One-Time Secure Setup';
      switchRow.classList.add('hidden');
      forgotRow.classList.add('hidden');
    } else if (mode === 'register') {
      setupFields.classList.remove('hidden');
      pwField.classList.remove('hidden');
      resetFields.classList.add('hidden');
      note.textContent = 'Create a new isolated workspace to connect your own websites.';
      note.classList.remove('hidden');
      submitBtn.textContent = 'Create Workspace';
      qs('authSubtitle').textContent = 'Multi-Site CRM Registration';
      switchRow.classList.remove('hidden');
      toggleBtn.textContent = 'Already have an account? Sign in';
      forgotRow.classList.add('hidden');
    } else if (mode === 'forgot') {
      setupFields.classList.add('hidden');
      pwField.classList.add('hidden');
      resetFields.classList.add('hidden');
      note.textContent = 'Enter your owner email address and we will send a 6-digit password reset code.';
      note.classList.remove('hidden');
      submitBtn.textContent = 'Send Reset Code';
      qs('authSubtitle').textContent = 'Reset Password';
      switchRow.classList.add('hidden');
      forgotRow.classList.remove('hidden');
      forgotBtn.textContent = 'Back to Sign In';
    } else if (mode === 'reset') {
      setupFields.classList.add('hidden');
      pwField.classList.add('hidden');
      resetFields.classList.remove('hidden');
      note.textContent = 'Enter the 6-digit code sent to your email and choose a new password.';
      note.classList.remove('hidden');
      submitBtn.textContent = 'Reset Password';
      qs('authSubtitle').textContent = 'Set New Password';
      switchRow.classList.add('hidden');
      forgotRow.classList.remove('hidden');
      forgotBtn.textContent = 'Back to Sign In';
    } else {
      setupFields.classList.add('hidden');
      pwField.classList.remove('hidden');
      resetFields.classList.add('hidden');
      note.classList.add('hidden');
      submitBtn.textContent = 'Sign In';
      qs('authSubtitle').textContent = 'Owner Client & Labour Console';
      forgotRow.classList.remove('hidden');
      forgotBtn.textContent = 'Forgot password?';
      if (state.signupEnabled) {
        switchRow.classList.remove('hidden');
        toggleBtn.textContent = 'Need a workspace? Create account';
      } else {
        switchRow.classList.add('hidden');
      }
    }
  }

  function showAuth() {
    stopPolling();
    qs('appShell').classList.add('hidden');
    qs('authView').classList.remove('hidden');
  }

  function showApp() {
    qs('authView').classList.add('hidden');
    qs('appShell').classList.remove('hidden');
    qs('workspaceTitle').textContent = state.workspace ? state.workspace.name : 'Leads CRM';
    qs('profileName').textContent = state.user ? state.user.full_name : '-';
    qs('profileEmail').textContent = state.user ? state.user.email : '-';
    qs('profileWorkspace').textContent = state.workspace ? state.workspace.name : '-';
    updateNotifUI();
    startPolling();
  }

  qs('authToggleBtn').addEventListener('click', function () {
    setAuthMode(state.authMode === 'login' ? 'register' : 'login');
  });

  qs('authForgotBtn').addEventListener('click', function () {
    if (state.authMode === 'forgot' || state.authMode === 'reset') {
      setAuthMode('login');
    } else {
      setAuthMode('forgot');
    }
  });

  qs('authForm').addEventListener('submit', async function (e) {
    e.preventDefault();
    var errEl = qs('authError');
    var okEl = qs('authSuccess');
    errEl.classList.add('hidden');
    okEl.classList.add('hidden');
    var email = qs('authEmail').value.trim();
    var password = qs('authPassword').value;
    var btn = qs('authSubmitBtn');
    btn.disabled = true;

    try {
      if (state.authMode === 'forgot') {
        var fRes = await api('/api/v1/auth/forgot-password', {
          method: 'POST',
          body: JSON.stringify({ email: email })
        });
        setAuthMode('reset');
        okEl.textContent = fRes.message || 'If an account exists, a 6-digit code was sent.';
        okEl.classList.remove('hidden');
        return;
      }

      if (state.authMode === 'reset') {
        var code = qs('authResetCode').value.trim();
        var newPw = qs('authNewPassword').value;
        var confirmPw = qs('authConfirmPassword').value;
        if (newPw !== confirmPw) {
          throw new Error('New passwords do not match.');
        }
        var rRes = await api('/api/v1/auth/reset-password', {
          method: 'POST',
          body: JSON.stringify({ email: email, code: code, new_password: newPw })
        });
        qs('authResetCode').value = '';
        qs('authNewPassword').value = '';
        qs('authConfirmPassword').value = '';
        qs('authPassword').value = '';
        setAuthMode('login');
        okEl.textContent = rRes.message || 'Password updated! Please sign in.';
        okEl.classList.remove('hidden');
        return;
      }

      var data;
      if (state.authMode === 'setup' || state.authMode === 'register') {
        var endpoint = state.authMode === 'setup' ? '/api/v1/auth/setup' : '/api/v1/auth/register';
        data = await api(endpoint, {
          method: 'POST',
          body: JSON.stringify({
            full_name: qs('authName').value.trim(),
            workspace_name: qs('authWorkspace').value.trim(),
            email: email,
            password: password
          })
        });
      } else {
        data = await api('/api/v1/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email: email, password: password })
        });
      }
      state.user = data.user;
      state.workspace = data.workspace;
      state.initialized = true;
      showApp();
      await loadAll(false);
    } catch (err) {
      errEl.textContent = err.message || 'Authentication failed.';
      errEl.classList.remove('hidden');
    } finally {
      btn.disabled = false;
    }
  });

  qs('changePwForm').addEventListener('submit', async function (e) {
    e.preventDefault();
    var errEl = qs('cpError');
    errEl.classList.add('hidden');
    try {
      await api('/api/v1/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({
          current_password: qs('cpCurrent').value,
          new_password: qs('cpNew').value
        })
      });
      qs('changePwForm').reset();
      showToast('Password updated! Other devices signed out.');
    } catch (err) {
      errEl.textContent = err.message || 'Could not update password.';
      errEl.classList.remove('hidden');
    }
  });

  qs('logoutBtn').addEventListener('click', async function () {
    try { await api('/api/v1/auth/logout', { method: 'POST' }); } catch (_) {}
    state.user = null;
    state.workspace = null;
    state.leads = [];
    state.sites = [];
    state.hasLoadedOnce = false;
    state.knownLeadIds.clear();
    setAuthMode('login');
    showAuth();
  });

  // ---------- Tabs ----------
  function switchTab(tab) {
    document.querySelectorAll('.tab-view').forEach(function (v) { v.classList.remove('active'); });
    document.querySelectorAll('.bnav-item').forEach(function (b) { b.classList.remove('active'); });
    var view = qs('tab-' + tab);
    if (view) view.classList.add('active');
    var btn = document.querySelector('.bnav-item[data-tab="' + tab + '"]');
    if (btn) btn.classList.add('active');
  }

  document.querySelectorAll('.bnav-item').forEach(function (btn) {
    btn.addEventListener('click', function () {
      switchTab(btn.getAttribute('data-tab'));
    });
  });

    // ---------- Data Loading & Live Polling ----------
  async function loadStats() {
    var s = await api('/api/v1/stats');
    qs('kpiNew').textContent = String(s.new_count || 0);
    qs('kpiToday').textContent = String(s.today_count || 0);
    qs('kpiVisits').textContent = String(s.site_visit_count || 0);
    qs('kpiTotal').textContent = String(s.total || 0);

    var badge = qs('navNewBadge');
    if (s.new_count > 0) {
      badge.textContent = s.new_count > 99 ? '99+' : String(s.new_count);
      badge.classList.remove('hidden');
    } else {
      badge.classList.add('hidden');
    }

    var exportUrl = API_BASE + '/api/v1/leads/export.csv';
    qs('exportCsvBtn').setAttribute('href', exportUrl);
  }

  async function loadLeads(checkForNew) {
    var params = new URLSearchParams();
    if (state.selectedSiteId) params.set('site_id', state.selectedSiteId);
    if (state.selectedStatus) params.set('status', state.selectedStatus);
    if (state.searchQuery) params.set('q', state.searchQuery);
    params.set('limit', '150');

    var data = await api('/api/v1/leads?' + params.toString());
    var leads = data.leads || [];

    if (checkForNew && state.hasLoadedOnce) {
      var fresh = leads.filter(function (l) { return !state.knownLeadIds.has(l.id) && l.status === 'new'; });
      if (fresh.length > 0) {
        notifyNewLead(fresh[0], fresh.length);
      }
    }
    leads.forEach(function (l) { state.knownLeadIds.add(l.id); });
    state.hasLoadedOnce = true;
    state.leads = leads;
    renderLeads();
  }

  async function loadAll(checkForNew) {
    try {
      await Promise.all([loadStats(), loadLeads(checkForNew), loadWorkers(), loadLabourLogs()]);
    } catch (err) {
      if (err.status === 401) {
        setAuthMode('login');
        showAuth();
      } else {
        showToast(err.message || 'Sync error');
      }
    }
  }

  function startPolling() {
    stopPolling();
    state.pollTimer = setInterval(function () {
      if (document.visibilityState === 'visible' && state.user) {
        loadAll(true);
      }
    }, POLL_INTERVAL_MS);
  }

  function stopPolling() {
    if (state.pollTimer) {
      clearInterval(state.pollTimer);
      state.pollTimer = null;
    }
  }

  qs('refreshBtn').addEventListener('click', function () {
    loadAll(false).then(function () { showToast('Synced latest leads'); });
  });

  // ---------- Notifications ----------
  function notifyNewLead(lead, count) {
    var title = count > 1 ? count + ' new client requests!' : 'New lead: ' + lead.full_name;
    var body = (lead.site_name ? lead.site_name + ' • ' : '') + (lead.service_needed || lead.city_area || lead.phone);
    showToast(title);
    if ('Notification' in window && Notification.permission === 'granted') {
      try {
        new Notification(title, { body: body, icon: '../assets/brand/icon-192.png' });
      } catch (_) {}
    }
  }

  function updateNotifUI() {
    var status = qs('notifStatusText');
    var btn = qs('enableNotifBtn');
    if (!('Notification' in window)) {
      status.textContent = 'Not supported';
      btn.classList.add('hidden');
      return;
    }
    if (Notification.permission === 'granted') {
      status.textContent = 'Enabled';
      status.className = 'badge status-won';
      btn.classList.add('hidden');
    } else if (Notification.permission === 'denied') {
      status.textContent = 'Blocked in browser';
      status.className = 'badge';
      btn.classList.add('hidden');
    } else {
      status.textContent = 'Off';
      status.className = 'badge';
      btn.classList.remove('hidden');
    }
  }

  qs('enableNotifBtn').addEventListener('click', async function () {
    if (!('Notification' in window)) return;
    await Notification.requestPermission();
    updateNotifUI();
  });

  // ---------- Rendering: Leads List (Single-Site Purvaj Mode) ----------
  function renderLeads() {
    var list = qs('leadsList');
    var empty = qs('leadsEmpty');
    clear(list);

    if (!state.leads.length) {
      empty.classList.remove('hidden');
      return;
    }
    empty.classList.add('hidden');

    state.leads.forEach(function (lead) {
      var card = el('article', {
        className: 'lead-card' + (lead.status === 'new' ? ' is-new' : ''),
        onClick: function (e) {
          if (e.target.closest('a')) return;
          openLeadDetail(lead.id);
        }
      });

      var top = el('div', { className: 'lead-top' }, [
        el('div', {}, [
          el('h3', { className: 'lead-name', text: lead.full_name }),
          el('p', { className: 'lead-sub', text: [lead.service_needed, lead.city_area].filter(Boolean).join(' • ') || lead.phone })
        ]),
        el('span', { className: 'badge status-' + lead.status, text: STATUS_LABELS[lead.status] || lead.status })
      ]);

      var meta = el('div', { className: 'lead-meta-row' }, [
        el('span', { className: 'badge badge-bronze', text: lead.reference_id }),
        lead.priority === 'high' ? el('span', { className: 'badge status-quoted', text: 'High Priority' }) : null,
        el('span', { className: 'lead-time', text: formatRelativeTime(lead.created_at) })
      ]);

      var waMsg = 'Hello ' + lead.full_name + ', thank you for contacting ' + (lead.site_name || 'us') + ' (Ref: ' + lead.reference_id + ').';
      var actions = el('div', { className: 'lead-card-actions' }, [
        el('a', { href: 'tel:' + lead.phone, className: 'mini-act mini-call', text: 'Call ' + lead.phone }),
        el('a', {
          href: 'https://wa.me/' + formatWaPhone(lead.phone) + '?text=' + encodeURIComponent(waMsg),
          target: '_blank',
          rel: 'noopener noreferrer',
          className: 'mini-act mini-wa',
          text: 'WhatsApp'
        })
      ]);

      card.appendChild(top);
      card.appendChild(meta);
      card.appendChild(actions);
      list.appendChild(card);
    });
  }

  // ---------- Search & Status Chips ----------
  var searchDebounce = null;
  qs('searchInput').addEventListener('input', function () {
    clearTimeout(searchDebounce);
    searchDebounce = setTimeout(function () {
      state.searchQuery = qs('searchInput').value.trim();
      loadLeads(false);
    }, 220);
  });

  document.querySelectorAll('#statusFilterChips .chip').forEach(function (chip) {
    chip.addEventListener('click', function () {
      document.querySelectorAll('#statusFilterChips .chip').forEach(function (c) { c.classList.remove('active'); });
      chip.classList.add('active');
      state.selectedStatus = chip.getAttribute('data-status') || '';
      loadLeads(false);
    });
  });

  qs('emptyTestSiteBtn').addEventListener('click', function () {
    window.open('../#home', '_blank');
  });

  // ---------- Lead Detail Modal ----------
  async function openLeadDetail(leadId) {
    try {
      var data = await api('/api/v1/leads/' + encodeURIComponent(leadId));
      var lead = data.lead;
      state.activeLead = lead;

      qs('ldRef').textContent = lead.reference_id;
      qs('ldName').textContent = lead.full_name;
      qs('ldMeta').textContent = (lead.phone || '') + (lead.created_at ? ' • Received ' + new Date(lead.created_at).toLocaleString('en-IN') : '');

      var waMsg = 'Hello ' + lead.full_name + ', regarding your inquiry (' + lead.reference_id + ') with ' + (lead.site_name || 'Purvaj Services') + '.';
      qs('ldCallBtn').href = 'tel:' + lead.phone;
      qs('ldSmsBtn').href = 'sms:' + lead.phone;
      qs('ldWaBtn').href = 'https://wa.me/' + formatWaPhone(lead.phone) + '?text=' + encodeURIComponent(waMsg);

      var box = qs('ldDetailsBox');
      clear(box);
      var fields = [
        ['City / Area', lead.city_area || '-'],
        ['Service', lead.service_needed || '-'],
        ['Preferred Date', lead.preferred_date || 'Not specified'],
        ['Website Estimate', lead.estimated_range || '-']
      ];
      if (lead.email) fields.push(['Email', lead.email]);
      if (lead.custom_fields && typeof lead.custom_fields === 'object') {
        Object.keys(lead.custom_fields).forEach(function (k) {
          fields.push([k, String(lead.custom_fields[k])]);
        });
      }
      fields.forEach(function (pair) {
        box.appendChild(el('div', { className: 'detail-item' }, [
          el('span', { text: pair[0] }),
          el('strong', { text: pair[1] })
        ]));
      });

      var msgBox = qs('ldMessageBox');
      if (lead.message) {
        msgBox.textContent = lead.message;
        msgBox.classList.remove('hidden');
      } else {
        msgBox.classList.add('hidden');
      }

      qs('ldStatus').value = lead.status || 'new';
      qs('ldPriority').value = lead.priority || 'normal';
      qs('ldFollowUp').value = lead.follow_up_date || '';
      qs('ldQuote').value = lead.quoted_amount !== null && lead.quoted_amount !== undefined ? String(lead.quoted_amount) : '';

      renderNotes(data.notes || []);
      qs('leadModal').classList.remove('hidden');
    } catch (err) {
      showToast(err.message || 'Could not load client details');
    }
  }

  function renderNotes(notes) {
    var wrap = qs('ldNotesList');
    clear(wrap);
    if (!notes.length) {
      wrap.appendChild(el('p', { className: 'muted', text: 'No notes yet. Add call or site visit updates above.' }));
      return;
    }
    notes.forEach(function (n) {
      wrap.appendChild(el('div', { className: 'note-item' }, [
        el('div', { text: n.body }),
        el('small', { text: n.author_name + ' • ' + new Date(n.created_at).toLocaleString('en-IN') })
      ]));
    });
  }

  qs('ldCloseBtn').addEventListener('click', function () { qs('leadModal').classList.add('hidden'); });
  qs('leadModal').addEventListener('click', function (e) { if (e.target === qs('leadModal')) qs('leadModal').classList.add('hidden'); });

  qs('ldUpdateForm').addEventListener('submit', async function (e) {
    e.preventDefault();
    if (!state.activeLead) return;
    try {
      await api('/api/v1/leads/' + encodeURIComponent(state.activeLead.id), {
        method: 'PATCH',
        body: JSON.stringify({
          status: qs('ldStatus').value,
          priority: qs('ldPriority').value,
          follow_up_date: qs('ldFollowUp').value || null,
          quoted_amount: qs('ldQuote').value === '' ? null : Number(qs('ldQuote').value)
        })
      });
      showToast('Lead updated');
      await loadAll(false);
    } catch (err) {
      showToast(err.message || 'Update failed');
    }
  });

  qs('ldDeleteBtn').addEventListener('click', async function () {
    if (!state.activeLead) return;
    if (!window.confirm('Delete lead for ' + state.activeLead.full_name + '? This cannot be undone.')) return;
    try {
      await api('/api/v1/leads/' + encodeURIComponent(state.activeLead.id), { method: 'DELETE' });
      qs('leadModal').classList.add('hidden');
      showToast('Lead deleted');
      await loadAll(false);
    } catch (err) {
      showToast(err.message || 'Delete failed');
    }
  });

  qs('ldNoteForm').addEventListener('submit', async function (e) {
    e.preventDefault();
    if (!state.activeLead) return;
    var input = qs('ldNoteInput');
    var text = input.value.trim();
    if (!text) return;
    try {
      await api('/api/v1/leads/' + encodeURIComponent(state.activeLead.id) + '/notes', {
        method: 'POST',
        body: JSON.stringify({ body: text })
      });
      input.value = '';
      var data = await api('/api/v1/leads/' + encodeURIComponent(state.activeLead.id));
      renderNotes(data.notes || []);
      showToast('Note saved');
    } catch (err) {
      showToast(err.message || 'Could not save note');
    }
  });

  // ---------- Labour Roster & Daily Logs ----------
  function formatINR(n) {
    return '\u20B9' + Math.round(Number(n || 0)).toLocaleString('en-IN');
  }

  async function loadWorkers() {
    var data = await api('/api/v1/workers');
    state.workers = data.workers || [];
    renderWorkers();
    syncWorkerDropdown();
  }

  async function loadLabourLogs() {
    var params = new URLSearchParams();
    if (state.labDateFilter) params.set('date', state.labDateFilter);
    if (state.labShiftFilter) params.set('shift', state.labShiftFilter);
    if (state.labPayFilter) params.set('payment_status', state.labPayFilter);
    if (state.labSearchQuery) params.set('q', state.labSearchQuery);
    params.set('limit', '200');

    var data = await api('/api/v1/labour-logs?' + params.toString());
    state.labourLogs = data.logs || [];
    state.labourSummary = data.summary || state.labourSummary;
    renderLabourLogs();
  }

  function syncWorkerDropdown() {
    var sel = qs('labWorkerSelect');
    if (!sel) return;
    clear(sel);
    sel.appendChild(el('option', { value: '', text: '-- New / One-off Worker --' }));
    state.workers.filter(function (w) { return w.is_active; }).forEach(function (w) {
      sel.appendChild(el('option', {
        value: w.id,
        text: w.full_name + ' (' + w.role + ' \u2022 ' + formatINR(w.default_daily_wage) + '/day)'
      }));
    });
  }

  function renderWorkers() {
    var wrap = qs('workersList');
    if (!wrap) return;
    clear(wrap);
    if (!state.workers.length) {
      wrap.appendChild(el('p', { className: 'muted', text: 'No saved workers yet. Save regulars here to log shifts in seconds.' }));
      return;
    }
    state.workers.forEach(function (w) {
      wrap.appendChild(el('div', { className: 'note-item row-between' }, [
        el('div', {}, [
          el('strong', { text: w.full_name }),
          el('small', { text: w.role + ' \u2022 ' + formatINR(w.default_daily_wage) + '/day' + (w.phone ? ' \u2022 ' + w.phone : '') })
        ]),
        el('button', {
          type: 'button',
          className: 'btn btn-danger btn-sm',
          text: 'Remove',
          onClick: async function () {
            if (!window.confirm('Remove ' + w.full_name + ' from roster? Past logs will stay intact.')) return;
            await api('/api/v1/workers/' + encodeURIComponent(w.id), { method: 'DELETE' });
            await loadWorkers();
          }
        })
      ]));
    });
  }

  function renderLabourLogs() {
    var s = state.labourSummary || {};
    qs('labKpiDue').textContent = formatINR(s.balance_due);
    qs('labKpiWage').textContent = formatINR(s.total_payable);
    qs('labKpiAdv').textContent = formatINR(s.total_advance);
    qs('labKpiShift').textContent = (s.day_count || 0) + ' / ' + (s.night_count || 0);

    var list = qs('labourList');
    var empty = qs('labourEmpty');
    clear(list);
    if (!state.labourLogs.length) {
      empty.classList.remove('hidden');
      return;
    }
    empty.classList.add('hidden');

    var shiftText = { day: 'Day Shift', night: 'Night Shift', both: 'Day + Night' };
    var attText = { present: 'Full Day', half_day: 'Half Day', absent: 'Absent' };

    state.labourLogs.forEach(function (item) {
      var card = el('article', { className: 'lead-card' }, [
        el('div', { className: 'lead-top' }, [
          el('div', {}, [
            el('h3', { className: 'lead-name', text: item.worker_name }),
            el('p', { className: 'lead-sub', text: item.work_site + ' \u2022 ' + item.work_date })
          ]),
          el('span', { className: 'badge shift-' + item.shift, text: shiftText[item.shift] || item.shift })
        ]),
        el('div', { className: 'lead-meta-row' }, [
          el('span', { className: 'badge', text: item.role }),
          el('span', { className: 'badge', text: attText[item.attendance] || item.attendance }),
          el('span', { className: 'badge pay-' + item.payment_status, text: item.payment_status }),
          el('span', { className: 'lead-time', text: 'Due ' + formatINR(item.balance_due) })
        ]),
        el('p', {
          className: 'muted',
          style: { marginTop: '8px' },
          text: 'Wage ' + formatINR(item.wage_payable) + (item.overtime_pay ? ' (incl. ' + formatINR(item.overtime_pay) + ' OT)' : '') +
            ' \u2022 Advance ' + formatINR(item.advance_paid) + (item.notes ? ' \u2022 ' + item.notes : '')
        }),
        el('div', { className: 'lead-card-actions' }, [
          el('button', {
            type: 'button',
            className: 'btn btn-primary btn-sm',
            text: item.payment_status === 'paid' ? 'Mark Unpaid' : 'Mark Paid',
            onClick: async function () {
              var nextStatus = item.payment_status === 'paid' ? 'unpaid' : 'paid';
              await api('/api/v1/labour-logs/' + encodeURIComponent(item.id), {
                method: 'PATCH',
                body: JSON.stringify({ payment_status: nextStatus })
              });
              showToast('Marked as ' + nextStatus);
              loadLabourLogs();
            }
          }),
          el('button', {
            type: 'button',
            className: 'btn btn-danger btn-sm',
            text: 'Delete',
            onClick: async function () {
              if (!window.confirm('Delete labour log for ' + item.worker_name + '?')) return;
              await api('/api/v1/labour-logs/' + encodeURIComponent(item.id), { method: 'DELETE' });
              showToast('Entry deleted');
              loadLabourLogs();
            }
          })
        ])
      ]);
      list.appendChild(card);
    });
  }

  qs('labWorkerSelect').addEventListener('change', function () {
    var wId = qs('labWorkerSelect').value;
    var w = state.workers.find(function (x) { return x.id === wId; });
    if (w) {
      qs('labWorkerName').value = w.full_name;
      qs('labRole').value = w.role || 'Painter';
      qs('labDailyWage').value = String(w.default_daily_wage || 0);
      qs('labSaveWorker').checked = false;
    }
  });

  qs('openAddLabourBtn').addEventListener('click', function () {
    qs('labourForm').reset();
    qs('labWorkDate').value = new Date().toISOString().slice(0, 10);
    qs('labDailyWage').value = '800';
    qs('labOvertime').value = '0';
    qs('labAdvance').value = '0';
    qs('labFormError').classList.add('hidden');
    syncWorkerDropdown();
    qs('labourModal').classList.remove('hidden');
  });
  qs('labCloseBtn').addEventListener('click', function () { qs('labourModal').classList.add('hidden'); });
  qs('labourModal').addEventListener('click', function (e) { if (e.target === qs('labourModal')) qs('labourModal').classList.add('hidden'); });

  qs('labourForm').addEventListener('submit', async function (e) {
    e.preventDefault();
    var errEl = qs('labFormError');
    errEl.classList.add('hidden');
    try {
      await api('/api/v1/labour-logs', {
        method: 'POST',
        body: JSON.stringify({
          worker_id: qs('labWorkerSelect').value || null,
          worker_name: qs('labWorkerName').value.trim(),
          role: qs('labRole').value,
          work_site: qs('labWorkSite').value.trim(),
          work_date: qs('labWorkDate').value,
          shift: qs('labShift').value,
          attendance: qs('labAttendance').value,
          daily_wage: Number(qs('labDailyWage').value || 0),
          overtime_pay: Number(qs('labOvertime').value || 0),
          advance_paid: Number(qs('labAdvance').value || 0),
          payment_status: qs('labPayStatus').value,
          save_worker: qs('labSaveWorker').checked,
          notes: qs('labNotes').value.trim()
        })
      });
      qs('labourModal').classList.add('hidden');
      showToast('Labour entry saved');
      await Promise.all([loadLabourLogs(), loadWorkers()]);
    } catch (err) {
      errEl.textContent = err.message || 'Could not save entry.';
      errEl.classList.remove('hidden');
    }
  });

  qs('openAddWorkerBtn').addEventListener('click', function () {
    qs('workerForm').reset();
    qs('wrkWage').value = '800';
    qs('wrkFormError').classList.add('hidden');
    qs('workerModal').classList.remove('hidden');
  });
  qs('wrkCloseBtn').addEventListener('click', function () { qs('workerModal').classList.add('hidden'); });
  qs('workerModal').addEventListener('click', function (e) { if (e.target === qs('workerModal')) qs('workerModal').classList.add('hidden'); });

  qs('workerForm').addEventListener('submit', async function (e) {
    e.preventDefault();
    var errEl = qs('wrkFormError');
    errEl.classList.add('hidden');
    try {
      await api('/api/v1/workers', {
        method: 'POST',
        body: JSON.stringify({
          full_name: qs('wrkName').value.trim(),
          phone: qs('wrkPhone').value.trim(),
          role: qs('wrkRole').value,
          default_daily_wage: Number(qs('wrkWage').value || 0)
        })
      });
      qs('workerModal').classList.add('hidden');
      showToast('Worker added to roster');
      loadWorkers();
    } catch (err) {
      errEl.textContent = err.message || 'Could not add worker.';
      errEl.classList.remove('hidden');
    }
  });

  var labSearchDebounce = null;
  qs('labSearchInput').addEventListener('input', function () {
    clearTimeout(labSearchDebounce);
    labSearchDebounce = setTimeout(function () {
      state.labSearchQuery = qs('labSearchInput').value.trim();
      loadLabourLogs();
    }, 220);
  });
  qs('labDateFilter').addEventListener('change', function () {
    state.labDateFilter = qs('labDateFilter').value;
    loadLabourLogs();
  });
  document.querySelectorAll('#labShiftChips .chip').forEach(function (chip) {
    chip.addEventListener('click', function () {
      document.querySelectorAll('#labShiftChips .chip').forEach(function (c) { c.classList.remove('active'); });
      chip.classList.add('active');
      state.labShiftFilter = chip.getAttribute('data-shift') || '';
      loadLabourLogs();
    });
  });
  document.querySelectorAll('#labPayChips .chip').forEach(function (chip) {
    chip.addEventListener('click', function () {
      document.querySelectorAll('#labPayChips .chip').forEach(function (c) { c.classList.remove('active'); });
      chip.classList.add('active');
      state.labPayFilter = chip.getAttribute('data-pay') || '';
      loadLabourLogs();
    });
  });

  // ---------- PWA Install Prompt & Service Worker ----------
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    state.deferredInstallPrompt = e;
    qs('installPwaBtn').classList.remove('hidden');
  });

  qs('installPwaBtn').addEventListener('click', async function () {
    if (!state.deferredInstallPrompt) return;
    state.deferredInstallPrompt.prompt();
    await state.deferredInstallPrompt.userChoice;
    state.deferredInstallPrompt = null;
    qs('installPwaBtn').classList.add('hidden');
  });

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(function () {});
  }

  // Client-side CSV export buttons when running directly on Supabase (no Node server)
  ['exportCsvBtn', 'labourExportBtn'].forEach(function (btnId) {
    var elBtn = qs(btnId);
    if (!elBtn) return;
    elBtn.addEventListener('click', function (e) {
      if (window.PurvajSupabase && window.PurvajSupabase.isEnabled()) {
        e.preventDefault();
        window.PurvajSupabase.downloadCsv(btnId === 'labourExportBtn' ? 'labour' : 'leads')
          .catch(function (err) { showToast(err.message || 'Export failed'); });
      }
    });
  });

  // ---------- Boot ----------
  async function init() {
    try {
      var status = await api('/api/v1/auth/status');
      state.initialized = Boolean(status.initialized);
      state.signupEnabled = Boolean(status.signup_enabled);

      if (!state.initialized) {
        setAuthMode('setup');
        showAuth();
        return;
      }

      try {
        var me = await api('/api/v1/auth/me');
        state.user = me.user;
        state.workspace = me.workspace;
        showApp();
        await loadAll(false);
      } catch (_) {
        setAuthMode('login');
        showAuth();
      }
    } catch (err) {
      setAuthMode('login');
      showAuth();
      qs('authError').textContent = 'Cannot reach CRM API server. Make sure the backend is running.';
      qs('authError').classList.remove('hidden');
    }
  }

  init();
})();
