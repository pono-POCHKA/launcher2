package dev.redlauncher.fabric;

import net.fabricmc.loader.api.FabricLoader;

import java.nio.file.Path;

final class FabricConfigDirectory {
    private FabricConfigDirectory() {
    }

    static Path get() {
        return FabricLoader.getInstance().getConfigDir().resolve("redlauncher");
    }
}
