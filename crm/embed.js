/**
 * LeadFlow Multi-Site Lead Intake SDK (Zero Dependencies)
 * Supports BOTH:
 *   1. Supabase Free Tier (recommended — zero Node server!)
 *      <form data-leadflow-site="SITE_KEY"
 *            data-leadflow-supabase-url="https://xxx.supabase.co"
 *            data-leadflow-supabase-key="ANON_KEY">
 *   2. Self-hosted CRM API (crm/server.mjs)
 *      <form data-leadflow-site="SITE_KEY"
 *            data-leadflow-endpoint="https://YOUR-DOMAIN/api/v1/ingest">
 */
(function () {
  'use strict';

  function buildPayloadFromForm(form) {
    var fd = new FormData(form);
    var payload = { source_page: window.location.href.slice(0, 260) };
    fd.forEach(function (val, key) {
      if (typeof val === 'string') payload[key] = val.trim();
    });
    return payload;
  }

  async function submitLead(opts) {
    var siteKey = String(opts.siteKey || '').trim();
    var data = opts.data || {};
    if (!siteKey) throw new Error('LeadFlow requires siteKey.');

    // Silent honeypot spam drop
    if (data.website || data._hp) {
      return { ok: true, reference_id: 'OK' };
    }

    // Supabase RPC mode
    if (opts.supabaseUrl && opts.supabaseKey) {
      var base = String(opts.supabaseUrl).replace(/\/+$/, '');
      var known = {
        full_name: 1, name: 1, phone: 1, mobile: 1, tel: 1, email: 1,
        city_area: 1, city: 1, location: 1, service_needed: 1, service: 1,
        preferred_date: 1, date: 1, estimated_range: 1, message: 1,
        source_page: 1, website: 1, _hp: 1
      };
      var custom = {};
      Object.keys(data).forEach(function (k) {
        if (!known[k] && Object.keys(custom).length < 15) custom[k] = data[k];
      });
      var rpcRes = await fetch(base + '/rest/v1/rpc/submit_public_lead', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: String(opts.supabaseKey)
        },
        body: JSON.stringify({
          p_site_key: siteKey,
          p_full_name: data.full_name || data.name || '',
          p_phone: data.phone || data.mobile || data.tel || '',
          p_email: data.email || null,
          p_city_area: data.city_area || data.city || data.location || null,
          p_service_needed: data.service_needed || data.service || null,
          p_preferred_date: data.preferred_date || data.date || null,
          p_estimated_range: data.estimated_range || null,
          p_message: data.message || null,
          p_source_page: data.source_page || window.location.href.slice(0, 260),
          p_custom_fields: custom
        })
      });
      var rpcJson = await rpcRes.json().catch(function () { return {}; });
      if (!rpcRes.ok) throw new Error(rpcJson.message || 'Could not submit request.');
      return rpcJson;
    }

    // Self-hosted Node API mode
    var endpoint = String(opts.endpoint || '').replace(/\/+$/, '');
    if (!endpoint) throw new Error('LeadFlow requires supabaseUrl/supabaseKey or endpoint.');
    var res = await fetch(endpoint + '/' + encodeURIComponent(siteKey), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    });
    var json = await res.json().catch(function () { return {}; });
    if (!res.ok) throw new Error(json.error || 'Could not submit request.');
    return json;
  }

  function wireForm(form) {
    if (form.__leadflowBound) return;
    form.__leadflowBound = true;

    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      var statusEl = form.querySelector('[data-leadflow-status]');
      var submitBtn = form.querySelector('button[type="submit"], input[type="submit"]');
      var origText = submitBtn ? submitBtn.textContent : '';

      if (statusEl) {
        statusEl.textContent = 'Sending...';
        statusEl.setAttribute('data-state', 'loading');
      }
      if (submitBtn) submitBtn.disabled = true;

      try {
        var result = await submitLead({
          siteKey: form.getAttribute('data-leadflow-site'),
          supabaseUrl: form.getAttribute('data-leadflow-supabase-url'),
          supabaseKey: form.getAttribute('data-leadflow-supabase-key'),
          endpoint: form.getAttribute('data-leadflow-endpoint') || (window.location.origin + '/api/v1/ingest'),
          data: buildPayloadFromForm(form)
        });
        form.reset();
        if (statusEl) {
          statusEl.textContent = 'Request sent! Ref: ' + (result.reference_id || 'OK');
          statusEl.setAttribute('data-state', 'success');
        }
        form.dispatchEvent(new CustomEvent('leadflow:success', { detail: result }));
      } catch (err) {
        if (statusEl) {
          statusEl.textContent = err && err.message ? err.message : 'Submission failed.';
          statusEl.setAttribute('data-state', 'error');
        }
        form.dispatchEvent(new CustomEvent('leadflow:error', { detail: err }));
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          if (origText) submitBtn.textContent = origText;
        }
      }
    });
  }

  function scan() {
    document.querySelectorAll('form[data-leadflow-site]').forEach(wireForm);
  }

  window.LeadFlow = { submit: submitLead, wireForm: wireForm, scan: scan };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', scan);
  else scan();
})();
