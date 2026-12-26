package com.purvajservices.crm.ui

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.purvajservices.crm.AppDefaults
import com.purvajservices.crm.AuthResult
import com.purvajservices.crm.CrmApiClient
import com.purvajservices.crm.R
import kotlinx.coroutines.launch

@Composable
fun AuthScreen(
    initialServerUrl: String,
    initialAnonKey: String = "",
    onAuthenticated: (serverUrl: String, anonKey: String, result: AuthResult) -> Unit
) {
    val scope = rememberCoroutineScope()
    var serverUrl by remember { mutableStateOf(initialServerUrl.ifBlank { AppDefaults.SUPABASE_URL }) }
    var anonKey by remember { mutableStateOf(initialAnonKey.ifBlank { AppDefaults.SUPABASE_ANON_KEY }) }
    var showServerSettings by remember { mutableStateOf(serverUrl.isBlank()) }
    // mode: login | setup | forgot | reset
    var mode by remember { mutableStateOf("login") }
    var fullName by remember { mutableStateOf("") }
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var resetCode by remember { mutableStateOf("") }
    var newPassword by remember { mutableStateOf("") }
    var confirmPassword by remember { mutableStateOf("") }
    var loading by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    var statusNote by remember { mutableStateOf("") }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(PurvajColors.Background)
            .verticalScroll(rememberScrollState())
            .padding(20.dp),
        verticalArrangement = Arrangement.Center
    ) {
        Surface(
            shape = RoundedCornerShape(24.dp),
            color = PurvajColors.Surface,
            shadowElevation = 4.dp,
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(modifier = Modifier.padding(22.dp)) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    Image(
                        painter = painterResource(id = R.drawable.purvaj_logo),
                        contentDescription = "Purvaj Logo",
                        modifier = Modifier
                            .size(54.dp)
                            .clip(RoundedCornerShape(14.dp))
                    )
                    Column {
                        Text(
                            "Purvaj CRM",
                            fontSize = 22.sp,
                            fontWeight = FontWeight.ExtraBold,
                            color = PurvajColors.Charcoal
                        )
                        Text(
                            when (mode) {
                                "setup" -> "First-Time Owner Setup"
                                "forgot" -> "Reset Password"
                                "reset" -> "Enter Reset Code"
                                else -> "Painting & Polishing CRM"
                            },
                            fontSize = 13.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = PurvajColors.Bronze
                        )
                    }
                }

                if (showServerSettings) {
                    Spacer(Modifier.height(14.dp))
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        OutlinedTextField(
                            value = serverUrl,
                            onValueChange = { serverUrl = it },
                            label = { Text("Server / Supabase URL") },
                            singleLine = true,
                            modifier = Modifier.weight(1f),
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri)
                        )
                        FilledTonalButton(
                            onClick = {
                                error = ""
                                statusNote = ""
                                loading = true
                                CrmApiClient.supabaseAnonKey = anonKey.trim()
                                scope.launch {
                                    try {
                                        val initialized = CrmApiClient.authStatus(serverUrl)
                                        mode = if (initialized) "login" else "setup"
                                        statusNote = if (mode == "setup") {
                                            "Server connected! Create your owner login below."
                                        } else {
                                            "Server connected! Please sign in."
                                        }
                                    } catch (e: Exception) {
                                        error = e.message ?: "Cannot reach server."
                                    } finally {
                                        loading = false
                                    }
                                }
                            },
                            enabled = !loading
                        ) {
                            Text("Check")
                        }
                    }

                    if (CrmApiClient.isSupabase(serverUrl)) {
                        Spacer(Modifier.height(10.dp))
                        OutlinedTextField(
                            value = anonKey,
                            onValueChange = {
                                anonKey = it
                                CrmApiClient.supabaseAnonKey = it.trim()
                            },
                            label = { Text("Supabase Anon Key") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth()
                        )
                    }
                }

                if (statusNote.isNotBlank()) {
                    Spacer(Modifier.height(10.dp))
                    Surface(
                        color = Color(0xFFFFF8EE),
                        shape = RoundedCornerShape(10.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text(
                            statusNote,
                            color = Color(0xFF6E441A),
                            fontSize = 12.sp,
                            modifier = Modifier.padding(10.dp)
                        )
                    }
                }

                if (mode == "setup") {
                    Spacer(Modifier.height(10.dp))
                    OutlinedTextField(
                        value = fullName,
                        onValueChange = { fullName = it },
                        label = { Text("Owner Name") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                }

                Spacer(Modifier.height(10.dp))
                OutlinedTextField(
                    value = email,
                    onValueChange = { email = it },
                    label = { Text("Email") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email)
                )

                if (mode == "login" || mode == "setup") {
                    Spacer(Modifier.height(10.dp))
                    OutlinedTextField(
                        value = password,
                        onValueChange = { password = it },
                        label = { Text("Password (8+ chars)") },
                        singleLine = true,
                        visualTransformation = PasswordVisualTransformation(),
                        modifier = Modifier.fillMaxWidth()
                    )
                }

                if (mode == "reset") {
                    Spacer(Modifier.height(10.dp))
                    OutlinedTextField(
                        value = resetCode,
                        onValueChange = { resetCode = it.filter(Char::isDigit).take(6) },
                        label = { Text("6-Digit Reset Code") },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                        modifier = Modifier.fillMaxWidth()
                    )
                    Spacer(Modifier.height(10.dp))
                    OutlinedTextField(
                        value = newPassword,
                        onValueChange = { newPassword = it },
                        label = { Text("New Password (8+ chars)") },
                        singleLine = true,
                        visualTransformation = PasswordVisualTransformation(),
                        modifier = Modifier.fillMaxWidth()
                    )
                    Spacer(Modifier.height(10.dp))
                    OutlinedTextField(
                        value = confirmPassword,
                        onValueChange = { confirmPassword = it },
                        label = { Text("Confirm New Password") },
                        singleLine = true,
                        visualTransformation = PasswordVisualTransformation(),
                        modifier = Modifier.fillMaxWidth()
                    )
                }

                if (error.isNotBlank()) {
                    Spacer(Modifier.height(12.dp))
                    Surface(
                        color = PurvajColors.DangerBg,
                        shape = RoundedCornerShape(10.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text(
                            error,
                            color = PurvajColors.Danger,
                            fontSize = 13.sp,
                            fontWeight = FontWeight.SemiBold,
                            modifier = Modifier.padding(10.dp)
                        )
                    }
                }

                Spacer(Modifier.height(18.dp))
                Button(
                    onClick = {
                        error = ""
                        statusNote = ""
                        loading = true
                        CrmApiClient.supabaseAnonKey = anonKey.trim()
                        scope.launch {
                            try {
                                when (mode) {
                                    "forgot" -> {
                                        val msg = CrmApiClient.forgotPassword(serverUrl, email.trim().lowercase())
                                        mode = "reset"
                                        statusNote = msg
                                    }
                                    "reset" -> {
                                        if (newPassword != confirmPassword) {
                                            error = "New passwords do not match."
                                            return@launch
                                        }
                                        val msg = CrmApiClient.resetPassword(
                                            serverUrl, email.trim().lowercase(), resetCode.trim(), newPassword
                                        )
                                        resetCode = ""
                                        newPassword = ""
                                        confirmPassword = ""
                                        password = ""
                                        mode = "login"
                                        statusNote = msg
                                    }
                                    "setup" -> {
                                        val res = CrmApiClient.setup(serverUrl, fullName.trim(), email.trim().lowercase(), password)
                                        onAuthenticated(serverUrl.trim().trimEnd('/'), anonKey.trim(), res)
                                    }
                                    else -> {
                                        val res = CrmApiClient.login(serverUrl, email.trim().lowercase(), password)
                                        onAuthenticated(serverUrl.trim().trimEnd('/'), anonKey.trim(), res)
                                    }
                                }
                            } catch (e: Exception) {
                                error = e.message ?: "Request failed."
                            } finally {
                                loading = false
                            }
                        }
                    },
                    enabled = !loading,
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(50.dp),
                    shape = RoundedCornerShape(999.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = PurvajColors.Bronze)
                ) {
                    if (loading) {
                        CircularProgressIndicator(color = Color.White, modifier = Modifier.size(20.dp), strokeWidth = 2.dp)
                    } else {
                        Text(
                            when (mode) {
                                "setup" -> "Create Owner Login"
                                "forgot" -> "Send Reset Code"
                                "reset" -> "Reset Password"
                                else -> "Sign In"
                            },
                            fontSize = 15.sp,
                            fontWeight = FontWeight.Bold
                        )
                    }
                }

                Spacer(Modifier.height(6.dp))
                if (mode != "setup") {
                    TextButton(
                        onClick = {
                            error = ""
                            statusNote = ""
                            mode = if (mode == "login") "forgot" else "login"
                        },
                        modifier = Modifier.align(Alignment.CenterHorizontally)
                    ) {
                        Text(
                            if (mode == "login") "Forgot password?" else "Back to Sign In",
                            color = PurvajColors.Bronze,
                            fontWeight = FontWeight.SemiBold
                        )
                    }
                }

                Spacer(Modifier.height(4.dp))
                TextButton(
                    onClick = { showServerSettings = !showServerSettings },
                    modifier = Modifier.align(Alignment.CenterHorizontally)
                ) {
                    Text(
                        if (showServerSettings) "Hide server settings" else "Server settings",
                        fontSize = 11.5.sp,
                        color = PurvajColors.Muted
                    )
                }
            }
        }
    }
}
