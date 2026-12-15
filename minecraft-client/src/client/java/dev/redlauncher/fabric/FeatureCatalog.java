package dev.redlauncher.fabric;

import dev.redlauncher.core.ClientModule;
import dev.redlauncher.core.ModuleCategory;
import dev.redlauncher.core.ModuleSetting;

import java.util.ArrayList;
import java.util.List;

final class FeatureCatalog {
    private static final List<ClientModule> MODULES = createModules();

    private FeatureCatalog() {
    }

    static List<ClientModule> modules() {
        return MODULES;
    }

    static List<String> hudModuleIds() {
        return List.of(
                "pvp.cps",
                "pvp.keystrokes",
                "pvp.combo",
                "pvp.reach",
                "pvp.hitboxes",
                "pvp.hit-indicator",
                "pvp.attack-indicator",
                "pvp.cooldown",
                "pvp.armor-status",
                "pvp.armor-durability",
                "pvp.potion-effects",
                "pvp.potion-counter",
                "pvp.totem-counter",
                "pvp.item-counter",
                "pvp.uhc-overlay",
                "pvp.tnt-countdown",
                "pvp.knockback-visualizer",
                "visuals.block-overlay",
                "visuals.chunk-information",
                "visuals.low-health",
                "visuals.death-logger",
                "visuals.player-notifier",
                "performance.frame-time-monitor",
                "performance.fps-graph",
                "performance.ram-monitor",
                "world.waypoints",
                "world.minimap",
                "world.direction",
                "world.biome",
                "world.block-indicator",
                "world.waila",
                "world.world-time",
                "world.weather",
                "world.death-coordinates",
                "world.item-tracker",
                "world.inventory-search",
                "utility.stopwatch",
                "utility.server-info",
                "utility.resource-pack-display",
                "utility.team-view",
                "utility.session-statistics",
                "utility.death-counter",
                "utility.player-counter",
                "skyblock.hud",
                "skyblock.enchantment-display",
                "skyblock.potion-counter",
                "skyblock.storage-preview",
                "skyblock.spirit-leap-overlay",
                "skyblock.statistics",
                "social.online-status",
                "social.server-status",
                "social.notifications"
        );
    }

    private static List<ClientModule> createModules() {
        List<ClientModule> modules = new ArrayList<>();
        add(modules, "pvp.cps", "CPS Counter", ModuleCategory.PVP,
                "Counts actual left and right mouse presses in a rolling one-second window.");
        add(modules, "pvp.keystrokes", "Keystrokes", ModuleCategory.PVP,
                "Displays the live state of movement, jump, sprint and sneak keys.");
        add(modules, "pvp.combo", "Combo Counter", ModuleCategory.PVP,
                "Counts consecutive local attacks confirmed by the target hurt animation; client-side estimate.",
                ModuleSetting.slider("window", "Combo window", "Seconds without a confirmed hit before reset.",
                        2, 1, 5, 0.5));
        add(modules, "pvp.reach", "Reach Display", ModuleCategory.PVP,
                "Displays eye-to-target distance for the entity currently under the crosshair; does not extend reach.",
                ModuleSetting.slider("max-distance", "Maximum distance", "Hide targets farther than this distance.",
                        8, 1, 16, 1));
        add(modules, "pvp.hitboxes", "Hitboxes Display", ModuleCategory.PVP,
                "Displays dimensions of the targeted entity bounding box; it does not draw a world-space wireframe.");
        add(modules, "pvp.hit-indicator", "Hit Indicator", ModuleCategory.PVP,
                "Shows a brief indicator when the last attacked living target enters its hurt animation.");
        add(modules, "pvp.attack-indicator", "Attack Indicator", ModuleCategory.PVP,
                "Displays vanilla attack-strength cooldown progress.");
        add(modules, "pvp.cooldown", "Cooldown Display", ModuleCategory.PVP,
                "Displays attack-strength cooldown as a percentage.");
        add(modules, "pvp.armor-status", "Armor Status", ModuleCategory.PVP,
                "Shows equipped armor pieces and their remaining durability.");
        add(modules, "pvp.armor-durability", "Armor Durability", ModuleCategory.PVP,
                "Shows remaining durability percentages for equipped armor.");
        add(modules, "pvp.potion-effects", "Potion Effects", ModuleCategory.PVP,
                "Lists active local potion effects and their remaining duration.");
        add(modules, "pvp.potion-counter", "Potion Counter", ModuleCategory.PVP,
                "Counts normal, splash and lingering potion stacks in the inventory.");
        add(modules, "pvp.totem-counter", "Totem Counter", ModuleCategory.PVP,
                "Counts Totems of Undying in the inventory and offhand.");
        add(modules, "pvp.item-counter", "Item Counter", ModuleCategory.PVP,
                "Counts a selected item in the inventory.",
                ModuleSetting.select("item", "Item", "Item to count.", "ender_pearl",
                        List.of("ender_pearl", "golden_apple", "snowball", "experience_bottle", "totem")));
        add(modules, "pvp.fov-changer", "FOV Changer", ModuleCategory.PVP,
                "Temporarily changes the local vanilla FOV option; restores the previous value when disabled.",
                ModuleSetting.slider("fov", "Field of view", "Target vanilla FOV.", 90, 30, 110, 1));
        add(modules, "pvp.zoom", "Zoom", ModuleCategory.PVP,
                "Hold C while enabled to temporarily narrow the local FOV; no server or player movement changes.",
                ModuleSetting.slider("factor", "Zoom factor", "Fraction of the current FOV while C is held.",
                        0.35, 0.2, 0.9, 0.05));
        add(modules, "pvp.uhc-overlay", "UHC Overlay", ModuleCategory.PVP,
                "Displays local health, absorption, hunger and golden-apple count.");
        add(modules, "pvp.tnt-countdown", "TNT Countdown", ModuleCategory.PVP,
                "Shows the nearest visible primed TNT fuse within the selected radius.",
                ModuleSetting.slider("radius", "Search radius", "Maximum distance to primed TNT.", 16, 4, 64, 1));
        add(modules, "pvp.knockback-visualizer", "Knockback Visualizer", ModuleCategory.PVP,
                "Shows recent change in local velocity; movement, gravity and knockback all contribute.");

        add(modules, "visuals.fullbright", "Fullbright", ModuleCategory.VISUALS,
                "Raises the local vanilla gamma option up to its supported maximum; does not reveal hidden blocks.",
                ModuleSetting.slider("gamma", "Gamma", "Vanilla gamma value while enabled.", 1, 0, 1, 0.05));
        add(modules, "visuals.block-overlay", "Block Overlay", ModuleCategory.VISUALS,
                "Displays the block currently targeted by the vanilla crosshair and its coordinates.");
        add(modules, "visuals.chunk-information", "Chunk Information", ModuleCategory.VISUALS,
                "Displays the local block and chunk coordinates.");
        add(modules, "visuals.low-health", "Low Health Indicator", ModuleCategory.VISUALS,
                "Displays a warning when local health is at or below the selected threshold.",
                ModuleSetting.slider("threshold", "Health threshold", "Warning threshold in half-hearts.", 6, 2, 10, 1));
        add(modules, "visuals.death-logger", "Death Logger", ModuleCategory.VISUALS,
                "Tracks local deaths and the most recent death coordinates for this client session.");
        add(modules, "visuals.player-notifier", "Player Notifier", ModuleCategory.VISUALS,
                "Notifies when a new remote player within 48 blocks becomes directly visible.");

        add(modules, "world.waypoints", "Waypoints", ModuleCategory.WORLD,
                "Shows distances to saved waypoints for the current server or local world and dimension.");
        add(modules, "world.minimap", "Minimap", ModuleCategory.WORLD,
                "Draws surface map colors only from already-loaded chunks; does not load or inspect remote chunks.");
        add(modules, "world.direction", "Direction HUD", ModuleCategory.WORLD,
                "Shows the player's horizontal facing direction and yaw.");
        add(modules, "world.biome", "Biome Display", ModuleCategory.WORLD,
                "Shows the biome at the local player's position.");
        add(modules, "world.block-indicator", "Block Indicator", ModuleCategory.WORLD,
                "Shows the targeted block's coordinates.");
        add(modules, "world.waila", "WAILA", ModuleCategory.WORLD,
                "Shows the targeted block or entity using information already available to the client.");
        add(modules, "world.world-time", "World Time", ModuleCategory.WORLD,
                "Shows local world day time and day number.");
        add(modules, "world.weather", "Weather", ModuleCategory.WORLD,
                "Shows the weather state and local rain intensity supplied by the current world.");
        add(modules, "world.death-coordinates", "Death Coordinates", ModuleCategory.WORLD,
                "Shows the most recent local death coordinates for this client session.");
        add(modules, "world.item-tracker", "Item Tracker", ModuleCategory.WORLD,
                "Counts a selected item in the local inventory.",
                ModuleSetting.select("item", "Item", "Item to count.", "ender_pearl",
                        List.of("ender_pearl", "diamond", "iron_ingot", "gold_ingot", "emerald",
                                "experience_bottle", "totem")));
        add(modules, "world.inventory-search", "Inventory Search", ModuleCategory.WORLD,
                "Searches local inventory and any currently open container by visible name, identifier or enchantment.");

        add(modules, "utility.auto-text", "Auto Text / Quick Messages", ModuleCategory.UTILITY,
                "Stores user-defined chat messages and commands; they are sent only after an explicit click or keybind action.");
        add(modules, "utility.stopwatch", "Stopwatch", ModuleCategory.UTILITY,
                "Tracks elapsed local session time while enabled.");
        add(modules, "utility.server-info", "Server Info", ModuleCategory.UTILITY,
                "Shows the current connection name, address, player count and available local ping.");
        add(modules, "utility.resource-pack-display", "Resource Pack Display", ModuleCategory.UTILITY,
                "Lists resource packs selected in the local client options.");
        add(modules, "utility.team-view", "Team View", ModuleCategory.UTILITY,
                "Shows the local scoreboard team and its currently visible members.");
        add(modules, "utility.session-statistics", "Session Statistics", ModuleCategory.UTILITY,
                "Shows local session duration, deaths and current player count.");
        add(modules, "utility.death-counter", "Death Counter", ModuleCategory.UTILITY,
                "Counts local player deaths for this client session.");
        add(modules, "utility.player-counter", "Player Counter", ModuleCategory.UTILITY,
                "Counts players currently present in the client world entity list.");

        add(modules, "skyblock.preset", "SkyBlock Preset", ModuleCategory.SKYBLOCK,
                "Enables the supported SkyBlock HUD, inventory, potion, storage and statistics modules; restores their prior states when disabled.");
        add(modules, "skyblock.hud", "SkyBlock HUD", ModuleCategory.SKYBLOCK,
                "Displays the server-provided scoreboard when its visible title or lines identify SkyBlock.");
        add(modules, "skyblock.inventory-search", "SkyBlock Inventory Search", ModuleCategory.SKYBLOCK,
                "Searches visible inventory and container contents; server-only hidden data is unavailable.");
        add(modules, "skyblock.enchantment-display", "Enchantment Display", ModuleCategory.SKYBLOCK,
                "Lists enchantments on the locally held item using item data exposed to the client.");
        add(modules, "skyblock.potion-counter", "SkyBlock Potion Counter", ModuleCategory.SKYBLOCK,
                "Counts potion items in the local inventory.");
        add(modules, "skyblock.storage-preview", "Storage Preview", ModuleCategory.SKYBLOCK,
                "Summarizes visible item stacks in the currently open container.");
        add(modules, "skyblock.spirit-leap-overlay", "Spirit Leap Overlay", ModuleCategory.SKYBLOCK,
                "Counts visible Spirit Leap items in local inventory; does not infer unavailable teammate state.");
        add(modules, "skyblock.statistics", "SkyBlock Statistics", ModuleCategory.SKYBLOCK,
                "Reads visible scoreboard and tab-list lines only; requires the server to expose relevant data.");

        add(modules, "cosmetics.skin-changer", "Skin Changer", ModuleCategory.COSMETICS,
                "Applies a validated local 64x64 skin PNG to this client player's renderer only.");
        add(modules, "cosmetics.cape-system", "Cape System", ModuleCategory.COSMETICS,
                "Applies a local 64x32 cape texture to this client's player skin.");
        add(modules, "cosmetics.cloaks", "Cloaks", ModuleCategory.COSMETICS,
                "Uses the same local cape texture through the vanilla cape render layer.");
        add(modules, "cosmetics.custom-wings", "Custom Wings", ModuleCategory.COSMETICS,
                "Replaces the local player's vanilla elytra texture while wearing an elytra.");

        add(modules, "social.online-status", "Online Status", ModuleCategory.SOCIAL,
                "Shows this client session as online in menus and playing while in a world; not synchronized remotely.");
        add(modules, "social.server-status", "Server Status", ModuleCategory.SOCIAL,
                "Shows the current local connection; friend server details are visible only for players on that same connection.");
        add(modules, "social.notifications", "Friend Notifications", ModuleCategory.SOCIAL,
                "Notifies when a saved, unblocked friend joins or leaves the current server.");

        add(modules, "performance.fps-optimizer", "FPS Optimizer", ModuleCategory.PERFORMANCE,
                "Temporarily disables clouds and entity shadows and lowers biome blending; restores previous options when disabled.");
        add(modules, "performance.entity-culling", "Entity Culling", ModuleCategory.PERFORMANCE,
                "Limits vanilla entity render distance. This is distance culling, not block-occlusion culling.",
                ModuleSetting.slider("distance", "Entity distance", "Entity render-distance scale while enabled.",
                        0.75, 0.25, 1, 0.05));
        add(modules, "performance.particle-optimizer", "Particle Optimizer", ModuleCategory.PERFORMANCE,
                "Temporarily reduces the vanilla particle density.",
                ModuleSetting.select("density", "Particle density", "Density while enabled.", "DECREASED",
                        List.of("DECREASED", "MINIMAL")));
        add(modules, "performance.chunk-loading", "Chunk Loading Optimizer", ModuleCategory.PERFORMANCE,
                "Temporarily lowers client render distance to reduce loaded and rendered chunks.",
                ModuleSetting.slider("render-distance", "Render distance", "Maximum render distance while enabled.",
                        8, 2, 16, 1));
        add(modules, "performance.rendering-optimizer", "Rendering Optimizer", ModuleCategory.PERFORMANCE,
                "Temporarily reduces cloud, shadow, biome-blend and mipmap work; restores previous options when disabled.");
        add(modules, "performance.memory-optimizer", "Memory Optimizer", ModuleCategory.PERFORMANCE,
                "Lowers render distance and mipmap levels to reduce client resource demand. JVM heap size cannot be changed at runtime.",
                ModuleSetting.slider("render-distance", "Render distance", "Maximum render distance while enabled.",
                        6, 2, 12, 1),
                ModuleSetting.slider("mipmap-levels", "Mipmap levels", "Maximum texture mipmap level while enabled.",
                        2, 0, 4, 1));
        add(modules, "performance.dynamic-fps", "Dynamic FPS", ModuleCategory.PERFORMANCE,
                "Caps the local frame rate while the game window is unfocused or minimized, then restores its prior limit.",
                ModuleSetting.slider("background-fps", "Background FPS", "Frame-rate cap while inactive.",
                        15, 5, 60, 5));
        add(modules, "performance.reduced-animations", "Reduced Animations", ModuleCategory.PERFORMANCE,
                "Disables view bobbing and scales vanilla screen effects while enabled.",
                ModuleSetting.slider("screen-effects", "Screen effects", "Vanilla screen-effect scale while enabled.",
                        0.5, 0, 1, 0.1));
        add(modules, "performance.reduced-particles", "Reduced Particles", ModuleCategory.PERFORMANCE,
                "Temporarily selects the vanilla minimal-particle setting.");
        add(modules, "performance.graphics-preset", "Graphics Preset", ModuleCategory.PERFORMANCE,
                "Applies a one-time vanilla graphics preset and stores its recommended Modrinth pack in Config Manager; installation remains a launcher action.",
                ModuleSetting.select("preset", "Preset", "Choose a graphics and performance profile.", "custom",
                        List.of("custom", "low-end", "balanced", "performance", "maximum-quality")));
        add(modules, "performance.frame-time-monitor", "Frame Time Monitor", ModuleCategory.PERFORMANCE,
                "Shows the most recent client frame duration and FPS.");
        add(modules, "performance.fps-graph", "FPS Graph", ModuleCategory.PERFORMANCE,
                "Plots recent frame durations from the local client render loop.");
        add(modules, "performance.ram-monitor", "RAM Monitor", ModuleCategory.PERFORMANCE,
                "Shows current JVM heap usage and the maximum heap allocated to Minecraft.");
        return List.copyOf(modules);
    }

    private static void add(List<ClientModule> modules, String id, String name, ModuleCategory category,
                            String description, ModuleSetting... settings) {
        modules.add(new FeatureModule(id, name, category, description, List.of(settings)));
    }

    private record FeatureModule(String id, String name, ModuleCategory category, String description,
                                 List<ModuleSetting> settings) implements ClientModule {
        private FeatureModule {
            settings = List.copyOf(settings);
        }
    }
}
