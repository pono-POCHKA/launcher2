package dev.redlauncher.fabric;

import dev.redlauncher.core.ConfigManager;
import dev.redlauncher.core.EventBus;
import dev.redlauncher.core.HudLayout;
import dev.redlauncher.core.HudLayoutManager;
import dev.redlauncher.core.HudPresetManager;
import dev.redlauncher.core.KeybindManager;
import dev.redlauncher.core.ModMenuService;
import dev.redlauncher.core.ModuleManager;
import net.fabricmc.api.ClientModInitializer;
import net.fabricmc.fabric.api.client.event.lifecycle.v1.ClientLifecycleEvents;
import net.fabricmc.fabric.api.client.event.lifecycle.v1.ClientTickEvents;
import net.fabricmc.fabric.api.client.rendering.v1.hud.HudElementRegistry;
import net.minecraft.client.Minecraft;
import net.minecraft.resources.Identifier;
import org.lwjgl.glfw.GLFW;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.io.IOException;
import java.nio.file.Path;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;

public final class RedLauncherClient implements ClientModInitializer {
    private static final Logger LOGGER = LoggerFactory.getLogger("RED LAUNCHER");

    static ConfigManager CONFIG;
    static EventBus EVENTS;
    static ModuleManager MODULES;
    static ModMenuService MENU;
    static KeybindManager KEYBINDS;
    static HudLayoutManager HUD_LAYOUTS;
    static HudPresetManager HUD_PRESETS;
    static ClientFeatureRuntime FEATURES;
    static PerformanceRuntime PERFORMANCE;
    static WaypointManager WAYPOINTS;
    static QuickMessageStore QUICK_MESSAGES;
    static WorldFeatureRuntime WORLD;
    static CosmeticsManager COSMETICS;
    static SocialManager SOCIAL;
    static ReplayManager REPLAYS;
    static LauncherPresetController LAUNCHER_PRESETS;

    private final Set<KeybindManager.Keybind> heldBindings = new HashSet<>();
    private boolean rightShiftDown;
    private long clientTick;

    @Override
    public void onInitializeClient() {
        try {
            CONFIG = new ConfigManager(FabricConfigDirectory.get(), "default");
        } catch (IOException error) {
            throw new IllegalStateException("Could not load RED LAUNCHER config", error);
        }
        EVENTS = new EventBus();
        MODULES = new ModuleManager(EVENTS, CONFIG);
        MODULES.register(new CoordinatesModule());
        FeatureCatalog.modules().forEach(MODULES::register);
        LAUNCHER_PRESETS = new LauncherPresetController(
                Minecraft.getInstance().gameDirectory.toPath(), CONFIG, MODULES);
        MENU = new ModMenuService(MODULES, CONFIG);
        KEYBINDS = new KeybindManager(MODULES, CONFIG);
        HUD_LAYOUTS = new HudLayoutManager(CONFIG);
        HUD_LAYOUTS.register("coordinates", new HudLayout(12, 12, 160, 20, 1, 1,
                0xCC101010, 5, true));
        int hudY = 44;
        int worldIndex = 0;
        int utilityIndex = 0;
        int skyBlockIndex = 0;
        int socialIndex = 0;
        for (String id : FeatureCatalog.hudModuleIds()) {
            int height = "performance.fps-graph".equals(id) ? 42 : 18;
            if (id.startsWith("world.")) {
                if ("world.minimap".equals(id)) {
                    HUD_LAYOUTS.register(id, new HudLayout(660, 420, 84, 84, 1, 1,
                            0xCC101010, 3, true));
                } else {
                    HUD_LAYOUTS.register(id, new HudLayout(340, 44 + worldIndex++ * 21, 300, height, 1, 0.9f,
                            0xCC101010, 3, true));
                }
            } else if (id.startsWith("utility.")) {
                HUD_LAYOUTS.register(id, new HudLayout(660, 44 + utilityIndex++ * 21, 280, height, 1, 0.9f,
                        0xCC101010, 3, true));
            } else if (id.startsWith("skyblock.")) {
                HUD_LAYOUTS.register(id, new HudLayout(340, 310 + skyBlockIndex++ * 21, 300, height, 1, 0.9f,
                        0xCC101010, 3, true));
            } else if (id.startsWith("social.")) {
                HUD_LAYOUTS.register(id, new HudLayout(660, 250 + socialIndex++ * 21, 280, height, 1, 0.9f,
                        0xCC101010, 3, true));
            } else {
                HUD_LAYOUTS.register(id, new HudLayout(12, hudY, 300, height, 1, 0.9f,
                        0xCC101010, 3, true));
                hudY += height + 1;
            }
        }
        HUD_PRESETS = new HudPresetManager(CONFIG, HUD_LAYOUTS);
        FEATURES = new ClientFeatureRuntime(EVENTS);
        PERFORMANCE = new PerformanceRuntime();
        WAYPOINTS = new WaypointManager(CONFIG);
        QUICK_MESSAGES = new QuickMessageStore(CONFIG);
        WORLD = new WorldFeatureRuntime(EVENTS, WAYPOINTS, FEATURES, MODULES);
        COSMETICS = new CosmeticsManager(CONFIG, FabricConfigDirectory.get());
        SOCIAL = new SocialManager(EVENTS, CONFIG, MODULES);
        REPLAYS = new ReplayManager(EVENTS, Minecraft.getInstance().gameDirectory.toPath());
        new SkyBlockPresetController(EVENTS, CONFIG, MODULES);

        HudElementRegistry.addLast(Identifier.fromNamespaceAndPath("redlauncher", "coordinates"),
                (graphics, deltaTracker) -> CoordinatesHudRenderer.render(graphics));
        HudElementRegistry.addLast(Identifier.fromNamespaceAndPath("redlauncher", "features"),
                (graphics, deltaTracker) -> FeatureHudRenderer.render(graphics));
        HudElementRegistry.addLast(Identifier.fromNamespaceAndPath("redlauncher", "performance"),
                (graphics, deltaTracker) -> PerformanceHudRenderer.render(graphics));
        HudElementRegistry.addLast(Identifier.fromNamespaceAndPath("redlauncher", "world"),
                (graphics, deltaTracker) -> WorldHudRenderer.render(graphics));
        HudElementRegistry.addLast(Identifier.fromNamespaceAndPath("redlauncher", "social"),
                (graphics, deltaTracker) -> SocialHudRenderer.render(graphics));
        ClientTickEvents.END_CLIENT_TICK.register(client -> {
            LAUNCHER_PRESETS.tick(client);
            FEATURES.tick(client);
            PERFORMANCE.tick(client);
            COSMETICS.loadTextures(client);
            EVENTS.publish(new ClientTickEvent(client, ++clientTick));
            handleKeys(client);
        });
        ClientLifecycleEvents.CLIENT_STOPPING.register(client -> {
            FEATURES.restoreClientOptions();
            PERFORMANCE.restoreClientOptions();
            COSMETICS.releaseTextures(client);
            REPLAYS.shutdown();
        });
        LOGGER.info("RED LAUNCHER client initialized");
    }

    public static void captureMousePress(int button) {
        ClientFeatureRuntime.captureMousePress(button);
    }

    public static void captureAttack(net.minecraft.world.entity.player.Player attacker,
                                     net.minecraft.world.entity.Entity target) {
        ClientFeatureRuntime.captureAttack(attacker, target);
    }

    public static net.minecraft.world.entity.player.PlayerSkin applyLocalCosmetics(
            net.minecraft.client.player.AbstractClientPlayer player,
            net.minecraft.world.entity.player.PlayerSkin original) {
        return COSMETICS == null ? original : COSMETICS.apply(player, original);
    }

    static Path configDirectory() {
        return FabricConfigDirectory.get();
    }

    static void importConfig(Path source) throws IOException {
        Map<String, String> previous = CONFIG.snapshot();
        ProfileConfigIO.importFrom(source, CONFIG);
        try {
            reloadConfigServices();
        } catch (RuntimeException error) {
            try {
                CONFIG.update(previous, CONFIG.snapshot().keySet());
                reloadConfigServices();
            } catch (RuntimeException rollbackError) {
                error.addSuppressed(rollbackError);
            }
            throw error;
        }
    }

    private static void reloadConfigServices() {
        MODULES.reloadFromConfig();
        KEYBINDS.reloadFromConfig();
        HUD_LAYOUTS.reloadFromConfig();
        PERFORMANCE.onConfigReloaded();
    }

    private void handleKeys(Minecraft client) {
        long window = client.getWindow().handle();
        boolean rightShift = GLFW.glfwGetKey(window, GLFW.GLFW_KEY_RIGHT_SHIFT) == GLFW.GLFW_PRESS;
        if (rightShift && !rightShiftDown) {
            if (client.screen instanceof ModMenuScreen || client.screen instanceof HudEditorScreen) {
                client.setScreen(null);
            } else {
                client.setScreen(new ModMenuScreen());
            }
        }
        rightShiftDown = rightShift;

        if (client.screen != null) {
            heldBindings.clear();
            return;
        }
        int modifiers = modifiers(window);
        Set<KeybindManager.Keybind> currentlyDown = new HashSet<>();
        for (Map.Entry<String, KeybindManager.Keybind> entry : KEYBINDS.bindings().entrySet()) {
            KeybindManager.Keybind binding = entry.getValue();
            if (GLFW.glfwGetKey(window, binding.keyCode()) == GLFW.GLFW_PRESS
                    && binding.modifiers() == modifiers) {
                currentlyDown.add(binding);
                if (!heldBindings.contains(binding)) {
                    if (!openToolFromKeybind(client, entry.getKey())) {
                        KEYBINDS.onKeyPressed(binding.keyCode(), binding.modifiers());
                    }
                }
            }
        }
        heldBindings.clear();
        heldBindings.addAll(currentlyDown);
    }

    private static boolean openToolFromKeybind(Minecraft client, String moduleId) {
        net.minecraft.client.gui.screens.Screen tool = switch (moduleId) {
            case "world.waypoints" -> new WaypointsScreen();
            case "world.inventory-search" -> new InventorySearchScreen(false);
            case "skyblock.inventory-search" -> new InventorySearchScreen(true);
            case "utility.auto-text" -> new QuickMessagesScreen();
            default -> null;
        };
        if (tool == null) {
            return false;
        }
        MODULES.setEnabled(moduleId, true);
        client.setScreen(tool);
        return true;
    }

    private static int modifiers(long window) {
        int result = 0;
        if (isDown(window, GLFW.GLFW_KEY_LEFT_SHIFT) || isDown(window, GLFW.GLFW_KEY_RIGHT_SHIFT)) {
            result |= 1;
        }
        if (isDown(window, GLFW.GLFW_KEY_LEFT_CONTROL) || isDown(window, GLFW.GLFW_KEY_RIGHT_CONTROL)) {
            result |= 2;
        }
        if (isDown(window, GLFW.GLFW_KEY_LEFT_ALT) || isDown(window, GLFW.GLFW_KEY_RIGHT_ALT)) {
            result |= 4;
        }
        return result;
    }

    private static boolean isDown(long window, int key) {
        return GLFW.glfwGetKey(window, key) == GLFW.GLFW_PRESS;
    }
}
