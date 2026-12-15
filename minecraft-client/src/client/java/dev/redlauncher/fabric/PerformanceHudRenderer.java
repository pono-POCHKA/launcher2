package dev.redlauncher.fabric;

import dev.redlauncher.core.HudLayout;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiGraphics;

import java.util.List;
import java.util.Locale;

final class PerformanceHudRenderer {
    private static final int TEXT = 0xFFF3F3F3;
    private static final int RED = 0xFFFF646B;

    private PerformanceHudRenderer() {
    }

    static void render(GuiGraphics graphics) {
        PerformanceRuntime runtime = RedLauncherClient.PERFORMANCE;
        if (runtime == null || RedLauncherClient.MODULES == null) {
            return;
        }
        Minecraft client = Minecraft.getInstance();
        runtime.recordFrame(client);
        if (RedLauncherClient.MODULES.isEnabled("performance.frame-time-monitor")) {
            long frameTime = runtime.frameTimeNanos();
            String value = frameTime <= 0
                    ? "Frame time: sampling..."
                    : String.format(Locale.ROOT, "Frame time: %.2f ms  FPS: %d",
                    frameTime / 1_000_000.0, client.getFps());
            drawLine(graphics, client, "performance.frame-time-monitor", value, TEXT);
        }
        if (RedLauncherClient.MODULES.isEnabled("performance.fps-graph")) {
            drawGraph(graphics, client, runtime.frameTimes());
        }
        if (RedLauncherClient.MODULES.isEnabled("performance.ram-monitor")) {
            Runtime memory = Runtime.getRuntime();
            long usedMiB = (memory.totalMemory() - memory.freeMemory()) / 1024 / 1024;
            long maxMiB = memory.maxMemory() / 1024 / 1024;
            drawLine(graphics, client, "performance.ram-monitor",
                    String.format(Locale.ROOT, "JVM RAM: %d / %d MiB", usedMiB, maxMiB), TEXT);
        }
    }

    private static void drawLine(GuiGraphics graphics, Minecraft client, String id, String text, int color) {
        HudLayout layout = RedLauncherClient.HUD_LAYOUTS.get(id);
        if (!layout.visible()) {
            return;
        }
        graphics.pose().pushMatrix();
        graphics.pose().translate(layout.x(), layout.y());
        graphics.pose().scale(layout.scale(), layout.scale());
        drawBackground(graphics, layout);
        graphics.drawString(client.font, text, 4, 4, color);
        graphics.pose().popMatrix();
    }

    private static void drawGraph(GuiGraphics graphics, Minecraft client, List<Long> frameTimes) {
        HudLayout layout = RedLauncherClient.HUD_LAYOUTS.get("performance.fps-graph");
        if (!layout.visible()) {
            return;
        }
        graphics.pose().pushMatrix();
        graphics.pose().translate(layout.x(), layout.y());
        graphics.pose().scale(layout.scale(), layout.scale());
        drawBackground(graphics, layout);
        graphics.drawString(client.font, "Frame time (ms)", 4, 3, TEXT);

        int graphLeft = 4;
        int graphTop = 15;
        int graphWidth = Math.max(1, Math.round(layout.width()) - 8);
        int graphHeight = Math.max(1, Math.round(layout.height()) - 19);
        graphics.fill(graphLeft, graphTop + graphHeight - 1, graphLeft + graphWidth,
                graphTop + graphHeight, 0xFF606068);
        int count = Math.min(frameTimes.size(), graphWidth);
        int start = frameTimes.size() - count;
        for (int index = 0; index < count; index++) {
            double milliseconds = frameTimes.get(start + index) / 1_000_000.0;
            int height = Math.max(1, Math.min(graphHeight,
                    (int) Math.round(milliseconds / 50.0 * graphHeight)));
            int x = graphLeft + graphWidth - count + index;
            graphics.fill(x, graphTop + graphHeight - height, x + 1,
                    graphTop + graphHeight, milliseconds > 33.3 ? RED : 0xFF75D88B);
        }
        graphics.pose().popMatrix();
    }

    private static void drawBackground(GuiGraphics graphics, HudLayout layout) {
        int alpha = Math.round(((layout.colorArgb() >>> 24) & 0xFF) * layout.opacity());
        int background = (layout.colorArgb() & 0x00FFFFFF) | (alpha << 24);
        graphics.fill(0, 0, Math.round(layout.width()), Math.round(layout.height()), background);
    }
}
