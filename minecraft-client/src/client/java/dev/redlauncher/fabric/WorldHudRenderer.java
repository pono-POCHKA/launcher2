package dev.redlauncher.fabric;

import dev.redlauncher.core.HudLayout;
import dev.redlauncher.core.ModuleManager;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiGraphics;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.entity.LivingEntity;
import net.minecraft.world.entity.player.Player;
import net.minecraft.world.inventory.Slot;
import net.minecraft.world.item.Item;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.Items;
import net.minecraft.world.item.enchantment.Enchantment;
import net.minecraft.world.phys.BlockHitResult;
import net.minecraft.world.phys.EntityHitResult;
import net.minecraft.world.phys.HitResult;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.stream.Collectors;

final class WorldHudRenderer {
    private static final int TEXT = 0xFFF3F3F3;
    private static final int MUTED = 0xFFAAAAAA;
    private static final int RED = 0xFFFF646B;
    private static final int GREEN = 0xFF75D88B;

    private WorldHudRenderer() {
    }

    static void render(GuiGraphics graphics) {
        Minecraft client = Minecraft.getInstance();
        WorldFeatureRuntime runtime = RedLauncherClient.WORLD;
        if (runtime == null || RedLauncherClient.MODULES == null) {
            return;
        }
        Map<String, ModuleManager.ModuleState> modules = RedLauncherClient.MODULES.list().stream()
                .collect(Collectors.toMap(ModuleManager.ModuleState::id, state -> state));
        for (String id : FeatureCatalog.hudModuleIds()) {
            if (!id.startsWith("world.") && !id.startsWith("utility.") && !id.startsWith("skyblock.")) {
                continue;
            }
            ModuleManager.ModuleState module = modules.get(id);
            if (module == null || !module.enabled()) {
                continue;
            }
            HudLayout layout = RedLauncherClient.HUD_LAYOUTS.get(id);
            if (!layout.visible()) {
                continue;
            }
            if ("world.minimap".equals(id)) {
                drawMinimap(graphics, client, runtime, layout);
                continue;
            }
            String text = line(id, client, runtime);
            if (!text.isEmpty()) {
                drawLine(graphics, client, layout, text, color(id));
            }
        }
    }

    private static String line(String id, Minecraft client, WorldFeatureRuntime runtime) {
        Player player = client.player;
        if (player == null || client.level == null) {
            return "";
        }
        return switch (id) {
            case "world.waypoints" -> nearestWaypoint(client, runtime);
            case "world.direction" -> direction(player);
            case "world.biome" -> "Biome: " + client.level.getBiome(player.blockPosition())
                    .unwrapKey().map(key -> key.identifier().toString()).orElse("unknown");
            case "world.block-indicator" -> blockCoordinates(client);
            case "world.waila" -> targetedInfo(client);
            case "world.world-time" -> worldTime(client);
            case "world.weather" -> weather(client);
            case "world.death-coordinates" -> runtime.deathPosition().isBlank()
                    ? "Death coordinates: none this session"
                    : "Last death: " + runtime.deathPosition();
            case "world.item-tracker" -> itemTracker(player);
            case "utility.stopwatch" -> "Stopwatch: " + duration(runtime.stopwatchSeconds());
            case "utility.server-info" -> serverInfo(client);
            case "utility.resource-pack-display" -> resourcePacks(client);
            case "utility.team-view" -> teamView(runtime.skyBlock());
            case "utility.session-statistics" -> "Session " + duration(runtime.sessionSeconds())
                    + "  Deaths " + RedLauncherClient.FEATURES.localDeaths()
                    + "  Players " + client.level.players().size();
            case "utility.death-counter" -> "Deaths: " + RedLauncherClient.FEATURES.localDeaths();
            case "utility.player-counter" -> "Players in world: " + client.level.players().size();
            case "skyblock.hud" -> skyBlockHud(runtime.skyBlock());
            case "skyblock.enchantment-display" -> enchantmentDisplay(player);
            case "skyblock.potion-counter" -> "Potions: " + countPotions(player);
            case "skyblock.storage-preview" -> storagePreview(client, player);
            case "skyblock.spirit-leap-overlay" -> "Spirit Leaps: " + countMatching(player, "spirit leap");
            case "skyblock.statistics" -> skyBlockStatistics(runtime.skyBlock());
            default -> "";
        };
    }

    private static String nearestWaypoint(Minecraft client, WorldFeatureRuntime runtime) {
        List<WaypointManager.Waypoint> list = runtime.waypoints(client);
        if (list.isEmpty()) {
            return "Waypoints: none for this world";
        }
        WaypointManager.Waypoint nearest = null;
        double nearestDistance = Double.MAX_VALUE;
        for (WaypointManager.Waypoint waypoint : list) {
            double distance = Math.sqrt(client.player.distanceToSqr(waypoint.x(), waypoint.y(), waypoint.z()));
            if (distance < nearestDistance) {
                nearestDistance = distance;
                nearest = waypoint;
            }
        }
        return nearest == null ? "" : String.format(Locale.ROOT, "%s  %.0f m", nearest.name(), nearestDistance);
    }

    private static String direction(Player player) {
        String[] directions = {"S", "SW", "W", "NW", "N", "NE", "E", "SE"};
        int index = Math.floorMod(Math.round(player.getYRot() / 45), directions.length);
        return String.format(Locale.ROOT, "%s  %03.0f°", directions[index], Math.floorMod(Math.round(player.getYRot()), 360));
    }

    private static String blockCoordinates(Minecraft client) {
        if (!(client.hitResult instanceof BlockHitResult hit) || hit.getType() == HitResult.Type.MISS) {
            return "";
        }
        var position = hit.getBlockPos();
        return "Target: " + position.getX() + ", " + position.getY() + ", " + position.getZ();
    }

    private static String targetedInfo(Minecraft client) {
        if (client.hitResult instanceof BlockHitResult hit && hit.getType() != HitResult.Type.MISS) {
            var position = hit.getBlockPos();
            var state = client.level.getBlockState(position);
            String id = BuiltInRegistries.BLOCK.getKey(state.getBlock()).toString();
            return "WAILA: " + id + "  " + position.getX() + ", " + position.getY() + ", " + position.getZ();
        }
        if (client.hitResult instanceof EntityHitResult hit && hit.getType() != HitResult.Type.MISS) {
            Entity entity = hit.getEntity();
            String id = BuiltInRegistries.ENTITY_TYPE.getKey(entity.getType()).toString();
            String health = entity instanceof LivingEntity living
                    ? String.format(Locale.ROOT, "  %.1f HP", living.getHealth())
                    : "";
            return "WAILA: " + entity.getDisplayName().getString() + " (" + id + ")" + health;
        }
        return "";
    }

    private static String worldTime(Minecraft client) {
        long ticks = client.level.getDayTime();
        long day = Math.floorDiv(ticks, 24_000) + 1;
        int minutes = Math.floorMod((int) Math.floor(ticks * 0.8) + 360, 1_440);
        return String.format(Locale.ROOT, "Day %d  %02d:%02d",
                day, minutes / 60, minutes % 60);
    }

    private static String weather(Minecraft client) {
        if (client.level.isThundering()) {
            return "Weather: thunderstorm";
        }
        return client.level.isRaining() ? "Weather: rain" : "Weather: clear";
    }

    private static String itemTracker(Player player) {
        String selected = RedLauncherClient.CONFIG.get("module.world.item-tracker.setting.item", "ender_pearl");
        Item item = switch (selected) {
            case "diamond" -> Items.DIAMOND;
            case "iron_ingot" -> Items.IRON_INGOT;
            case "gold_ingot" -> Items.GOLD_INGOT;
            case "emerald" -> Items.EMERALD;
            case "experience_bottle" -> Items.EXPERIENCE_BOTTLE;
            case "totem" -> Items.TOTEM_OF_UNDYING;
            default -> Items.ENDER_PEARL;
        };
        return selected.replace('_', ' ') + ": " + count(player, item);
    }

    private static String serverInfo(Minecraft client) {
        String server = client.getCurrentServer() == null
                ? (client.getSingleplayerServer() == null ? "Disconnected" : "Singleplayer")
                : client.getCurrentServer().name + " (" + client.getCurrentServer().ip + ")";
        int count = client.getConnection() == null ? 0 : client.getConnection().getOnlinePlayers().size();
        var info = client.getConnection() == null || client.player == null
                ? null : client.getConnection().getPlayerInfo(client.player.getUUID());
        return server + "  Players " + count + (info == null ? "" : "  Ping " + info.getLatency() + " ms");
    }

    private static String resourcePacks(Minecraft client) {
        List<String> packs = client.options.resourcePacks;
        if (packs.isEmpty()) {
            return "Resource packs: vanilla";
        }
        return "Packs: " + String.join(", ", packs.stream().limit(3).toList());
    }

    private static String teamView(SkyBlockSnapshot snapshot) {
        return snapshot.teamName().isBlank()
                ? "Team: none"
                : "Team: " + snapshot.teamName() + "  Members " + snapshot.teamMembers().size();
    }

    private static String skyBlockHud(SkyBlockSnapshot snapshot) {
        if (!snapshot.skyBlockDetected()) {
            return "SkyBlock not detected in visible scoreboard/tab list";
        }
        String detail = snapshot.scoreboardLines().isEmpty() ? "" : "  " + snapshot.scoreboardLines().getFirst();
        return "SkyBlock: " + snapshot.title() + detail;
    }

    private static String skyBlockStatistics(SkyBlockSnapshot snapshot) {
        if (!snapshot.skyBlockDetected()) {
            return "No visible SkyBlock scoreboard data";
        }
        String lines = String.join("  ", snapshot.scoreboardLines().stream().limit(3).toList());
        return lines.isBlank() ? "SkyBlock: " + snapshot.title() : "SkyBlock stats: " + lines;
    }

    private static String enchantmentDisplay(Player player) {
        ItemStack stack = player.getMainHandItem();
        if (stack.isEmpty() || stack.getEnchantments().isEmpty()) {
            stack = player.getOffhandItem();
        }
        if (stack.isEmpty() || stack.getEnchantments().isEmpty()) {
            return "Held item enchantments: none";
        }
        List<String> enchantments = new ArrayList<>();
        for (var entry : stack.getEnchantments().entrySet()) {
            if (enchantments.size() >= 4) {
                break;
            }
            enchantments.add(Enchantment.getFullname(entry.getKey(), entry.getIntValue()).getString());
        }
        return stack.getHoverName().getString() + ": " + String.join(", ", enchantments);
    }

    private static String storagePreview(Minecraft client, Player player) {
        if (!(client.screen instanceof net.minecraft.client.gui.screens.inventory.AbstractContainerScreen<?> screen)) {
            return "Storage: open a container to preview";
        }
        List<String> stacks = new ArrayList<>();
        for (Slot slot : screen.getMenu().slots) {
            if (slot.container == player.getInventory()) {
                continue;
            }
            ItemStack stack = slot.getItem();
            if (!stack.isEmpty()) {
                stacks.add(stack.getHoverName().getString() + " ×" + stack.getCount());
            }
        }
        return stacks.isEmpty()
                ? screen.getTitle().getString() + ": empty"
                : screen.getTitle().getString() + ": " + String.join("  ", stacks.stream().limit(4).toList());
    }

    private static int countPotions(Player player) {
        return count(player, Items.POTION) + count(player, Items.SPLASH_POTION) + count(player, Items.LINGERING_POTION);
    }

    private static int count(Player player, Item item) {
        int total = 0;
        for (int slot = 0; slot < player.getInventory().getContainerSize(); slot++) {
            ItemStack stack = player.getInventory().getItem(slot);
            if (stack.is(item)) {
                total += stack.getCount();
            }
        }
        return total;
    }

    private static int countMatching(Player player, String needle) {
        int total = 0;
        for (int slot = 0; slot < player.getInventory().getContainerSize(); slot++) {
            ItemStack stack = player.getInventory().getItem(slot);
            if (!stack.isEmpty() && stack.getHoverName().getString().toLowerCase(Locale.ROOT).contains(needle)) {
                total += stack.getCount();
            }
        }
        return total;
    }

    private static void drawMinimap(GuiGraphics graphics, Minecraft client, WorldFeatureRuntime runtime,
                                    HudLayout layout) {
        if (client.player == null) {
            return;
        }
        graphics.pose().pushMatrix();
        graphics.pose().translate(layout.x(), layout.y());
        graphics.pose().scale(layout.scale(), layout.scale());
        graphics.fill(0, 0, 84, 84, layout.colorArgb());
        int[][] colors = runtime.minimap();
        int cell = 4;
        int offset = 8;
        for (int z = 0; z < colors.length; z++) {
            for (int x = 0; x < colors[z].length; x++) {
                graphics.fill(offset + x * cell, offset + z * cell,
                        offset + (x + 1) * cell, offset + (z + 1) * cell, colors[z][x]);
            }
        }
        int center = offset + (colors.length / 2) * cell;
        graphics.fill(center - 2, center - 2, center + 3, center + 3, RED);
        for (WaypointManager.Waypoint waypoint : runtime.waypoints(client)) {
            int mapX = center + Math.round((float) ((waypoint.x() - client.player.getX()) / 2 * cell));
            int mapY = center + Math.round((float) ((waypoint.z() - client.player.getZ()) / 2 * cell));
            if (mapX >= offset && mapX < offset + colors.length * cell
                    && mapY >= offset && mapY < offset + colors.length * cell) {
                graphics.fill(mapX - 1, mapY - 1, mapX + 2, mapY + 2, GREEN);
            }
        }
        graphics.fill(offset, offset, offset + colors.length * cell, offset + 1, 0xFFE0E0E0);
        graphics.fill(offset, offset + colors.length * cell - 1, offset + colors.length * cell,
                offset + colors.length * cell, 0xFFE0E0E0);
        graphics.fill(offset, offset, offset + 1, offset + colors.length * cell, 0xFFE0E0E0);
        graphics.fill(offset + colors.length * cell - 1, offset, offset + colors.length * cell,
                offset + colors.length * cell, 0xFFE0E0E0);
        graphics.pose().popMatrix();
    }

    private static void drawLine(GuiGraphics graphics, Minecraft client, HudLayout layout, String text, int color) {
        graphics.pose().pushMatrix();
        graphics.pose().translate(layout.x(), layout.y());
        graphics.pose().scale(layout.scale(), layout.scale());
        int alpha = Math.round(((layout.colorArgb() >>> 24) & 0xFF) * layout.opacity());
        int background = (layout.colorArgb() & 0x00FFFFFF) | (alpha << 24);
        graphics.fill(0, 0, Math.round(layout.width()), Math.round(layout.height()), background);
        graphics.drawString(client.font, text, 4, 4, color);
        graphics.pose().popMatrix();
    }

    private static String duration(long seconds) {
        long hours = seconds / 3_600;
        long minutes = seconds / 60 % 60;
        long remainder = seconds % 60;
        return hours > 0
                ? String.format(Locale.ROOT, "%d:%02d:%02d", hours, minutes, remainder)
                : String.format(Locale.ROOT, "%02d:%02d", minutes, remainder);
    }

    private static int color(String id) {
        return switch (id) {
            case "world.death-coordinates", "utility.death-counter" -> RED;
            case "skyblock.hud", "skyblock.statistics" -> GREEN;
            default -> TEXT;
        };
    }
}
