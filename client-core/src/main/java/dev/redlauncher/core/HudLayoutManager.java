package dev.redlauncher.core;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Objects;
import java.util.regex.Pattern;

public final class HudLayoutManager {
    private static final Pattern ELEMENT_ID = Pattern.compile("[a-z0-9][a-z0-9._-]{0,63}");

    private final ConfigManager config;
    private final LinkedHashMap<String, HudLayout> layouts = new LinkedHashMap<>();
    private final LinkedHashMap<String, HudLayout> defaults = new LinkedHashMap<>();

    public HudLayoutManager(ConfigManager config) {
        this.config = Objects.requireNonNull(config, "config");
    }

    public synchronized HudLayout register(String elementId, HudLayout defaults) {
        String id = validateId(elementId);
        Objects.requireNonNull(defaults, "defaults");
        this.defaults.putIfAbsent(id, defaults);
        HudLayout existing = layouts.get(id);
        if (existing != null) {
            return existing;
        }

        String saved = config.get(configKey(id), null);
        HudLayout layout = saved == null ? defaults : HudLayout.fromConfigValue(saved);
        layouts.put(id, layout);
        return layout;
    }

    public synchronized HudLayout get(String elementId) {
        String id = validateId(elementId);
        HudLayout layout = layouts.get(id);
        if (layout == null) {
            throw new IllegalArgumentException("Unknown HUD element: " + id);
        }
        return layout;
    }

    public synchronized HudLayout update(String elementId, HudLayout layout) {
        String id = validateId(elementId);
        Objects.requireNonNull(layout, "layout");
        if (!layouts.containsKey(id)) {
            throw new IllegalArgumentException("Unknown HUD element: " + id);
        }
        config.set(configKey(id), layout.toConfigValue());
        layouts.put(id, layout);
        return layout;
    }

    public synchronized void updateAll(Map<String, HudLayout> updatedLayouts) {
        Objects.requireNonNull(updatedLayouts, "updatedLayouts");
        Map<String, HudLayout> next = new LinkedHashMap<>(layouts);
        updatedLayouts.forEach((elementId, layout) -> {
            String id = validateId(elementId);
            if (!layouts.containsKey(id)) {
                throw new IllegalArgumentException("Unknown HUD element: " + id);
            }
            next.put(id, Objects.requireNonNull(layout, "layout"));
        });
        Map<String, String> persisted = new LinkedHashMap<>();
        next.forEach((id, layout) -> persisted.put(configKey(id), layout.toConfigValue()));
        config.replacePrefix("hud.layout.", persisted);
        layouts.clear();
        layouts.putAll(next);
    }

    public synchronized HudLayout reset(String elementId) {
        String id = validateId(elementId);
        HudLayout defaultsForElement = defaults.get(id);
        if (defaultsForElement == null) {
            throw new IllegalArgumentException("Unknown HUD element: " + id);
        }
        return update(id, defaultsForElement);
    }

    public synchronized void resetAll() {
        updateAll(defaults);
    }

    public synchronized void reloadFromConfig() {
        Map<String, HudLayout> restored = new LinkedHashMap<>();
        defaults.forEach((id, layout) -> {
            String saved = config.get(configKey(id), null);
            restored.put(id, saved == null ? layout : HudLayout.fromConfigValue(saved));
        });
        layouts.clear();
        layouts.putAll(restored);
    }

    public synchronized HudLayout move(String elementId, float x, float y, float viewportWidth, float viewportHeight) {
        return update(elementId, get(elementId).moveTo(x, y, viewportWidth, viewportHeight));
    }

    public synchronized Map<String, HudLayout> layouts() {
        return Map.copyOf(layouts);
    }

    private static String configKey(String id) {
        return "hud.layout." + id;
    }

    private static String validateId(String id) {
        if (id == null || !ELEMENT_ID.matcher(id).matches()) {
            throw new IllegalArgumentException("Invalid HUD element id: " + id);
        }
        return id;
    }
}
