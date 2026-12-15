package dev.redlauncher.fabric;

import dev.redlauncher.core.ConfigManager;
import dev.redlauncher.core.EventBus;
import dev.redlauncher.core.ModuleManager;

import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;

final class SkyBlockPresetController {
    private static final String SNAPSHOT_PREFIX = "skyblock.preset.previous.";
    private static final String ACTIVE_KEY = "skyblock.preset.snapshot.active";
    private static final Set<String> PRESET_MODULES = Set.of(
            "skyblock.hud",
            "skyblock.inventory-search",
            "skyblock.enchantment-display",
            "skyblock.potion-counter",
            "skyblock.storage-preview",
            "skyblock.spirit-leap-overlay",
            "skyblock.statistics"
    );

    private final ConfigManager config;
    private final ModuleManager modules;

    SkyBlockPresetController(EventBus events, ConfigManager config, ModuleManager modules) {
        this.config = config;
        this.modules = modules;
        events.subscribe(ClientTickEvent.class, ignored -> tick());
    }

    private void tick() {
        boolean enabled = modules.isEnabled("skyblock.preset");
        boolean hasSnapshot = config.getBoolean(ACTIVE_KEY, false);
        if (enabled && !hasSnapshot) {
            Map<String, String> saved = new HashMap<>();
            for (String id : PRESET_MODULES) {
                saved.put(SNAPSHOT_PREFIX + id, Boolean.toString(modules.isEnabled(id)));
            }
            saved.put(ACTIVE_KEY, "true");
            config.update(saved, Set.of());
            for (String id : PRESET_MODULES) {
                modules.setEnabled(id, true);
            }
        } else if (!enabled && hasSnapshot) {
            Map<String, String> saved = config.entriesWithPrefix(SNAPSHOT_PREFIX);
            for (String id : PRESET_MODULES) {
                String value = saved.get(SNAPSHOT_PREFIX + id);
                if (value == null) {
                    throw new IllegalStateException("Missing saved SkyBlock preset state for " + id);
                }
                modules.setEnabled(id, Boolean.parseBoolean(value));
            }
            Set<String> removals = new HashSet<>(config.keysWithPrefix(SNAPSHOT_PREFIX));
            removals.add(ACTIVE_KEY);
            config.update(Map.of(), removals);
        }
    }
}
