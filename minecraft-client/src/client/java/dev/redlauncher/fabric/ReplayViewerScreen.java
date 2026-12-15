package dev.redlauncher.fabric;

import net.minecraft.client.gui.GuiGraphics;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.input.MouseButtonEvent;
import net.minecraft.network.chat.Component;

import java.util.List;
import java.util.Locale;

final class ReplayViewerScreen extends Screen {
    private static final double[] SPEEDS = {0.25, 0.5, 1, 2, 4};
    private static final int RED = 0xFFE53945;
    private static final int GREEN = 0xFF75D88B;
    private static final int TEXT = 0xFFF2F2F2;
    private static final int MUTED = 0xFF999999;
    private final ReplayManager.Recording recording;
    private double positionMillis;
    private double speed = 1;
    private boolean playing = true;
    private boolean scrubbing;
    private long lastTickNanos = System.nanoTime();
    private Button playbackButton;
    private Button speedButton;

    ReplayViewerScreen(ReplayManager.Recording recording) {
        super(Component.literal("RED LAUNCHER REPLAY VIEWER"));
        this.recording = recording;
    }

    @Override
    protected void init() {
        playbackButton = Button.builder(Component.literal("Pause"), button -> {
            playing = !playing;
            button.setMessage(Component.literal(playing ? "Pause" : "Play"));
        }).bounds(24, 76, 72, 24).build();
        addRenderableWidget(playbackButton);
        speedButton = Button.builder(Component.literal(speedLabel()), button -> {
            speed = nextSpeed(speed);
            button.setMessage(Component.literal(speedLabel()));
        }).bounds(104, 76, 82, 24).build();
        addRenderableWidget(speedButton);
        addRenderableWidget(Button.builder(Component.literal("Back to recordings"), button ->
                minecraft.setScreen(new ReplayManagerScreen())).bounds(width - 170, 76, 146, 24).build());
    }

    @Override
    public void tick() {
        super.tick();
        long now = System.nanoTime();
        long elapsed = now - lastTickNanos;
        lastTickNanos = now;
        if (playing && !scrubbing) {
            positionMillis += elapsed / 1_000_000.0 * speed;
            if (positionMillis >= recording.durationMillis()) {
                positionMillis = recording.durationMillis();
                playing = false;
                playbackButton.setMessage(Component.literal("Play"));
            }
        }
    }

    @Override
    public void render(GuiGraphics graphics, int mouseX, int mouseY, float delta) {
        renderBackground(graphics, mouseX, mouseY, delta);
        graphics.fill(18, 30, width - 18, height - 24, 0xF2111111);
        graphics.drawString(font, "ENTITY SNAPSHOT REPLAY  ·  " + recording.dimension(), 28, 42, RED);
        ReplayManager.Frame frame = currentFrame();
        graphics.drawString(font,
                "Local position: " + format(frame.playerX()) + ", " + format(frame.playerY()) + ", "
                        + format(frame.playerZ()) + "  ·  Entities: " + frame.entities().size()
                        + "  ·  " + formatTime(positionMillis) + " / " + formatTime(recording.durationMillis()),
                28, 58, TEXT);
        drawMap(graphics, frame);
        drawTimeline(graphics);
        speedButton.setMessage(Component.literal(speedLabel()));
        super.render(graphics, mouseX, mouseY, delta);
    }

    @Override
    public boolean mouseClicked(MouseButtonEvent event, boolean doubleClick) {
        if (event.button() == 0 && event.y() >= height - 96 && event.y() <= height - 66) {
            scrubbing = true;
            seek(event.x());
            return true;
        }
        return super.mouseClicked(event, doubleClick);
    }

    @Override
    public boolean mouseDragged(MouseButtonEvent event, double dragX, double dragY) {
        if (event.button() == 0 && scrubbing) {
            seek(event.x());
            return true;
        }
        return super.mouseDragged(event, dragX, dragY);
    }

    @Override
    public boolean mouseReleased(MouseButtonEvent event) {
        scrubbing = false;
        return super.mouseReleased(event);
    }

    private void drawMap(GuiGraphics graphics, ReplayManager.Frame frame) {
        int left = 28;
        int top = 100;
        int right = width - 28;
        int bottom = height - 112;
        graphics.fill(left, top, right, bottom, 0xFF171717);
        graphics.drawString(font, "Top-down entity positions · 64-block local view · no world/block replay",
                left + 10, top + 8, MUTED);
        int centerX = (left + right) / 2;
        int centerY = (top + bottom) / 2;
        int radius = Math.max(24, Math.min(right - left, bottom - top) / 2 - 28);
        graphics.fill(centerX - 1, centerY - radius, centerX + 1, centerY + radius, 0xFF353535);
        graphics.fill(centerX - radius, centerY - 1, centerX + radius, centerY + 1, 0xFF353535);
        graphics.fill(centerX - 4, centerY - 4, centerX + 5, centerY + 5, RED);
        double scale = radius / 32.0;
        for (ReplayManager.EntitySnapshot entity : frame.entities()) {
            double dx = entity.x() - frame.playerX();
            double dz = entity.z() - frame.playerZ();
            if (Math.abs(dx) > 32 || Math.abs(dz) > 32) {
                continue;
            }
            int x = centerX + (int) Math.round(dx * scale);
            int y = centerY + (int) Math.round(dz * scale);
            graphics.fill(x - 2, y - 2, x + 3, y + 3, GREEN);
            graphics.drawString(font, truncate(entity.name(), 14), x + 4, y - 4, TEXT);
        }
    }

    private void drawTimeline(GuiGraphics graphics) {
        int left = 24;
        int right = width - 24;
        int y = height - 82;
        graphics.fill(left, y, right, y + 6, 0xFF4A4A4A);
        double duration = Math.max(1, recording.durationMillis());
        int cursor = left + (int) Math.round((right - left) * positionMillis / duration);
        graphics.fill(left, y, cursor, y + 6, RED);
        graphics.fill(cursor - 2, y - 3, cursor + 3, y + 10, TEXT);
        graphics.drawString(font, "Drag timeline to seek", left, y + 15, MUTED);
    }

    private ReplayManager.Frame currentFrame() {
        List<ReplayManager.Frame> frames = recording.frames();
        ReplayManager.Frame selected = frames.getFirst();
        for (ReplayManager.Frame frame : frames) {
            if (frame.elapsedMillis() > positionMillis) {
                break;
            }
            selected = frame;
        }
        return selected;
    }

    private void seek(double mouseX) {
        int left = 24;
        int right = width - 24;
        double ratio = Math.max(0, Math.min(1, (mouseX - left) / (right - left)));
        positionMillis = recording.durationMillis() * ratio;
        lastTickNanos = System.nanoTime();
    }

    private String speedLabel() {
        return String.format(Locale.ROOT, "%.2gx", speed);
    }

    private double nextSpeed(double current) {
        for (int index = 0; index < SPEEDS.length; index++) {
            if (SPEEDS[index] == current) {
                return SPEEDS[(index + 1) % SPEEDS.length];
            }
        }
        return 1;
    }

    private static String format(double value) {
        return String.format(Locale.ROOT, "%.1f", value);
    }

    private static String formatTime(double millis) {
        long totalSeconds = (long) (millis / 1_000);
        return String.format(Locale.ROOT, "%02d:%02d.%1d", totalSeconds / 60, totalSeconds % 60,
                (long) (millis / 100) % 10);
    }

    private static String truncate(String value, int maximum) {
        return value.length() <= maximum ? value : value.substring(0, maximum - 1) + "…";
    }
}
