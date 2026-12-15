package dev.redlauncher.fabric;

import dev.redlauncher.core.HudLayout;
import dev.redlauncher.core.HudPresetManager;
import net.minecraft.client.gui.GuiGraphics;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.components.EditBox;
import net.minecraft.client.input.MouseButtonEvent;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.network.chat.Component;

import java.util.List;
import java.util.Locale;

final class HudEditorScreen extends Screen {
    private static final int RED = 0xFFE53945;
    private static final int TEXT = 0xFFF2F2F2;
    private static final int MUTED = 0xFF999999;
    private static final int[] BACKGROUND_COLORS = {
            0xCC101010, 0xCC260F12, 0xCC15211A, 0xCC13202A, 0xCC251D0E
    };

    private EditBox presetName;
    private boolean dragging;
    private boolean snapping = true;
    private double dragOffsetX;
    private double dragOffsetY;
    private String status = "Drag the preview to position it";

    HudEditorScreen() {
        super(Component.literal("RED LAUNCHER HUD EDITOR"));
    }

    @Override
    protected void init() {
        presetName = new EditBox(font, 24, 76, 174, 22, Component.literal("Preset name"));
        presetName.setHint(Component.literal("Preset name"));
        addRenderableWidget(presetName);
        addRenderableWidget(Button.builder(Component.literal("Save preset"), button -> savePreset())
                .bounds(204, 76, 104, 22).build());
        addRenderableWidget(Button.builder(Component.literal("Back to Mod Menu"), button ->
                minecraft.setScreen(new ModMenuScreen())).bounds(width - 188, 76, 164, 22).build());

        List<HudPresetManager.HudPreset> presets = RedLauncherClient.HUD_PRESETS.list();
        int presetX = 330;
        int presetWidth = Math.min(115, Math.max(70, (width - presetX - 210) / Math.max(1, Math.min(4, presets.size())) - 6));
        for (int index = 0; index < Math.min(4, presets.size()); index++) {
            HudPresetManager.HudPreset preset = presets.get(index);
            int x = presetX + index * (presetWidth + 6);
            addRenderableWidget(Button.builder(Component.literal(preset.name()), button -> {
                try {
                    RedLauncherClient.HUD_PRESETS.apply(preset.id());
                    status = "Applied preset: " + preset.name();
                } catch (RuntimeException error) {
                    status = "Could not apply preset: " + error.getMessage();
                }
            }).bounds(x, 76, presetWidth, 22).build());
        }

        String[] firstRow = {"Visible", "Scale -", "Scale +", "Opacity -", "Opacity +", "Color"};
        Runnable[] firstActions = {
                this::toggleVisibility,
                () -> changeScale(-0.1f),
                () -> changeScale(0.1f),
                () -> changeOpacity(-0.1f),
                () -> changeOpacity(0.1f),
                this::cycleBackgroundColor
        };
        addControlRow(firstRow, firstActions, height - 82, 6);

        String[] secondRow = {"Radius -", "Radius +", "Font", "Snap", "Reset"};
        Runnable[] secondActions = {
                () -> changeRadius(-1),
                () -> changeRadius(1),
                this::toggleFont,
                this::toggleSnapping,
                this::resetLayout
        };
        addControlRow(secondRow, secondActions, height - 50, 5);
    }

    @Override
    public void render(GuiGraphics graphics, int mouseX, int mouseY, float delta) {
        super.render(graphics, mouseX, mouseY, delta);
        graphics.fill(18, 110, width - 18, height - 116, 0xF2111111);
        graphics.drawString(font, "HUD EDITOR", 28, 36, RED);
        graphics.drawString(font, "Coordinates", 28, 53, TEXT);
        graphics.drawString(font, "Drag the card. Changes save automatically.", 132, 53, MUTED);
        graphics.drawString(font, status, 28, height - 112, MUTED);

        HudLayout layout = layout();
        int x = Math.round(layout.x());
        int y = Math.round(layout.y());
        int boxWidth = Math.round(layout.width() * layout.scale());
        int boxHeight = Math.round(layout.height() * layout.scale());
        int border = layout.visible() ? RED : 0xFF777777;
        graphics.fill(x - 2, y - 2, x + boxWidth + 2, y, border);
        graphics.fill(x - 2, y + boxHeight, x + boxWidth + 2, y + boxHeight + 2, border);
        graphics.fill(x - 2, y, x, y + boxHeight, border);
        graphics.fill(x + boxWidth, y, x + boxWidth + 2, y + boxHeight, border);
        CoordinatesHudRenderer.drawPreview(graphics);
    }

    @Override
    public boolean mouseClicked(MouseButtonEvent event, boolean doubleClick) {
        double mouseX = event.x();
        double mouseY = event.y();
        int button = event.button();
        if (button == 0) {
            HudLayout layout = layout();
            double left = layout.x();
            double top = layout.y();
            double right = left + layout.width() * layout.scale();
            double bottom = top + layout.height() * layout.scale();
            if (mouseX >= left && mouseX <= right && mouseY >= top && mouseY <= bottom) {
                dragging = true;
                dragOffsetX = mouseX - layout.x();
                dragOffsetY = mouseY - layout.y();
                return true;
            }
        }
        return super.mouseClicked(event, doubleClick);
    }

    @Override
    public boolean mouseDragged(MouseButtonEvent event, double dragX, double dragY) {
        if (event.button() == 0 && dragging) {
            double mouseX = event.x();
            double mouseY = event.y();
            float x = (float) (mouseX - dragOffsetX);
            float y = (float) (mouseY - dragOffsetY);
            if (snapping) {
                x = Math.round(x / 8f) * 8f;
                y = Math.round(y / 8f) * 8f;
            }
            try {
                RedLauncherClient.HUD_LAYOUTS.move("coordinates", x, y, width, height);
                status = "Position: " + Math.round(layout().x()) + ", " + Math.round(layout().y());
            } catch (RuntimeException error) {
                status = "Could not move HUD: " + error.getMessage();
            }
            return true;
        }
        return super.mouseDragged(event, dragX, dragY);
    }

    @Override
    public boolean mouseReleased(MouseButtonEvent event) {
        dragging = false;
        return super.mouseReleased(event);
    }

    private void addControlRow(String[] labels, Runnable[] actions, int y, int count) {
        int gap = 6;
        int available = width - 48 - gap * (count - 1);
        int controlWidth = Math.max(58, available / count);
        int startX = 24;
        for (int index = 0; index < count; index++) {
            int x = startX + index * (controlWidth + gap);
            Runnable action = actions[index];
            addRenderableWidget(Button.builder(Component.literal(labels[index]), button -> action.run())
                    .bounds(x, y, controlWidth, 24).build());
        }
    }

    private void toggleVisibility() {
        update(layout -> new HudLayout(layout.x(), layout.y(), layout.width(), layout.height(), layout.scale(),
                layout.opacity(), layout.colorArgb(), layout.cornerRadius(), !layout.visible()));
    }

    private void changeScale(float difference) {
        update(layout -> new HudLayout(layout.x(), layout.y(), layout.width(), layout.height(),
                clamp(layout.scale() + difference, 0.1f, 4), layout.opacity(), layout.colorArgb(),
                layout.cornerRadius(), layout.visible()));
    }

    private void changeOpacity(float difference) {
        update(layout -> new HudLayout(layout.x(), layout.y(), layout.width(), layout.height(), layout.scale(),
                clamp(layout.opacity() + difference, 0, 1), layout.colorArgb(), layout.cornerRadius(),
                layout.visible()));
    }

    private void changeRadius(float difference) {
        update(layout -> new HudLayout(layout.x(), layout.y(), layout.width(), layout.height(), layout.scale(),
                layout.opacity(), layout.colorArgb(), clamp(layout.cornerRadius() + difference, 0, 10),
                layout.visible()));
    }

    private void cycleBackgroundColor() {
        update(layout -> {
            int current = -1;
            for (int index = 0; index < BACKGROUND_COLORS.length; index++) {
                if (BACKGROUND_COLORS[index] == layout.colorArgb()) {
                    current = index;
                    break;
                }
            }
            return new HudLayout(layout.x(), layout.y(), layout.width(), layout.height(), layout.scale(),
                    layout.opacity(), BACKGROUND_COLORS[(current + 1) % BACKGROUND_COLORS.length],
                    layout.cornerRadius(), layout.visible());
        });
    }

    private void toggleFont() {
        String current = RedLauncherClient.MODULES.list().stream()
                .filter(module -> module.id().equals("hud.coordinates"))
                .flatMap(module -> module.settings().stream())
                .filter(setting -> setting.definition().id().equals("font"))
                .map(setting -> setting.value())
                .findFirst()
                .orElse("minecraft");
        String next = current.equals("pixel") ? "minecraft" : "pixel";
        try {
            RedLauncherClient.MODULES.setSetting("hud.coordinates", "font", next);
            status = "Font: " + next;
        } catch (RuntimeException error) {
            status = "Could not change font: " + error.getMessage();
        }
    }

    private void toggleSnapping() {
        snapping = !snapping;
        status = snapping ? "Position snapping enabled (8 px)" : "Position snapping disabled";
    }

    private void resetLayout() {
        try {
            RedLauncherClient.HUD_LAYOUTS.reset("coordinates");
            status = "HUD layout reset to defaults";
        } catch (RuntimeException error) {
            status = "Could not reset layout: " + error.getMessage();
        }
    }

    private void savePreset() {
        String name = presetName.getValue().trim();
        if (name.isEmpty()) {
            status = "Enter a preset name first";
            return;
        }
        String suffix = name.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9._-]+", "-")
                .replaceAll("^[.-]+|[.-]+$", "");
        String id = "preset-" + (suffix.isEmpty() ? Long.toString(System.currentTimeMillis(), 36) : suffix);
        try {
            RedLauncherClient.HUD_PRESETS.save(id, name);
            status = "Saved HUD preset: " + name;
            clearWidgets();
            init();
        } catch (RuntimeException error) {
            status = "Could not save preset: " + error.getMessage();
        }
    }

    private void update(java.util.function.UnaryOperator<HudLayout> change) {
        try {
            RedLauncherClient.HUD_LAYOUTS.update("coordinates", change.apply(layout()));
        } catch (RuntimeException error) {
            status = "Could not update layout: " + error.getMessage();
        }
    }

    private HudLayout layout() {
        return RedLauncherClient.HUD_LAYOUTS.get("coordinates");
    }

    private static float clamp(float value, float minimum, float maximum) {
        return Math.max(minimum, Math.min(maximum, value));
    }
}
