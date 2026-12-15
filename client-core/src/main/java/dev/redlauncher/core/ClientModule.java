package dev.redlauncher.core;

import java.util.List;

public interface ClientModule {
    String id();

    String name();

    ModuleCategory category();

    default String description() {
        return "";
    }

    default List<ModuleSetting> settings() {
        return List.of();
    }

    default void onEnable() {
    }

    default void onDisable() {
    }
}
