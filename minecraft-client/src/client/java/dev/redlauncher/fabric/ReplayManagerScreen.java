package dev.redlauncher.fabric;

import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiGraphics;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.input.MouseButtonEvent;
import net.minecraft.network.chat.Component;

import java.io.IOException;
import java.util.List;
import java.util.Locale;

final class ReplayManagerScreen extends Screen {
    private static final int RED = 0xFFE53945;
    private static final int TEXT = 0xFFF2F2F2;
    private static final int MUTED = 0xFF999999;
    private final ReplayManager replays = RedLauncherClient.REPLAYS;
    private List<ReplayManager.ReplayInfo> recordings = List.of();
    private String selectedId;
    private String status = "";
    private int scrollOffset;
    private Button recordButton;

    ReplayManagerScreen() {
        super(Component.literal("RED LAUNCHER REPLAY MANAGER"));
    }

    @Override
    protected void init() {
        recordButton = Button.builder(Component.literal(recordLabel()), button -> record())
                .bounds(24, 76, 128, 24).build();
        addRenderableWidget(recordButton);
        addRenderableWidget(Button.builder(Component.literal("Play selected"), button -> playSelected())
                .bounds(160, 76, 112, 24).build());
        addRenderableWidget(Button.builder(Component.literal("Delete"), button -> deleteSelected())
                .bounds(280, 76, 72, 24).build());
        addRenderableWidget(Button.builder(Component.literal("Refresh"), button -> refresh())
                .bounds(360, 76, 80, 24).build());
        addRenderableWidget(Button.builder(Component.literal("Back"), button ->
                minecraft.setScreen(new FeatureToolsScreen())).bounds(width - 104, 76, 80, 24).build());
        refresh();
    }

    @Override
    public void render(GuiGraphics graphics, int mouseX, int mouseY, float delta) {
        renderBackground(graphics, mouseX, mouseY, delta);
        graphics.fill(18, 30, width - 18, height - 24, 0xF2111111);
        graphics.drawString(font, "REPLAY MANAGER", 28, 42, RED);
        graphics.drawString(font, "Capture: 5 min max · Storage: 500 MiB · 5 samples/sec · Up to 128 nearby entities",
                28, 58, MUTED);
        graphics.drawString(font, "Entity snapshots only; no packet capture, block/world reconstruction or free camera.",
                28, 98, MUTED);
        graphics.drawString(font, status.isBlank() ? replays.status() : status, 28, height - 42, TEXT);
        drawRecordings(graphics);
        recordButton.setMessage(Component.literal(recordLabel()));
        super.render(graphics, mouseX, mouseY, delta);
    }

    @Override
    public boolean mouseClicked(MouseButtonEvent event, boolean doubleClick) {
        if (event.button() == 0 && event.x() < width - 32 && event.y() >= 118 && event.y() < height - 58) {
            int row = scrollOffset + (int) ((event.y() - 118) / 30);
            if (row >= 0 && row < recordings.size()) {
                selectedId = recordings.get(row).id();
                return true;
            }
        }
        return super.mouseClicked(event, doubleClick);
    }

    @Override
    public boolean mouseScrolled(double mouseX, double mouseY, double horizontalAmount, double verticalAmount) {
        if (mouseY >= 118 && mouseY < height - 58) {
            int rows = Math.max(1, (height - 190) / 30);
            scrollOffset = Math.max(0, Math.min(Math.max(0, recordings.size() - rows),
                    scrollOffset - (int) Math.signum(verticalAmount)));
            return true;
        }
        return super.mouseScrolled(mouseX, mouseY, horizontalAmount, verticalAmount);
    }

    private void drawRecordings(GuiGraphics graphics) {
        int rows = Math.max(1, (height - 190) / 30);
        scrollOffset = Math.min(scrollOffset, Math.max(0, recordings.size() - rows));
        for (int row = 0; row < rows && scrollOffset + row < recordings.size(); row++) {
            ReplayManager.ReplayInfo info = recordings.get(scrollOffset + row);
            int top = 118 + row * 30;
            boolean selected = info.id().equals(selectedId);
            graphics.fill(28, top, width - 28, top + 26, selected ? 0xFF302022 : 0xFF202020);
            if (selected) {
                graphics.fill(28, top, 31, top + 26, RED);
            }
            String size = String.format(Locale.ROOT, "%.1f MiB", info.sizeBytes() / 1_048_576.0);
            graphics.drawString(font, info.id(), 40, top + 8, TEXT);
            graphics.drawString(font, size, width - 112, top + 8, MUTED);
        }
        if (recordings.isEmpty()) {
            graphics.drawString(font, "No recordings saved yet.", 40, 128, MUTED);
        }
    }

    private void record() {
        try {
            if (replays.isRecording()) {
                replays.stopRecording();
            } else {
                replays.startRecording(Minecraft.getInstance());
            }
            refresh();
        } catch (IOException | RuntimeException error) {
            status = "Replay action failed: " + error.getMessage();
        }
    }

    private void playSelected() {
        if (selectedId == null) {
            status = "Select a replay first";
            return;
        }
        try {
            ReplayManager.Recording recording = replays.load(selectedId);
            minecraft.setScreen(new ReplayViewerScreen(recording));
        } catch (IOException | RuntimeException error) {
            status = "Could not load replay: " + error.getMessage();
        }
    }

    private void deleteSelected() {
        if (selectedId == null) {
            status = "Select a replay first";
            return;
        }
        try {
            replays.delete(selectedId);
            selectedId = null;
            refresh();
        } catch (IOException | RuntimeException error) {
            status = "Could not delete replay: " + error.getMessage();
        }
    }

    private void refresh() {
        try {
            recordings = replays.list();
            if (recordings.stream().noneMatch(info -> info.id().equals(selectedId))) {
                selectedId = recordings.isEmpty() ? null : recordings.getFirst().id();
            }
            status = "";
        } catch (IOException error) {
            status = "Could not list recordings: " + error.getMessage();
        }
    }

    private String recordLabel() {
        return replays.isRecording() ? "Stop recording" : "Start recording";
    }
}
