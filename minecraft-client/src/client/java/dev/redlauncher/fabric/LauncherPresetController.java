package dev.redlauncher.fabric;

import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import dev.redlauncher.core.ConfigManager;
import dev.redlauncher.core.ModuleCategory;
import dev.redlauncher.core.ModuleManager;
import net.minecraft.client.Minecraft;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.EnumSet;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

final class LauncherPresetController {
    private static final Logger LOGGER = LoggerFactory.getLogger("RED LAUNCHER");
    private static final String GRAPHICS_PRESET_KEY = "module.performance.graphics-preset.setting.preset";

    private final ConfigManager config;
    private final ModuleManager modules;
    private final JsonObject serverConfigs;
    private String currentServer = "";
    private Map<String, String> previousValues = Map.of();
    private boolean previousPerformancePresetPresent;
    private String previousPerformancePreset;

    LauncherPresetController(Path gameDirectory, ConfigManager config, ModuleManager modules) {
        this.config = config;
        this.modules = modules;
        JsonObject document = readDocument(gameDirectory.resolve("config").resolve("redlauncher").resolve("launcher-profile.json"));
        this.serverConfigs = document.has("serverConfigs") && document.get("serverConfigs").isJsonObject()
                ? document.getAsJsonObject("serverConfigs")
                : new JsonObject();
        applyConfiguredPreset(readString(document, "preset", "Custom Preset"));
    }

    void tick(Minecraft client) {
        String server = client.getCurrentServer() == null
                ? ""
                : client.getCurrentServer().ip.trim().toLowerCase(Locale.ROOT);
        if (server.equals(currentServer)) {
            return;
        }
        restorePreviousValues();
        currentServer = server;
        String preset = server.isEmpty() ? "" : findServerPreset(server);
        if (!preset.isBlank() && !"Custom Preset".equals(preset)) {
            captureCurrentValues();
            applyConfiguredPreset(preset);
        }
    }

    private void applyConfiguredPreset(String preset) {
        try {
            applyPreset(preset);
        } catch (IllegalArgumentException error) {
            LOGGER.error("Could not apply launcher preset '{}': {}", preset, error.getMessage(), error);
            restorePreviousValues();
        }
    }

    private void captureCurrentValues() {
        Map<String, String> values = new HashMap<>();
        for (ModuleManager.ModuleState module : modules.list()) {
            String key = "module." + module.id() + ".enabled";
            values.put(key, Boolean.toString(config.getBoolean(key, false)));
        }
        previousValues = Map.copyOf(values);
        previousPerformancePresetPresent = config.snapshot().containsKey(GRAPHICS_PRESET_KEY);
        previousPerformancePreset = config.get(GRAPHICS_PRESET_KEY, "custom");
    }

    private void restorePreviousValues() {
        if (previousValues.isEmpty()) {
            return;
        }
        Map<String, String> updates = new HashMap<>(previousValues);
        Set<String> removals = new HashSet<>();
        if (previousPerformancePresetPresent) {
            updates.put(GRAPHICS_PRESET_KEY, previousPerformancePreset);
        } else {
            removals.add(GRAPHICS_PRESET_KEY);
        }
        config.update(updates, removals);
        modules.reloadFromConfig();
        previousValues = Map.of();
    }

    private void applyPreset(String preset) {
        EnumSet<ModuleCategory> categories = switch (preset) {
            case "PvP Preset" -> EnumSet.of(ModuleCategory.PVP);
            case "Survival Preset" -> EnumSet.of(ModuleCategory.WORLD, ModuleCategory.UTILITY);
            case "SkyBlock Preset" -> EnumSet.of(ModuleCategory.SKYBLOCK);
            case "Performance Preset" -> EnumSet.of(ModuleCategory.PERFORMANCE);
            case "Custom Preset", "" -> null;
            default -> throw new IllegalArgumentException("Unknown launcher preset: " + preset);
        };
        if (categories == null) {
            return;
        }
        Map<String, String> updates = new HashMap<>();
        for (ModuleManager.ModuleState module : modules.list()) {
            boolean enabled = categories.contains(module.category())
                    && !"skyblock.preset".equals(module.id());
            updates.put("module." + module.id() + ".enabled", Boolean.toString(enabled));
        }
        if ("Performance Preset".equals(preset)) {
            updates.put(GRAPHICS_PRESET_KEY, "performance");
        }
        config.update(updates, Set.of());
        modules.reloadFromConfig();
    }

    private String findServerPreset(String server) {
        JsonElement exact = serverConfigs.get(server);
        if (exact == null && server.endsWith(":25565")) {
            exact = serverConfigs.get(server.substring(0, server.length() - 6));
        }
        if (exact == null && !server.contains(":")) {
            exact = serverConfigs.get(server + ":25565");
        }
        if (exact == null || !exact.isJsonObject()) {
            return "";
        }
        JsonElement preset = exact.getAsJsonObject().get("preset");
        return preset != null && preset.isJsonPrimitive() ? preset.getAsString() : "";
    }

    private static JsonObject readDocument(Path path) {
        try {
            if (!Files.exists(path)) {
                return new JsonObject();
            }
            if (!Files.isRegularFile(path) || Files.size(path) > 2 * 1024 * 1024) {
                LOGGER.warn("Ignoring invalid launcher profile file: {}", path);
                return new JsonObject();
            }
            JsonElement parsed = JsonParser.parseString(Files.readString(path));
            if (parsed.isJsonObject()) {
                return parsed.getAsJsonObject();
            }
            LOGGER.warn("Ignoring malformed launcher profile file: {}", path);
            return new JsonObject();
        } catch (IOException | RuntimeException error) {
            LOGGER.warn("Could not read launcher profile file {}: {}", path, error.getMessage());
            return new JsonObject();
        }
    }

    private static String readString(JsonObject document, String key, String fallback) {
        JsonElement value = document.get(key);
        if (value == null) {
            return fallback;
        }
        if (value.isJsonPrimitive() && value.getAsJsonPrimitive().isString()) {
            return value.getAsString();
        }
        LOGGER.warn("Ignoring non-string '{}' value in launcher profile", key);
        return fallback;
    }
}
