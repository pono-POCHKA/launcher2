package dev.redlauncher.core;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.TreeSet;
import java.util.regex.Pattern;

public final class HudPresetManager {
    private static final String PREFIX = "hud.preset.";
    private static final Pattern PRESET_ID = Pattern.compile("[a-z0-9][a-z0-9._-]{0,47}");

    private final ConfigManager config;
    private final HudLayoutManager layouts;

    public HudPresetManager(ConfigManager config, HudLayoutManager layouts) {
        this.config = Objects.requireNonNull(config, "config");
        this.layouts = Objects.requireNonNull(layouts, "layouts");
    }

    public synchronized HudPreset save(String id, String name) {
        String validId = validateId(id);
        String cleanName = Objects.requireNonNull(name, "name").trim();
        if (cleanName.isEmpty() || cleanName.length() > 48) {
            throw new IllegalArgumentException("HUD preset name must contain 1-48 characters");
        }
        String prefix = presetPrefix(validId);
        Map<String, String> values = new LinkedHashMap<>();
        values.put(prefix + "name", cleanName);
        layouts.layouts().forEach((elementId, layout) ->
                values.put(prefix + "layout." + elementId, layout.toConfigValue()));
        config.replacePrefix(prefix, values);
        return new HudPreset(validId, cleanName, layouts.layouts());
    }

    public synchronized List<HudPreset> list() {
        Set<String> ids = new TreeSet<>();
        config.keysWithPrefix(PREFIX).forEach(key -> {
            String suffix = key.substring(PREFIX.length());
            int separator = suffix.indexOf('.');
            if (separator > 0) {
                ids.add(suffix.substring(0, separator));
            }
        });
        List<HudPreset> presets = new ArrayList<>();
        for (String id : ids) {
            String prefix = presetPrefix(id);
            String name = config.get(prefix + "name", null);
            if (name == null) {
                continue;
            }
            Map<String, HudLayout> presetLayouts = new LinkedHashMap<>();
            config.entriesWithPrefix(prefix + "layout.").forEach((key, value) ->
                    presetLayouts.put(key.substring((prefix + "layout.").length()),
                            HudLayout.fromConfigValue(value)));
            presets.add(new HudPreset(id, name, Map.copyOf(presetLayouts)));
        }
        return List.copyOf(presets);
    }

    public synchronized void apply(String id) {
        HudPreset preset = list().stream()
                .filter(candidate -> candidate.id().equals(validateId(id)))
                .findFirst()
                .orElseThrow(() -> new IllegalArgumentException("Unknown HUD preset: " + id));
        Map<String, HudLayout> applicable = new LinkedHashMap<>();
        preset.layouts().forEach((elementId, layout) -> {
            if (layouts.layouts().containsKey(elementId)) {
                applicable.put(elementId, layout);
            }
        });
        layouts.updateAll(applicable);
    }

    public synchronized void delete(String id) {
        config.replacePrefix(presetPrefix(validateId(id)), Map.of());
    }

    private static String presetPrefix(String id) {
        return PREFIX + id + ".";
    }

    private static String validateId(String id) {
        if (id == null || !PRESET_ID.matcher(id).matches()) {
            throw new IllegalArgumentException("Invalid HUD preset id: " + id);
        }
        return id;
    }

    public record HudPreset(String id, String name, Map<String, HudLayout> layouts) {
        public HudPreset {
            layouts = Map.copyOf(layouts);
        }
    }
}
