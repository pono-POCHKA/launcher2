package dev.redlauncher.core;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.concurrent.atomic.AtomicInteger;

public final class CoreTest {
    private CoreTest() {
    }

    public static void main(String[] args) throws Exception {
        testEventBus();
        testConfigProfiles();
        testModulesAndKeybinds();
        testHudLayouts();
        System.out.println("RED LAUNCHER client core tests passed");
    }

    private static void testEventBus() {
        EventBus bus = new EventBus();
        AtomicInteger received = new AtomicInteger();
        EventBus.Subscription subscription = bus.subscribe(String.class, ignored -> received.incrementAndGet());
        bus.publish("first");
        subscription.close();
        bus.publish("second");
        check(received.get() == 1, "Event subscription must stop after close");
    }

    private static void testConfigProfiles() throws IOException {
        Path root = Files.createTempDirectory("red-launcher-core-config-");
        try {
            ConfigManager first = new ConfigManager(root, "1.21.1-fabric");
            first.set("launcher.test", "saved");
            first.setBoolean("launcher.enabled", true);

            ConfigManager loaded = new ConfigManager(root, "1.21.1-fabric");
            check("saved".equals(loaded.get("launcher.test", null)), "Config value must survive reload");
            check(loaded.getBoolean("launcher.enabled", false), "Boolean config must survive reload");
            check("fallback".equals(loaded.get("missing", "fallback")), "Missing config must use its explicit fallback");

            ConfigManager separateProfile = new ConfigManager(root, "1.21.1-neoforge");
            check(separateProfile.get("launcher.test", null) == null, "Profiles must be isolated");
            expectThrows(IllegalArgumentException.class, () -> new ConfigManager(root, "..\\outside"));
        } finally {
            deleteTree(root);
        }
    }

    private static void testModulesAndKeybinds() throws IOException {
        Path root = Files.createTempDirectory("red-launcher-core-modules-");
        try {
            ConfigManager config = new ConfigManager(root, "test");
            EventBus bus = new EventBus();
            ModuleManager modules = new ModuleManager(bus, config);
            AtomicInteger enabled = new AtomicInteger();
            AtomicInteger disabled = new AtomicInteger();
            ClientModule coordinates = new ClientModule() {
                @Override
                public String id() {
                    return "hud.coordinates";
                }

                @Override
                public String name() {
                    return "Coordinates";
                }

                @Override
                public ModuleCategory category() {
                    return ModuleCategory.HUD;
                }

                @Override
                public String description() {
                    return "Shows live player coordinates.";
                }

                @Override
                public java.util.List<ModuleSetting> settings() {
                    return java.util.List.of(
                            ModuleSetting.checkbox("background", "Background", "Draw a panel behind the text.", true),
                            ModuleSetting.slider("scale", "Scale", "HUD element scale.", 1, 0.5, 2, 0.1),
                            ModuleSetting.select("format", "Format", "Coordinate format.", "xyz",
                                    java.util.List.of("xyz", "block")),
                            ModuleSetting.color("color", "Text color", "HUD text color.", "#FFFFFF")
                    );
                }

                @Override
                public void onEnable() {
                    enabled.incrementAndGet();
                }

                @Override
                public void onDisable() {
                    disabled.incrementAndGet();
                }
            };
            config.set("module.hud.coordinates.setting.scale", "3");
            expectThrows(IllegalArgumentException.class,
                    () -> new ModuleManager(bus, config).register(coordinates));
            config.remove("module.hud.coordinates.setting.scale");
            modules.register(coordinates);

            AtomicInteger stateEvents = new AtomicInteger();
            bus.subscribe(ModuleManager.ModuleStateChanged.class, ignored -> stateEvents.incrementAndGet());
            KeybindManager keybinds = new KeybindManager(modules, config);
            keybinds.bind("hud.coordinates", new KeybindManager.Keybind(45, 2));
            check(keybinds.onKeyPressed(45, 2), "Bound key must be handled");
            check(modules.isEnabled("hud.coordinates"), "Keybind must enable its module");
            check(!keybinds.onKeyPressed(45, 0), "Modifier mismatch must not toggle the module");
            check(enabled.get() == 1 && disabled.get() == 0, "Enable lifecycle must run exactly once");
            check(stateEvents.get() == 1, "Module state change must publish an event");
            ModuleManager modulesFromConfig = modules;
            ModMenuService menu = new ModMenuService(modulesFromConfig, config);
            check(menu.search("live player", ModuleCategory.HUD, false, false).size() == 1,
                    "Module search must include descriptions");
            check(menu.search("", ModuleCategory.PVP, false, false).isEmpty(),
                    "Category filters must exclude other categories");
            menu.setFavorite("hud.coordinates", true);
            check(menu.search("", null, true, true).size() == 1,
                    "Favorite and enabled filters must work together");
            modules.setSetting("hud.coordinates", "scale", "1.5");
            expectThrows(IllegalArgumentException.class,
                    () -> modules.setSetting("hud.coordinates", "scale", "3"));
            expectThrows(IllegalArgumentException.class,
                    () -> keybinds.bind("unknown.module", new KeybindManager.Keybind(46, 0)));
            expectThrows(IllegalArgumentException.class,
                    () -> new KeybindManager.Keybind(0, 0));

            ConfigManager reloadedConfig = new ConfigManager(root, "test");
            check(reloadedConfig.getBoolean("module.hud.coordinates.enabled", false),
                    "Module state must persist");
            check("45:2".equals(reloadedConfig.get("keybind.hud.coordinates", null)),
                    "Keybind must persist");
            check("1.5".equals(reloadedConfig.get("module.hud.coordinates.setting.scale", null)),
                    "Module setting must persist");
            config.set("keybind.hud.coordinates", "46:0");
            keybinds.reloadFromConfig();
            check(new KeybindManager.Keybind(46, 0).equals(keybinds.bindings().get("hud.coordinates")),
                    "Keybind reload must apply imported values");
            config.setBoolean("module.hud.coordinates.enabled", false);
            modules.reloadFromConfig();
            check(!modules.isEnabled("hud.coordinates") && disabled.get() == 1,
                    "Module reload must apply imported enabled state and lifecycle");
            config.setBoolean("module.hud.coordinates.enabled", true);
            modules.reloadFromConfig();
            check(modules.isEnabled("hud.coordinates") && enabled.get() == 2,
                    "Module reload must re-enable modules from imported config");
            modules.setEnabled("hud.coordinates", false);
            check(disabled.get() == 2, "Disable lifecycle must run exactly once");
        } finally {
            deleteTree(root);
        }
    }

    private static void testHudLayouts() throws IOException {
        Path root = Files.createTempDirectory("red-launcher-core-hud-");
        try {
            ConfigManager config = new ConfigManager(root, "test");
            HudLayoutManager hud = new HudLayoutManager(config);
            HudLayout defaults = new HudLayout(20, 20, 100, 30, 1, 0.8f, 0xCC101010, 6, true);
            hud.register("coordinates", defaults);
            HudLayout moved = hud.move("coordinates", 950, 590, 1000, 620);
            check(moved.x() == 900 && moved.y() == 590, "HUD elements must remain within viewport bounds");
            check(moved.visible(), "Moving an element must preserve its visibility");
            HudPresetManager presets = new HudPresetManager(config, hud);
            presets.save("corner", "Corner layout");
            hud.move("coordinates", 80, 90, 1000, 620);
            presets.apply("corner");
            check(hud.get("coordinates").equals(moved), "Applying a HUD preset must restore saved geometry");
            check(presets.list().size() == 1, "HUD presets must be listed after saving");
            config.set("hud.layout.coordinates", moved.toConfigValue());
            hud.reloadFromConfig();
            check(hud.get("coordinates").equals(moved), "HUD reload must apply imported layout values");
            hud.reset("coordinates");
            check(hud.get("coordinates").equals(defaults), "HUD reset must restore registered defaults");

            HudLayoutManager restored = new HudLayoutManager(new ConfigManager(root, "test"));
            check(defaults.equals(restored.register("coordinates", defaults)), "HUD reset must survive reload");
            expectThrows(IllegalArgumentException.class,
                    () -> new HudLayout(0, 0, 10, 10, Float.NaN, 1, 0, 0, true));
        } finally {
            deleteTree(root);
        }
    }

    private static void check(boolean condition, String message) {
        if (!condition) {
            throw new AssertionError(message);
        }
    }

    private static void expectThrows(Class<? extends Throwable> expectedType, ThrowingRunnable action) {
        try {
            action.run();
        } catch (Throwable error) {
            if (expectedType.isInstance(error)) {
                return;
            }
            throw new AssertionError("Expected " + expectedType.getSimpleName() + " but got " + error, error);
        }
        throw new AssertionError("Expected " + expectedType.getSimpleName());
    }

    private static void deleteTree(Path root) throws IOException {
        try (var paths = Files.walk(root)) {
            for (Path path : paths.sorted((left, right) -> right.compareTo(left)).toList()) {
                Files.deleteIfExists(path);
            }
        }
    }

    @FunctionalInterface
    private interface ThrowingRunnable {
        void run() throws Exception;
    }
}
