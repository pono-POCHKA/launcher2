package dev.redlauncher.fabric;

import dev.redlauncher.core.HudLayout;
import dev.redlauncher.core.ModuleManager;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiGraphics;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.world.effect.MobEffectInstance;
import net.minecraft.world.entity.EquipmentSlot;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.entity.item.PrimedTnt;
import net.minecraft.world.entity.player.Player;
import net.minecraft.world.item.Item;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.Items;
import net.minecraft.world.phys.BlockHitResult;
import net.minecraft.world.phys.HitResult;
import net.minecraft.world.phys.Vec3;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.stream.Collectors;

final class FeatureHudRenderer {
    private static final int TEXT = 0xFFF3F3F3;
    private static final int RED = 0xFFFF646B;
    private static final int GREEN = 0xFF75D88B;

    private FeatureHudRenderer() {
    }

    static void render(GuiGraphics graphics) {
        Minecraft client = Minecraft.getInstance();
        ClientFeatureRuntime runtime = RedLauncherClient.FEATURES;
        if (runtime == null || RedLauncherClient.MODULES == null) {
            return;
        }
        Map<String, ModuleManager.ModuleState> modules = RedLauncherClient.MODULES.list().stream()
                .collect(Collectors.toMap(ModuleManager.ModuleState::id, state -> state));
        for (String id : FeatureCatalog.hudModuleIds()) {
            ModuleManager.ModuleState module = modules.get(id);
            if (module == null || !module.enabled()) {
                continue;
            }
            String text = line(id, client, runtime);
            if (text.isEmpty()) {
                continue;
            }
            HudLayout layout = RedLauncherClient.HUD_LAYOUTS.get(id);
            if (!layout.visible()) {
                continue;
            }
            drawLine(graphics, client, layout, text, textColor(id));
        }
    }

    private static String line(String id, Minecraft client, ClientFeatureRuntime runtime) {
        Player player = client.player;
        if (player == null || client.level == null) {
            return "";
        }
        return switch (id) {
            case "pvp.cps" -> "CPS: " + runtime.cps();
            case "pvp.keystrokes" -> keystrokes(client);
            case "pvp.combo" -> "Combo: " + runtime.combo();
            case "pvp.reach" -> reach(client);
            case "pvp.hitboxes" -> hitboxDimensions(client);
            case "pvp.hit-indicator" -> runtime.hitIndicatorVisible() ? "HIT" : "";
            case "pvp.attack-indicator" -> "Attack: " + percent(player.getAttackStrengthScale(0));
            case "pvp.cooldown" -> "Cooldown: " + percent(player.getAttackStrengthScale(0));
            case "pvp.armor-status" -> armorStatus(player, false);
            case "pvp.armor-durability" -> armorStatus(player, true);
            case "pvp.potion-effects" -> potionEffects(player);
            case "pvp.potion-counter" -> "Potions: " + countPotions(player);
            case "pvp.totem-counter" -> "Totems: " + count(player, Items.TOTEM_OF_UNDYING);
            case "pvp.item-counter" -> selectedItemCounter(player);
            case "pvp.uhc-overlay" -> uhcOverlay(player);
            case "pvp.tnt-countdown" -> tntCountdown(client, player);
            case "pvp.knockback-visualizer" -> velocityDelta(runtime.recentVelocityDelta());
            case "visuals.block-overlay" -> blockOverlay(client);
            case "visuals.chunk-information" -> chunkInformation(player);
            case "visuals.low-health" -> lowHealth(player);
            case "visuals.death-logger" -> deathLogger(runtime);
            case "visuals.player-notifier" -> runtime.playerNotification();
            default -> "";
        };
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

    private static String keystrokes(Minecraft client) {
        return key("W", client.options.keyUp.isDown()) + " "
                + key("A", client.options.keyLeft.isDown()) + " "
                + key("S", client.options.keyDown.isDown()) + " "
                + key("D", client.options.keyRight.isDown()) + "  "
                + key("JUMP", client.options.keyJump.isDown()) + " "
                + key("SPR", client.options.keySprint.isDown()) + " "
                + key("SNEAK", client.options.keyShift.isDown());
    }

    private static String key(String label, boolean pressed) {
        return pressed ? "[" + label + "]" : label;
    }

    private static String reach(Minecraft client) {
        Entity target = client.crosshairPickEntity;
        if (target == null) {
            return "";
        }
        double distance = client.player.getEyePosition().distanceTo(target.position());
        double maximum = setting("pvp.reach", "max-distance", 8);
        return distance <= maximum ? String.format(Locale.ROOT, "Reach: %.2f m", distance) : "";
    }

    private static String hitboxDimensions(Minecraft client) {
        Entity target = client.crosshairPickEntity;
        if (target == null) {
            return "";
        }
        var bounds = target.getBoundingBox();
        return String.format(Locale.ROOT, "Hitbox: %.2f × %.2f × %.2f",
                bounds.getXsize(), bounds.getYsize(), bounds.getZsize());
    }

    private static String armorStatus(Player player, boolean percentOnly) {
        EquipmentSlot[] slots = {EquipmentSlot.HEAD, EquipmentSlot.CHEST, EquipmentSlot.LEGS, EquipmentSlot.FEET};
        String[] labels = {"H", "C", "L", "B"};
        List<String> parts = new ArrayList<>(slots.length);
        for (int index = 0; index < slots.length; index++) {
            ItemStack stack = player.getItemBySlot(slots[index]);
            if (stack.isEmpty()) {
                parts.add(labels[index] + ":--");
                continue;
            }
            if (stack.getMaxDamage() <= 0) {
                parts.add(labels[index] + ":∞");
                continue;
            }
            int remaining = Math.max(0, stack.getMaxDamage() - stack.getDamageValue());
            if (percentOnly) {
                int percentage = Math.round(remaining * 100f / stack.getMaxDamage());
                parts.add(labels[index] + ":" + percentage + "%");
            } else {
                parts.add(labels[index] + ":" + remaining);
            }
        }
        return (percentOnly ? "Durability: " : "Armor: ") + String.join("  ", parts);
    }

    private static String potionEffects(Player player) {
        List<String> effects = new ArrayList<>();
        for (MobEffectInstance effect : player.getActiveEffects()) {
            if (effects.size() >= 4) {
                break;
            }
            String name = effect.getEffect().value().getDisplayName().getString();
            int seconds = Math.max(0, effect.getDuration() / 20);
            int amplifier = effect.getAmplifier() + 1;
            effects.add(name + " " + amplifier + " "
                    + String.format(Locale.ROOT, "%d:%02d", seconds / 60, seconds % 60));
        }
        return effects.isEmpty() ? "Effects: none" : String.join("  ", effects);
    }

    private static int countPotions(Player player) {
        return count(player, Items.POTION) + count(player, Items.SPLASH_POTION) + count(player, Items.LINGERING_POTION);
    }

    private static int count(Player player, Item item) {
        int total = 0;
        for (int slot = 0; slot < player.getInventory().getContainerSize(); slot++) {
            ItemStack stack = player.getInventory().getItem(slot);
            if (!stack.isEmpty() && stack.is(item)) {
                total += stack.getCount();
            }
        }
        return total;
    }

    private static String selectedItemCounter(Player player) {
        String selected = RedLauncherClient.CONFIG.get("module.pvp.item-counter.setting.item", "ender_pearl");
        Item item = switch (selected) {
            case "golden_apple" -> Items.GOLDEN_APPLE;
            case "snowball" -> Items.SNOWBALL;
            case "experience_bottle" -> Items.EXPERIENCE_BOTTLE;
            case "totem" -> Items.TOTEM_OF_UNDYING;
            default -> Items.ENDER_PEARL;
        };
        String name = selected.replace('_', ' ');
        return name + ": " + count(player, item);
    }

    private static String uhcOverlay(Player player) {
        int health = Math.round(player.getHealth() * 2);
        int absorption = Math.round(player.getAbsorptionAmount() * 2);
        int food = player.getFoodData().getFoodLevel();
        int apples = count(player, Items.GOLDEN_APPLE);
        return "UHC  HP " + health + "  Abs " + absorption + "  Food " + food + "  GApples " + apples;
    }

    private static String tntCountdown(Minecraft client, Player player) {
        double radius = setting("pvp.tnt-countdown", "radius", 16);
        PrimedTnt nearest = null;
        double nearestDistance = Double.MAX_VALUE;
        for (Entity entity : client.level.entitiesForRendering()) {
            if (entity instanceof PrimedTnt tnt) {
                double distance = player.distanceTo(tnt);
                if (distance <= radius && distance < nearestDistance && player.hasLineOfSight(tnt)) {
                    nearest = tnt;
                    nearestDistance = distance;
                }
            }
        }
        if (nearest == null) {
            return "";
        }
        int seconds = Math.max(0, (nearest.getFuse() + 19) / 20);
        return String.format(Locale.ROOT, "TNT: %d s  %.1f m", seconds, nearestDistance);
    }

    private static String velocityDelta(Vec3 delta) {
        if (delta.equals(Vec3.ZERO)) {
            return "";
        }
        return String.format(Locale.ROOT, "Velocity Δ: %.2f / %.2f / %.2f", delta.x, delta.y, delta.z);
    }

    private static String blockOverlay(Minecraft client) {
        if (!(client.hitResult instanceof BlockHitResult hit) || hit.getType() == HitResult.Type.MISS) {
            return "";
        }
        var position = hit.getBlockPos();
        String id = BuiltInRegistries.BLOCK.getKey(client.level.getBlockState(position).getBlock()).toString();
        return "Block: " + id + "  " + position.getX() + ", " + position.getY() + ", " + position.getZ();
    }

    private static String chunkInformation(Player player) {
        var block = player.blockPosition();
        var chunk = player.chunkPosition();
        return "Chunk " + chunk.x + ", " + chunk.z + "  Block "
                + block.getX() + ", " + block.getY() + ", " + block.getZ();
    }

    private static String lowHealth(Player player) {
        double threshold = setting("visuals.low-health", "threshold", 6);
        double current = player.getHealth() * 2;
        return current <= threshold
                ? String.format(Locale.ROOT, "LOW HEALTH  %.0f HP", current)
                : "";
    }

    private static String deathLogger(ClientFeatureRuntime runtime) {
        return runtime.localDeaths() == 0
                ? "Deaths: 0"
                : "Deaths: " + runtime.localDeaths() + "  Last: " + runtime.lastDeathPosition();
    }

    private static int percent(float value) {
        return Math.max(0, Math.min(100, Math.round(value * 100)));
    }

    private static int textColor(String id) {
        return switch (id) {
            case "pvp.hit-indicator", "visuals.low-health" -> RED;
            case "visuals.player-notifier" -> GREEN;
            default -> TEXT;
        };
    }

    private static double setting(String moduleId, String settingId, double fallback) {
        String value = RedLauncherClient.CONFIG.get(
                "module." + moduleId + ".setting." + settingId, Double.toString(fallback));
        try {
            return Double.parseDouble(value);
        } catch (NumberFormatException error) {
            throw new IllegalStateException("Invalid numeric module setting " + moduleId + "." + settingId, error);
        }
    }
}
