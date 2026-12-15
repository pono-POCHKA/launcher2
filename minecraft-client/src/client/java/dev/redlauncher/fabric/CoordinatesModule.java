package dev.redlauncher.fabric;

import dev.redlauncher.core.ClientModule;
import dev.redlauncher.core.ModuleCategory;
import dev.redlauncher.core.ModuleSetting;

import java.util.List;

final class CoordinatesModule implements ClientModule {
    private static final List<ModuleSetting> SETTINGS = List.of(
            ModuleSetting.select("format", "Format", "Choose coordinates or block position.", "xyz",
                    List.of("xyz", "block")),
            ModuleSetting.color("color", "Text color", "Color used for coordinate text.", "#FFFFFF"),
            ModuleSetting.checkbox("background", "Background", "Show a rounded panel behind the text.", true),
            ModuleSetting.select("font", "Font", "Choose the coordinate text face.", "minecraft",
                    List.of("minecraft", "pixel"))
    );

    @Override
    public String id() {
        return "hud.coordinates";
    }

    @Override
    public String name() {
        return "Coordinates";
    }

    @Override
    public String description() {
        return "Displays the current player position on the HUD.";
    }

    @Override
    public ModuleCategory category() {
        return ModuleCategory.HUD;
    }

    @Override
    public List<ModuleSetting> settings() {
        return SETTINGS;
    }
}
