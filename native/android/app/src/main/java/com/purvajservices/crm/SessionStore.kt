package com.purvajservices.crm

import android.content.Context

object AppDefaults {
    // Configure your own Supabase project URL and publishable (anon) key here
    // or enter them directly in the app's Server Settings panel on the login screen.
    // NEVER embed a service_role / secret key in a client app.
    const val SUPABASE_URL = ""
    const val SUPABASE_ANON_KEY = ""
}

class SessionStore(context: Context) {
    private val prefs = context.getSharedPreferences("purvaj_crm_prefs", Context.MODE_PRIVATE)

    var serverUrl: String
        get() = prefs.getString("server_url", null)?.takeIf { it.isNotBlank() } ?: AppDefaults.SUPABASE_URL
        set(value) = prefs.edit().putString("server_url", value.trim().trimEnd('/')).apply()

    var token: String
        get() = prefs.getString("session_token", "") ?: ""
        set(value) = prefs.edit().putString("session_token", value).apply()

    var supabaseAnonKey: String
        get() = prefs.getString("supabase_anon_key", null)?.takeIf { it.isNotBlank() } ?: AppDefaults.SUPABASE_ANON_KEY
        set(value) = prefs.edit().putString("supabase_anon_key", value.trim()).apply()

    fun clearToken() {
        prefs.edit().remove("session_token").apply()
    }
}
