package com.infinity.launcher

import android.content.Intent
import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.darkColorScheme
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import com.infinity.launcher.ui.HomeScreen

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            MaterialTheme(
                colorScheme = darkColorScheme(
                    primary = Color(0xFF9D6BFF),
                    secondary = Color(0xFF6D3FF0),
                    background = Color(0xFF07060F),
                    surface = Color(0xFF14121F)
                )
            ) {
                Surface(modifier = Modifier.fillMaxSize()) {
                    HomeScreen(
                        onStartGame = { edition, _ ->
                            val pkg = when (edition) {
                                "java" -> "com.mojang.minecraftpe"
                                "bedrock" -> "com.mojang.minecraftpe"
                                "rust" -> "com.funnyfish.rustic"
                                else -> null
                            }
                            if (pkg == null) {
                                Toast.makeText(this, "Unknown edition: $edition", Toast.LENGTH_SHORT).show()
                            } else {
                                try {
                                    val intent = Intent(Intent.ACTION_MAIN).apply {
                                        addCategory(Intent.CATEGORY_LAUNCHER)
                                        setPackage(pkg)
                                    }
                                    if (intent.resolveActivity(packageManager) != null) {
                                        startActivity(intent)
                                    } else {
                                        Toast.makeText(this, "No app found for $pkg", Toast.LENGTH_LONG).show()
                                    }
                                } catch (e: Exception) {
                                    Toast.makeText(this, "Cannot start game from this launcher", Toast.LENGTH_LONG).show()
                                }
                            }
                        }
                    )
                }
            }
        }
    }
}
