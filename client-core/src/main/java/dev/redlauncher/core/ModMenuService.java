package dev.redlauncher.core;

import java.util.List;
import java.util.Locale;
import java.util.Objects;

public final class ModMenuService {
    private static final String FAVORITE_PREFIX = "module.favorite.";

    private final ModuleManager modules;
    private final ConfigManager config;

    public ModMenuService(ModuleManager modules, ConfigManager config) {
        this.modules = Objects.requireNonNull(modules, "modules");
        this.config = Objects.requireNonNull(config, "config");
    }

    public List<ModuleCard> search(String query, ModuleCategory category, boolean favoritesOnly, boolean enabledOnly) {
        String normalizedQuery = query == null ? "" : query.trim().toLowerCase(Locale.ROOT);
        return modules.list().stream()
                .filter(module -> category == null || module.category() == category)
                .filter(module -> normalizedQuery.isEmpty()
                        || contains(module.id(), normalizedQuery)
                        || contains(module.name(), normalizedQuery)
                        || contains(module.description(), normalizedQuery))
                .map(module -> new ModuleCard(module, isFavorite(module.id())))
                .filter(card -> !favoritesOnly || card.favorite())
                .filter(card -> !enabledOnly || card.module().enabled())
                .toList();
    }

    public boolean isFavorite(String moduleId) {
        requireRegistered(moduleId);
        return config.getBoolean(FAVORITE_PREFIX + moduleId, false);
    }

    public void setFavorite(String moduleId, boolean favorite) {
        requireRegistered(moduleId);
        config.setBoolean(FAVORITE_PREFIX + moduleId, favorite);
    }

    public boolean toggleFavorite(String moduleId) {
        boolean favorite = !isFavorite(moduleId);
        setFavorite(moduleId, favorite);
        return favorite;
    }

    private void requireRegistered(String moduleId) {
        if (!modules.isRegistered(moduleId)) {
            throw new IllegalArgumentException("Unknown module: " + moduleId);
        }
    }

    private static boolean contains(String value, String query) {
        return value.toLowerCase(Locale.ROOT).contains(query);
    }

    public record ModuleCard(ModuleManager.ModuleState module, boolean favorite) {
    }
}
