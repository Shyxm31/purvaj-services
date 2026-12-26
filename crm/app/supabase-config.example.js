// ============================================================================
// Copy this file to crm/app/supabase-config.js and paste your project values:
//   Supabase Dashboard -> Project Settings -> API
// NEVER paste your secret / service_role key here!
// Leave blank if self-hosting crm/server.mjs instead of Supabase.
// ============================================================================
window.PURVAJ_CONFIG = window.PURVAJ_CONFIG || {
  supabaseUrl: '', // e.g. 'https://your-project-ref.supabase.co'
  supabaseAnonKey: '', // publishable / anon key only
  siteKey: 'purvaj-services-live',

  // Optional fallback only if self-hosting crm/server.mjs instead of Supabase
  crmIngestUrl: ''
};
