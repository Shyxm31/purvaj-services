package com.purvajservices.crm.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.purvajservices.crm.UserProfile

@Composable
fun SettingsScreen(
    user: UserProfile,
    serverUrl: String,
    onSignOut: () -> Unit
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(PurvajColors.Background)
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Text("Settings", fontSize = 21.sp, fontWeight = FontWeight.ExtraBold)

        Surface(shape = RoundedCornerShape(16.dp), color = Color.White, modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text("OWNER PROFILE", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = PurvajColors.Muted)
                Text(user.fullName, fontSize = 18.sp, fontWeight = FontWeight.Bold)
                Text(user.email, fontSize = 13.sp, color = PurvajColors.Muted)
            }
        }

        Surface(shape = RoundedCornerShape(16.dp), color = Color.White, modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("CONNECTION STATUS", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = PurvajColors.Muted)
                Text(
                    if (serverUrl.contains(".supabase.co", ignoreCase = true)) "Connected • Purvaj Cloud Database" else serverUrl,
                    fontSize = 13.5.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = PurvajColors.Ok
                )
            }
        }

        Button(
            onClick = onSignOut,
            colors = ButtonDefaults.buttonColors(
                containerColor = PurvajColors.DangerBg,
                contentColor = PurvajColors.Danger
            ),
            shape = RoundedCornerShape(999.dp),
            modifier = Modifier.fillMaxWidth().height(48.dp)
        ) {
            Text("Sign Out", fontWeight = FontWeight.Bold)
        }
    }
}
