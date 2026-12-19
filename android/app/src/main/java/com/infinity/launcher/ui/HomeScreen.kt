package com.infinity.launcher.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExposedDropdownMenuBox
import androidx.compose.material3.ExposedDropdownMenuDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Slider
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp

data class EditionOption(
    val id: String,
    val label: String,
    val desc: String
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HomeScreen(onStartGame: (edition: String, version: String) -> Unit) {
    var selectedEdition by remember { mutableStateOf("java") }
    var selectedVersion by remember { mutableStateOf("1.21.4") }
    var versionMenuOpen by remember { mutableStateOf(false) }
    var memoryGb by remember { mutableIntStateOf(4) }
    var showStart by remember { mutableStateOf(false) }

    val editions = listOf(
        EditionOption("java", "Java Edition", "Minecraft Java Edition with Fabric, Quilt or Forge."),
        EditionOption("bedrock", "Bedrock Edition", "Minecraft Bedrock Edition from the Microsoft Store."),
        EditionOption("rust", "Rust Edition", "Separate Rust client. Needs a modern device.")
    )

    val javaVersions = listOf("1.21.4", "1.21.1", "1.20.6", "1.20.1", "1.19.4", "1.18.2", "1.16.5")

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(16.dp),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Text(
            text = "INFINITY LAUNCHER",
            style = MaterialTheme.typography.headlineSmall,
            modifier = Modifier.padding(bottom = 4.dp)
        )
        Text(
            text = "Android",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(bottom = 24.dp)
        )

        Card(modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp)) {
                Text(
                    text = "Edition",
                    style = MaterialTheme.typography.labelMedium,
                    modifier = Modifier.padding(bottom = 8.dp)
                )
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    editions.forEach { opt ->
                        FilterChip(
                            selected = selectedEdition == opt.id,
                            onClick = { selectedEdition = opt.id },
                            label = { Text(opt.label) }
                        )
                    }
                }

                if (selectedEdition == "java") {
                    Text(
                        text = "Game version",
                        style = MaterialTheme.typography.labelMedium,
                        modifier = Modifier.padding(top = 16.dp, bottom = 8.dp)
                    )
                    ExposedDropdownMenuBox(
                        expanded = versionMenuOpen,
                        onExpandedChange = { versionMenuOpen = !versionMenuOpen }
                    ) {
                        OutlinedTextField(
                            value = selectedVersion,
                            onValueChange = {},
                            readOnly = true,
                            trailingIcon = {
                                ExposedDropdownMenuDefaults.TrailingIcon(expanded = versionMenuOpen)
                            },
                            modifier = Modifier
                                .fillMaxWidth()
                                .menuAnchor()
                        )
                        ExposedDropdownMenu(
                            expanded = versionMenuOpen,
                            onDismissRequest = { versionMenuOpen = false }
                        ) {
                            javaVersions.forEach { version ->
                                DropdownMenuItem(
                                    text = { Text(version) },
                                    onClick = {
                                        selectedVersion = version
                                        versionMenuOpen = false
                                    }
                                )
                            }
                        }
                    }
                }

                Text(
                    text = "Memory",
                    style = MaterialTheme.typography.labelMedium,
                    modifier = Modifier.padding(top = 16.dp, bottom = 8.dp)
                )
                Slider(
                    value = memoryGb.toFloat(),
                    onValueChange = { memoryGb = it.toInt() },
                    valueRange = 2f..16f,
                    steps = 13
                )
                Text(
                    text = "$memoryGb GB",
                    style = MaterialTheme.typography.bodyMedium,
                    modifier = Modifier.padding(top = 4.dp)
                )
            }
        }

        Spacer(modifier = Modifier.weight(1f))

        Button(
            onClick = {
                showStart = true
                onStartGame(selectedEdition, selectedVersion)
            },
            modifier = Modifier.fillMaxWidth()
        ) {
            Text("Start")
        }

        if (showStart) {
            Text(
                text = "Starting $selectedEdition $selectedVersion with $memoryGb GB",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 8.dp),
                textAlign = TextAlign.Center
            )
        }
    }
}
