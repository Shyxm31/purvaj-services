package com.purvajservices.crm.ui

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.util.Base64
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.io.ByteArrayOutputStream

fun encodePhotoToDataUri(context: Context, uri: Uri, maxDim: Int = 220): String? {
    return try {
        val rawBytes = context.contentResolver.openInputStream(uri)?.use { it.readBytes() } ?: return null
        val decoded = BitmapFactory.decodeByteArray(rawBytes, 0, rawBytes.size) ?: return null
        val w = decoded.width
        val h = decoded.height
        val scale = minOf(1f, maxDim.toFloat() / maxOf(w, h).toFloat())
        val targetW = maxOf(1, (w * scale).toInt())
        val targetH = maxOf(1, (h * scale).toInt())
        val resized = if (scale < 1f) Bitmap.createScaledBitmap(decoded, targetW, targetH, true) else decoded

        val out = ByteArrayOutputStream()
        resized.compress(Bitmap.CompressFormat.JPEG, 72, out)
        val b64 = Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
        "data:image/jpeg;base64,$b64"
    } catch (_: Exception) {
        null
    }
}

fun decodeDataUriBitmap(dataUri: String): Bitmap? {
    if (!dataUri.startsWith("data:image/")) return null
    val idx = dataUri.indexOf("base64,")
    if (idx == -1) return null
    return try {
        val bytes = Base64.decode(dataUri.substring(idx + 7), Base64.DEFAULT)
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
    } catch (_: Exception) {
        null
    }
}

private fun initialsOf(name: String): String {
    val parts = name.trim().split(Regex("\\s+")).filter { it.isNotBlank() }
    return when {
        parts.isEmpty() -> "?"
        parts.size == 1 -> parts[0].take(2).uppercase()
        else -> "${parts.first().first()}${parts.last().first()}".uppercase()
    }
}

@Composable
fun WorkerAvatar(
    name: String,
    photoData: String,
    size: Dp = 44.dp,
    borderColor: Color = Color.Transparent
) {
    val bitmap = remember(photoData) {
        if (photoData.isNotBlank()) decodeDataUriBitmap(photoData) else null
    }
    val mod = Modifier
        .size(size)
        .clip(CircleShape)
        .background(Color(0x1F9E6327))
        .let { if (borderColor != Color.Transparent) it.border(2.dp, borderColor, CircleShape) else it }

    if (bitmap != null) {
        Image(
            bitmap = bitmap.asImageBitmap(),
            contentDescription = name,
            contentScale = ContentScale.Crop,
            modifier = mod
        )
    } else {
        Box(modifier = mod, contentAlignment = Alignment.Center) {
            Text(
                initialsOf(name),
                color = PurvajColors.Bronze,
                fontWeight = FontWeight.ExtraBold,
                fontSize = (size.value * 0.34f).sp
            )
        }
    }
}
