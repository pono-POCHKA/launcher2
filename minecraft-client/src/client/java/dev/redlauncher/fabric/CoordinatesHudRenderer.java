package dev.redlauncher.fabric;

import dev.redlauncher.core.HudLayout;
import dev.redlauncher.core.ModuleManager;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiGraphics;
import net.minecraft.world.phys.Vec3;

import java.util.Locale;

final class CoordinatesHudRenderer {
    private CoordinatesHudRenderer() {
    }

    static void render(GuiGraphics graphics) {
        if (RedLauncherClient.MODULES == null || !RedLauncherClient.MODULES.isEnabled("hud.coordinates")) {
            return;
        }
        draw(graphics, false);
    }

    static void drawPreview(GuiGraphics graphics) {
        draw(graphics, true);
    }

    private static void draw(GuiGraphics graphics, boolean preview) {
        Minecraft client = Minecraft.getInstance();
        if (client.player == null && !preview) {
            return;
        }

        HudLayout layout = RedLauncherClient.HUD_LAYOUTS.get("coordinates");
        if (!layout.visible() && !preview) {
            return;
        }
        ModuleManager.ModuleState module = RedLauncherClient.MODULES.list().stream()
                .filter(state -> state.id().equals("hud.coordinates"))
                .findFirst()
                .orElseThrow(() -> new IllegalStateException("Coordinates module is not registered"));
        String format = setting(module, "format");
        String text = format.equals("block")
                ? String.format(Locale.ROOT, "BLOCK %d, %d, %d",
                        blockX(client, preview), blockY(client, preview), blockZ(client, preview))
                : String.format(Locale.ROOT, "XYZ %d, %d, %d",
                        coord(client, preview, 'x'), coord(client, preview, 'y'), coord(client, preview, 'z'));
        int textColor = parseColor(setting(module, "color"));
        boolean background = Boolean.parseBoolean(setting(module, "background"));
        boolean pixelFont = "pixel".equals(setting(module, "font"));

        graphics.pose().pushMatrix();
        graphics.pose().translate(layout.x(), layout.y());
        graphics.pose().scale(layout.scale(), layout.scale());
        int width = Math.max(1, Math.round(layout.width()));
        int height = Math.max(1, Math.round(layout.height()));
        if (background) {
            fillRounded(graphics, 0, 0, width, height, layout.cornerRadius(), withOpacity(layout.colorArgb(), layout.opacity()));
        }
        if (pixelFont) {
            PixelFont.draw(graphics, text, 4, 3, textColor, 1);
        } else {
            graphics.drawString(client.font, text, 4, 3, textColor);
        }
        graphics.pose().popMatrix();
    }

    private static String setting(ModuleManager.ModuleState module, String id) {
        return module.settings().stream()
                .filter(setting -> setting.definition().id().equals(id))
                .map(ModuleManager.SettingState::value)
                .findFirst()
                .orElseThrow(() -> new IllegalStateException("Coordinates setting not found: " + id));
    }

    private static int coord(Minecraft client, boolean preview, char axis) {
        if (preview || client.player == null) {
            return switch (axis) {
                case 'x' -> 128;
                case 'y' -> 64;
                default -> -32;
            };
        }
        Vec3 position = client.player.position();
        return (int) Math.floor(switch (axis) {
            case 'x' -> position.x;
            case 'y' -> position.y;
            default -> position.z;
        });
    }

    private static int blockX(Minecraft client, boolean preview) {
        return preview || client.player == null ? 128 : client.player.blockPosition().getX();
    }

    private static int blockY(Minecraft client, boolean preview) {
        return preview || client.player == null ? 64 : client.player.blockPosition().getY();
    }

    private static int blockZ(Minecraft client, boolean preview) {
        return preview || client.player == null ? -32 : client.player.blockPosition().getZ();
    }

    private static int parseColor(String color) {
        return (int) (0xFF000000L | Long.parseLong(color.substring(1), 16) & 0x00FFFFFFL);
    }

    private static int withOpacity(int argb, float opacity) {
        int alpha = Math.round(((argb >>> 24) & 0xFF) * opacity);
        return (argb & 0x00FFFFFF) | (alpha << 24);
    }

    private static void fillRounded(GuiGraphics graphics, int x, int y, int width, int height,
                                    float radius, int color) {
        int rounded = Math.max(0, Math.min(Math.round(radius), Math.min(width, height) / 2));
        if (rounded == 0) {
            graphics.fill(x, y, x + width, y + height, color);
            return;
        }
        for (int row = 0; row < height; row++) {
            int inset = 0;
            if (row < rounded) {
                inset = rounded - (int) Math.sqrt(rounded * rounded - (rounded - row) * (rounded - row));
            } else if (row >= height - rounded) {
                int distance = row - (height - rounded - 1);
                inset = rounded - (int) Math.sqrt(rounded * rounded - distance * distance);
            }
            graphics.fill(x + inset, y + row, x + width - inset, y + row + 1, color);
        }
    }
}
