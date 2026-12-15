package dev.redlauncher.core;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.HashSet;
import java.util.Set;
import java.util.regex.Pattern;

public final class ModuleManager {
    private static final Pattern MODULE_ID = Pattern.compile("[a-z0-9][a-z0-9._-]{0,63}");

    private final EventBus eventBus;
    private final ConfigManager config;
    private final LinkedHashMap<String, Entry> modules = new LinkedHashMap<>();

    public ModuleManager(EventBus eventBus, ConfigManager config) {
        this.eventBus = Objects.requireNonNull(eventBus, "eventBus");
        this.config = Objects.requireNonNull(config, "config");
    }

    public synchronized void register(ClientModule module) {
        Objects.requireNonNull(module, "module");
        String id = validateId(module.id());
        Objects.requireNonNull(module.name(), "module.name");
        Objects.requireNonNull(module.category(), "module.category");
        if (modules.containsKey(id)) {
            throw new IllegalArgumentException("Module already registered: " + id);
        }
        Set<String> settingIds = new HashSet<>();
        for (ModuleSetting setting : module.settings()) {
            Objects.requireNonNull(setting, "module setting");
            if (!settingIds.add(setting.id())) {
                throw new IllegalArgumentException("Duplicate setting in module " + id + ": " + setting.id());
            }
            setting.validate(config.get(settingKey(id, setting.id()), setting.defaultValue()));
        }

        Entry entry = new Entry(module);
        modules.put(id, entry);
        try {
            if (config.getBoolean(moduleKey(id), false)) {
                module.onEnable();
                entry.enabled = true;
            }
        } catch (RuntimeException error) {
            modules.remove(id);
            throw error;
        }
    }

    public synchronized boolean isRegistered(String id) {
        return modules.containsKey(validateId(id));
    }

    public synchronized boolean isEnabled(String id) {
        return requireEntry(id).enabled;
    }

    public synchronized boolean toggle(String id) {
        Entry entry = requireEntry(id);
        return setEnabled(id, !entry.enabled);
    }

    public synchronized boolean setEnabled(String id, boolean enabled) {
        String validId = validateId(id);
        Entry entry = modules.get(validId);
        if (entry == null) {
            throw new IllegalArgumentException("Unknown module: " + validId);
        }
        if (entry.enabled == enabled) {
            return false;
        }

        if (enabled) {
            entry.module.onEnable();
        } else {
            entry.module.onDisable();
        }

        entry.enabled = enabled;
        try {
            config.setBoolean(moduleKey(validId), enabled);
        } catch (RuntimeException error) {
            entry.enabled = !enabled;
            try {
                if (enabled) {
                    entry.module.onDisable();
                } else {
                    entry.module.onEnable();
                }
            } catch (RuntimeException rollbackError) {
                error.addSuppressed(rollbackError);
            }
            throw error;
        }

        eventBus.publish(new ModuleStateChanged(validId, enabled));
        return true;
    }

    public synchronized List<ModuleState> list() {
        List<ModuleState> result = new ArrayList<>(modules.size());
        modules.forEach((id, entry) -> {
            List<SettingState> settings = entry.module.settings().stream().map(setting -> {
                String value = setting.validate(config.get(settingKey(id, setting.id()), setting.defaultValue()));
                return new SettingState(setting, value);
            }).toList();
            result.add(new ModuleState(
                    id,
                    entry.module.name(),
                    entry.module.description(),
                    entry.module.category(),
                    entry.enabled,
                    settings
            ));
        });
        return List.copyOf(result);
    }

    public synchronized void setSetting(String moduleId, String settingId, String value) {
        String validId = validateId(moduleId);
        Entry entry = requireEntry(validId);
        ModuleSetting setting = entry.module.settings().stream()
                .filter(candidate -> candidate.id().equals(settingId))
                .findFirst()
                .orElseThrow(() -> new IllegalArgumentException("Unknown setting: " + settingId));
        String validValue = setting.validate(value);
        String key = settingKey(validId, settingId);
        if (validValue.equals(config.get(key, setting.defaultValue()))) {
            return;
        }
        config.set(key, validValue);
        eventBus.publish(new ModuleSettingChanged(validId, settingId, validValue));
    }

    public synchronized void reloadFromConfig() {
        List<Entry> changed = new ArrayList<>();
        for (Map.Entry<String, Entry> item : modules.entrySet()) {
            String id = item.getKey();
            Entry entry = item.getValue();
            for (ModuleSetting setting : entry.module.settings()) {
                setting.validate(config.get(settingKey(id, setting.id()), setting.defaultValue()));
            }
        }
        try {
            for (Map.Entry<String, Entry> item : modules.entrySet()) {
                boolean target = config.getBoolean(moduleKey(item.getKey()), false);
                Entry entry = item.getValue();
                if (entry.enabled == target) {
                    continue;
                }
                if (target) {
                    entry.module.onEnable();
                } else {
                    entry.module.onDisable();
                }
                entry.enabled = target;
                changed.add(entry);
            }
        } catch (RuntimeException error) {
            for (int index = changed.size() - 1; index >= 0; index--) {
                Entry entry = changed.get(index);
                try {
                    if (entry.enabled) {
                        entry.module.onDisable();
                    } else {
                        entry.module.onEnable();
                    }
                    entry.enabled = !entry.enabled;
                } catch (RuntimeException rollbackError) {
                    error.addSuppressed(rollbackError);
                }
            }
            throw error;
        }
        for (Entry entry : changed) {
            eventBus.publish(new ModuleStateChanged(entry.module.id(), entry.enabled));
        }
    }

    private Entry requireEntry(String id) {
        String validId = validateId(id);
        Entry entry = modules.get(validId);
        if (entry == null) {
            throw new IllegalArgumentException("Unknown module: " + validId);
        }
        return entry;
    }

    private static String moduleKey(String id) {
        return "module." + id + ".enabled";
    }

    private static String settingKey(String moduleId, String settingId) {
        return "module." + moduleId + ".setting." + settingId;
    }

    static String validateId(String id) {
        if (id == null || !MODULE_ID.matcher(id).matches()) {
            throw new IllegalArgumentException("Invalid module id: " + id);
        }
        return id;
    }

    private static final class Entry {
        private final ClientModule module;
        private boolean enabled;

        private Entry(ClientModule module) {
            this.module = module;
        }
    }

    public record ModuleState(String id, String name, String description, ModuleCategory category,
                              boolean enabled, List<SettingState> settings) {
    }

    public record ModuleStateChanged(String moduleId, boolean enabled) {
    }

    public record SettingState(ModuleSetting definition, String value) {
    }

    public record ModuleSettingChanged(String moduleId, String settingId, String value) {
    }
}
