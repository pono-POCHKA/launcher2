package dev.redlauncher.fabric;

import dev.redlauncher.core.HudLayout;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiGraphics;

import java.util.List;

final class SocialHudRenderer {
    private static final int TEXT = 0xFFF3F3F3;
    private static final int GREEN = 0xFF75D88B;

    private SocialHudRenderer() {
    }

    static void render(GuiGraphics graphics) {
        if (RedLauncherClient.SOCIAL == null || RedLauncherClient.MODULES == null) {
            return;
        }
        Minecraft client = Minecraft.getInstance();
        for (String id : List.of("social.online-status", "social.server-status", "social.notifications")) {
            if (!RedLauncherClient.MODULES.isEnabled(id)) {
                continue;
            }
            String text = switch (id) {
                case "social.online-status" -> "Status: " + RedLauncherClient.SOCIAL.localStatus();
                case "social.server-status" -> "Server: " + RedLauncherClient.SOCIAL.currentServer();
                case "social.notifications" -> RedLauncherClient.SOCIAL.notification();
                default -> "";
            };
            if (text.isBlank()) {
                continue;
            }
            HudLayout layout = RedLauncherClient.HUD_LAYOUTS.get(id);
            if (!layout.visible()) {
                continue;
            }
            graphics.pose().pushMatrix();
            graphics.pose().translate(layout.x(), layout.y());
            graphics.pose().scale(layout.scale(), layout.scale());
            int alpha = Math.round(((layout.colorArgb() >>> 24) & 0xFF) * layout.opacity());
            int background = (layout.colorArgb() & 0x00FFFFFF) | (alpha << 24);
            graphics.fill(0, 0, Math.round(layout.width()), Math.round(layout.height()), background);
            graphics.drawString(client.font, text, 4, 4,
                    "social.notifications".equals(id) ? GREEN : TEXT);
            graphics.pose().popMatrix();
        }
    }
}
