package dev.redlauncher.core;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Objects;

public final class KeybindManager {
    private static final String CONFIG_PREFIX = "keybind.";

    private final ModuleManager modules;
    private final ConfigManager config;
    private final LinkedHashMap<String, Keybind> bindings = new LinkedHashMap<>();

    public KeybindManager(ModuleManager modules, ConfigManager config) {
        this.modules = Objects.requireNonNull(modules, "modules");
        this.config = Objects.requireNonNull(config, "config");
        reloadFromConfig();
    }

    public synchronized void reloadFromConfig() {
        LinkedHashMap<String, Keybind> restored = new LinkedHashMap<>();
        config.entriesWithPrefix(CONFIG_PREFIX).forEach((key, value) -> {
            String moduleId = key.substring(CONFIG_PREFIX.length());
            ModuleManager.validateId(moduleId);
            Keybind keybind = Keybind.parse(value);
            if (restored.containsValue(keybind)) {
                throw new IllegalStateException("Duplicate saved keybind: " + keybind);
            }
            restored.put(moduleId, keybind);
        });
        bindings.clear();
        bindings.putAll(restored);
    }

    public synchronized void bind(String moduleId, Keybind keybind) {
        String id = ModuleManager.validateId(moduleId);
        Objects.requireNonNull(keybind, "keybind");
        if (!modules.isRegistered(id)) {
            throw new IllegalArgumentException("Cannot bind an unregistered module: " + id);
        }
        for (Map.Entry<String, Keybind> binding : bindings.entrySet()) {
            if (!binding.getKey().equals(id) && binding.getValue().equals(keybind)) {
                throw new IllegalArgumentException("Keybind is already assigned to " + binding.getKey());
            }
        }

        config.set(CONFIG_PREFIX + id, keybind.serialize());
        bindings.put(id, keybind);
    }

    public synchronized void unbind(String moduleId) {
        String id = ModuleManager.validateId(moduleId);
        config.remove(CONFIG_PREFIX + id);
        bindings.remove(id);
    }

    public synchronized boolean onKeyPressed(int keyCode, int modifiers) {
        Keybind pressed = new Keybind(keyCode, modifiers);
        for (Map.Entry<String, Keybind> binding : bindings.entrySet()) {
            if (binding.getValue().equals(pressed) && modules.isRegistered(binding.getKey())) {
                modules.toggle(binding.getKey());
                return true;
            }
        }
        return false;
    }

    public synchronized Map<String, Keybind> bindings() {
        return Map.copyOf(bindings);
    }

    public record Keybind(int keyCode, int modifiers) {
        public Keybind {
            if (keyCode <= 0) {
                throw new IllegalArgumentException("Key code must be positive");
            }
            if ((modifiers & ~7) != 0) {
                throw new IllegalArgumentException("Unsupported modifier flags: " + modifiers);
            }
        }

        private String serialize() {
            return keyCode + ":" + modifiers;
        }

        private static Keybind parse(String value) {
            String[] parts = value.split(":", -1);
            if (parts.length != 2) {
                throw new IllegalStateException("Invalid saved keybind: " + value);
            }
            try {
                return new Keybind(Integer.parseInt(parts[0]), Integer.parseInt(parts[1]));
            } catch (NumberFormatException error) {
                throw new IllegalStateException("Invalid saved keybind: " + value, error);
            }
        }
    }
}
