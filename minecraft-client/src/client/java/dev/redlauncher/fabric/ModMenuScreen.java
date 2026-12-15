package dev.redlauncher.fabric;

import dev.redlauncher.core.KeybindManager;
import dev.redlauncher.core.ModuleCategory;
import dev.redlauncher.core.ModuleManager;
import dev.redlauncher.core.ModuleSetting;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiGraphics;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.components.EditBox;
import net.minecraft.client.input.KeyEvent;
import net.minecraft.client.input.MouseButtonEvent;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.network.chat.Component;
import org.lwjgl.glfw.GLFW;

import java.awt.FileDialog;
import java.awt.Frame;
import java.awt.EventQueue;
import java.io.File;
import java.io.IOException;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

final class ModMenuScreen extends Screen {
    private static final int PANEL = 0xF2111111;
    private static final int PANEL_LIGHT = 0xFF1B1B1B;
    private static final int RED = 0xFFE53945;
    private static final int TEXT = 0xFFF2F2F2;
    private static final int MUTED = 0xFF999999;
    private static final String[] COLOR_OPTIONS = {"#FFFFFF", "#FF5A5F", "#FFB347", "#74D680", "#61A8FF"};

    private ModuleCategory category;
    private boolean favoritesOnly;
    private boolean enabledOnly;
    private String selectedId;
    private String bindingModuleId;
    private String activeSliderId;
    private int scrollOffset;
    private String status = "Right Shift opens this menu";
    private EditBox searchBox;

    ModMenuScreen() {
        super(Component.literal("RED LAUNCHER MOD MENU"));
    }

    @Override
    protected void init() {
        int moduleX = 190;
        searchBox = new EditBox(font, moduleX, 78, 230, 22, Component.literal("Search modules"));
        searchBox.setHint(Component.literal("Search modules..."));
        addRenderableWidget(searchBox);
        addRenderableWidget(Button.builder(Component.literal(favoritesLabel()), button -> {
            favoritesOnly = !favoritesOnly;
            button.setMessage(Component.literal(favoritesLabel()));
            scrollOffset = 0;
        }).bounds(moduleX + 236, 78, 78, 22).build());
        addRenderableWidget(Button.builder(Component.literal(enabledLabel()), button -> {
            enabledOnly = !enabledOnly;
            button.setMessage(Component.literal(enabledLabel()));
            scrollOffset = 0;
        }).bounds(moduleX + 318, 78, 82, 22).build());
        addRenderableWidget(Button.builder(Component.literal("HUD Editor"), button ->
                Minecraft.getInstance().setScreen(new HudEditorScreen())).bounds(width - 235, 78, 74, 22).build());
        addRenderableWidget(Button.builder(Component.literal("Export"), button -> chooseConfigFile(true))
                .bounds(width - 155, 78, 66, 22).build());
        addRenderableWidget(Button.builder(Component.literal("Import"), button -> chooseConfigFile(false))
                .bounds(width - 80, 78, 66, 22).build());
        addRenderableWidget(Button.builder(Component.literal("Client Tools"), button ->
                Minecraft.getInstance().setScreen(new FeatureToolsScreen()))
                .bounds(34, height - 80, 138, 22).build());
    }

    @Override
    public void render(GuiGraphics graphics, int mouseX, int mouseY, float delta) {
        super.render(graphics, mouseX, mouseY, delta);
        graphics.fill(18, 120, width - 18, height - 20, PANEL);
        graphics.fill(28, 120, 178, height - 32, PANEL_LIGHT);
        graphics.fill(184, 120, 466, height - 32, PANEL_LIGHT);
        graphics.fill(472, 120, width - 28, height - 32, PANEL_LIGHT);

        drawText(graphics, "RED LAUNCHER", 34, 43, RED);
        drawText(graphics, "MOD MENU  /  FABRIC 1.21.11", 34, 61, MUTED);
        drawText(graphics, "CATEGORIES", 40, 128, RED);
        drawCategories(graphics);
        drawModules(graphics);
        drawSelectedModule(graphics);
        drawText(graphics, status, 34, height - 42, MUTED);
        drawText(graphics, "ESC  Close", width - 108, height - 42, MUTED);
    }

    @Override
    public boolean mouseClicked(MouseButtonEvent event, boolean doubleClick) {
        double mouseX = event.x();
        double mouseY = event.y();
        int button = event.button();
        if (button == 0) {
            if (mouseX >= 28 && mouseX <= 178 && mouseY >= 148 && mouseY < height - 42) {
                int index = (int) ((mouseY - 148) / 28);
                if (index == 0) {
                    category = null;
                } else if (index <= ModuleCategory.values().length) {
                    category = ModuleCategory.values()[index - 1];
                }
                scrollOffset = 0;
                return true;
            }

            List<dev.redlauncher.core.ModMenuService.ModuleCard> modules = filteredModules();
            int row = (int) ((mouseY - 138) / 38);
            int index = scrollOffset + row;
            int visibleRows = Math.max(1, (height - 180) / 38);
            if (mouseX >= 190 && mouseX <= 460 && mouseY >= 138 && row < visibleRows
                    && index >= 0 && index < modules.size()) {
                int relativeX = (int) mouseX - 190;
                String moduleId = modules.get(index).module().id();
                if (relativeX >= 254) {
                    try {
                        boolean enabled = RedLauncherClient.MODULES.toggle(moduleId);
                        status = enabled ? "Enabled " + moduleId : "Disabled " + moduleId;
                    } catch (RuntimeException error) {
                        status = "Could not toggle module: " + error.getMessage();
                    }
                } else if (relativeX >= 235) {
                    try {
                        status = RedLauncherClient.MENU.toggleFavorite(moduleId)
                                ? "Added to favorites" : "Removed from favorites";
                    } catch (RuntimeException error) {
                        status = "Could not update favorite: " + error.getMessage();
                    }
                } else {
                    selectedId = moduleId;
                }
                return true;
            }

            ModuleManager.ModuleState selected = selectedModule();
            if (selected != null && mouseX >= 472 && mouseX <= width - 28 && mouseY >= 135) {
                int panelX = 490;
                if (mouseY >= 190 && mouseY <= 215) {
                    int controlWidth = controlWidth();
                    int secondControlX = 494 + controlWidth + 10;
                    int thirdControlX = secondControlX + controlWidth + 10;
                    if (mouseX < secondControlX) {
                        try {
                            boolean enabled = RedLauncherClient.MODULES.toggle(selected.id());
                            status = enabled ? "Enabled " + selected.name() : "Disabled " + selected.name();
                        } catch (RuntimeException error) {
                            status = "Could not toggle module: " + error.getMessage();
                        }
                    } else if (mouseX < thirdControlX) {
                        try {
                            status = RedLauncherClient.MENU.toggleFavorite(selected.id())
                                    ? "Added to favorites" : "Removed from favorites";
                        } catch (RuntimeException error) {
                            status = "Could not update favorite: " + error.getMessage();
                        }
                    } else if (mouseX <= thirdControlX + controlWidth) {
                        bindingModuleId = selected.id();
                        status = "Press a key to bind; Escape cancels";
                    }
                    return true;
                }

                int settingIndex = (int) ((mouseY - 232) / 58);
                if (settingIndex >= 0 && settingIndex < selected.settings().size()) {
                    ModuleManager.SettingState setting = selected.settings().get(settingIndex);
                    ModuleSetting definition = setting.definition();
                    if (definition.type() == ModuleSetting.Type.SLIDER) {
                        activeSliderId = selected.id() + ":" + definition.id();
                        updateSlider(setting, mouseX);
                        return true;
                    }
                    if (mouseX >= panelX + 240) {
                        cycleSetting(setting);
                        return true;
                    }
                }
            }
        }
        return super.mouseClicked(event, doubleClick);
    }

    @Override
    public boolean mouseDragged(MouseButtonEvent event, double dragX, double dragY) {
        ModuleManager.ModuleState selected = selectedModule();
        if (event.button() == 0 && activeSliderId != null && selected != null) {
            selected.settings().stream()
                    .filter(setting -> activeSliderId.equals(selected.id() + ":" + setting.definition().id()))
                    .findFirst()
                    .ifPresent(setting -> updateSlider(setting, event.x()));
            return true;
        }
        return super.mouseDragged(event, dragX, dragY);
    }

    @Override
    public boolean mouseReleased(MouseButtonEvent event) {
        activeSliderId = null;
        return super.mouseReleased(event);
    }

    @Override
    public boolean mouseScrolled(double mouseX, double mouseY, double horizontalAmount, double verticalAmount) {
        if (mouseX >= 190 && mouseX <= 460 && mouseY >= 138) {
            int maxOffset = Math.max(0, filteredModules().size() - Math.max(1, (height - 180) / 38));
            scrollOffset = Math.max(0, Math.min(maxOffset, scrollOffset - (int) Math.signum(verticalAmount)));
            return true;
        }
        return super.mouseScrolled(mouseX, mouseY, horizontalAmount, verticalAmount);
    }

    @Override
    public boolean keyPressed(KeyEvent event) {
        int keyCode = event.key();
        int modifiers = event.modifiers();
        if (bindingModuleId != null) {
            if (keyCode == GLFW.GLFW_KEY_ESCAPE) {
                bindingModuleId = null;
                status = "Keybind capture cancelled";
            } else if (keyCode == GLFW.GLFW_KEY_RIGHT_SHIFT || keyCode == GLFW.GLFW_KEY_LEFT_SHIFT
                    || keyCode == GLFW.GLFW_KEY_LEFT_CONTROL || keyCode == GLFW.GLFW_KEY_RIGHT_CONTROL
                    || keyCode == GLFW.GLFW_KEY_LEFT_ALT || keyCode == GLFW.GLFW_KEY_RIGHT_ALT) {
                status = "Choose a non-modifier key";
            } else {
                try {
                    RedLauncherClient.KEYBINDS.bind(bindingModuleId,
                            new KeybindManager.Keybind(keyCode, modifiers & 7));
                    status = "Keybind saved for " + bindingModuleId;
                    bindingModuleId = null;
                } catch (RuntimeException error) {
                    status = "Could not bind key: " + error.getMessage();
                }
            }
            return true;
        }
        return super.keyPressed(event);
    }

    private void drawCategories(GuiGraphics graphics) {
        List<String> categories = new ArrayList<>();
        categories.add("All modules");
        for (ModuleCategory value : ModuleCategory.values()) {
            categories.add(categoryName(value));
        }
        for (int index = 0; index < categories.size(); index++) {
            int y = 148 + index * 28;
            boolean selected = index == 0 ? category == null : category == ModuleCategory.values()[index - 1];
            if (selected) {
                graphics.fill(34, y - 4, 172, y + 20, 0xFF2A1618);
                graphics.fill(34, y - 4, 37, y + 20, RED);
            }
            drawText(graphics, categories.get(index), 44, y, selected ? TEXT : MUTED);
        }
    }

    private void drawModules(GuiGraphics graphics) {
        List<dev.redlauncher.core.ModMenuService.ModuleCard> modules = filteredModules();
        int visibleRows = Math.max(1, (height - 180) / 38);
        scrollOffset = Math.min(scrollOffset, Math.max(0, modules.size() - visibleRows));
        if (selectedId == null || modules.stream().noneMatch(card -> card.module().id().equals(selectedId))) {
            selectedId = modules.isEmpty() ? null : modules.get(0).module().id();
        }
        for (int row = 0; row < visibleRows; row++) {
            int index = scrollOffset + row;
            if (index >= modules.size()) {
                break;
            }
            var card = modules.get(index);
            int y = 138 + row * 38;
            boolean selected = card.module().id().equals(selectedId);
            graphics.fill(190, y, 460, y + 33, selected ? 0xFF302022 : 0xFF202020);
            if (selected) {
                graphics.fill(190, y, 193, y + 33, RED);
            }
            drawText(graphics, card.module().name(), 200, y + 5, TEXT);
            drawText(graphics, truncate(card.module().description(), 31), 200, y + 19, MUTED);
            drawText(graphics, card.favorite() ? "★" : "☆", 428, y + 9, card.favorite() ? RED : MUTED);
            drawText(graphics, card.module().enabled() ? "ON" : "OFF", 444, y + 9,
                    card.module().enabled() ? 0xFF74D680 : MUTED);
        }
        if (modules.isEmpty()) {
            drawText(graphics, "No modules match these filters.", 204, 148, MUTED);
        }
    }

    private void drawSelectedModule(GuiGraphics graphics) {
        ModuleManager.ModuleState selected = selectedModule();
        if (selected == null) {
            drawText(graphics, "No module selected", 494, 145, MUTED);
            return;
        }
        drawText(graphics, selected.name(), 494, 143, TEXT);
        drawText(graphics, selected.category().name() + "  ·  " + selected.id(), 494, 160, MUTED);
        drawText(graphics, truncate(selected.description(), 72), 494, 176, MUTED);
        int controlWidth = controlWidth();
        int secondControlX = 494 + controlWidth + 10;
        int thirdControlX = secondControlX + controlWidth + 10;
        drawControl(graphics, 494, 190, controlWidth, "Toggle", selected.enabled());
        drawControl(graphics, secondControlX, 190, controlWidth, "Favorite",
                RedLauncherClient.MENU.isFavorite(selected.id()));
        drawControl(graphics, thirdControlX, 190, controlWidth, bindingLabel(selected.id()),
                bindingModuleId != null);

        int y = 232;
        for (ModuleManager.SettingState setting : selected.settings()) {
            drawText(graphics, setting.definition().name(), 494, y, TEXT);
            drawText(graphics, setting.definition().description(), 494, y + 15, MUTED);
            if (setting.definition().type() == ModuleSetting.Type.SLIDER) {
                double minimum = setting.definition().minimum();
                double maximum = setting.definition().maximum();
                double value = Double.parseDouble(setting.value());
                int trackX = 494;
                int trackWidth = Math.max(40, width - 570);
                int trackY = y + 36;
                graphics.fill(trackX, trackY, trackX + trackWidth, trackY + 4, 0xFF3A3A3A);
                int progress = (int) Math.round((value - minimum) / (maximum - minimum) * trackWidth);
                graphics.fill(trackX, trackY, trackX + progress, trackY + 4, RED);
                drawText(graphics, setting.value(), trackX + trackWidth + 8, y + 31, TEXT);
            } else {
                drawControl(graphics, width - 210, y + 6, 170, settingValue(setting), false);
            }
            y += 58;
        }
        if (selected.settings().isEmpty()) {
            drawText(graphics, "This module has no configurable settings.", 494, 238, MUTED);
        }
    }

    private void drawControl(GuiGraphics graphics, int x, int y, int controlWidth,
                             String label, boolean active) {
        graphics.fill(x, y, x + controlWidth, y + 25, active ? 0xFF402023 : 0xFF292929);
        graphics.fill(x, y + 24, x + controlWidth, y + 25, active ? RED : 0xFF4A4A4A);
        drawText(graphics, label, x + 7, y + 8, active ? TEXT : MUTED);
    }

    private void cycleSetting(ModuleManager.SettingState setting) {
        ModuleSetting definition = setting.definition();
        String next = switch (definition.type()) {
            case CHECKBOX -> Boolean.toString(!Boolean.parseBoolean(setting.value()));
            case SELECT -> {
                int current = definition.options().indexOf(setting.value());
                yield definition.options().get((current + 1) % definition.options().size());
            }
            case COLOR -> {
                int current = List.of(COLOR_OPTIONS).indexOf(setting.value());
                yield COLOR_OPTIONS[(current + 1) % COLOR_OPTIONS.length];
            }
            case SLIDER -> setting.value();
        };
        try {
            RedLauncherClient.MODULES.setSetting(selectedId, definition.id(), next);
            status = definition.name() + " set to " + next;
        } catch (RuntimeException error) {
            status = "Could not update setting: " + error.getMessage();
        }
    }

    private void updateSlider(ModuleManager.SettingState setting, double mouseX) {
        ModuleSetting definition = setting.definition();
        int trackX = 494;
        int trackWidth = Math.max(40, width - 570);
        double ratio = Math.max(0, Math.min(1, (mouseX - trackX) / trackWidth));
        double raw = definition.minimum() + ratio * (definition.maximum() - definition.minimum());
        double snapped = definition.minimum()
                + Math.round((raw - definition.minimum()) / definition.step()) * definition.step();
        double value = Math.max(definition.minimum(), Math.min(definition.maximum(), snapped));
        try {
            RedLauncherClient.MODULES.setSetting(selectedId, definition.id(), Double.toString(value));
        } catch (RuntimeException error) {
            status = "Could not update setting: " + error.getMessage();
        }
    }

    private String settingValue(ModuleManager.SettingState setting) {
        String value = setting.value();
        if (setting.definition().type() == ModuleSetting.Type.CHECKBOX) {
            return Boolean.parseBoolean(value) ? "ON" : "OFF";
        }
        if ("performance.graphics-preset".equals(selectedId)
                && "preset".equals(setting.definition().id())) {
            return switch (value) {
                case "low-end" -> "Low-End PC";
                case "balanced" -> "Balanced";
                case "performance" -> "Performance";
                case "maximum-quality" -> "Maximum Quality";
                default -> "Custom";
            };
        }
        return value;
    }

    private ModuleManager.ModuleState selectedModule() {
        if (selectedId == null) {
            return null;
        }
        return RedLauncherClient.MODULES.list().stream()
                .filter(module -> module.id().equals(selectedId))
                .findFirst()
                .orElse(null);
    }

    private List<dev.redlauncher.core.ModMenuService.ModuleCard> filteredModules() {
        String query = searchBox == null ? "" : searchBox.getValue();
        return RedLauncherClient.MENU.search(query, category, favoritesOnly, enabledOnly);
    }

    private void chooseConfigFile(boolean export) {
        EventQueue.invokeLater(() -> {
            FileDialog dialog = new FileDialog((Frame) null,
                    export ? "Export RED LAUNCHER profile" : "Import RED LAUNCHER profile",
                    export ? FileDialog.SAVE : FileDialog.LOAD);
            dialog.setFile("red-launcher-profile.json");
            dialog.setFilenameFilter((directory, name) -> name.toLowerCase(Locale.ROOT).endsWith(".json"));
            dialog.setVisible(true);
            String filename = dialog.getFile();
            if (filename == null) {
                return;
            }
            File file = new File(dialog.getDirectory(), filename);
            Path path = file.toPath();
            Minecraft.getInstance().execute(() -> {
                try {
                    if (export) {
                        ProfileConfigIO.exportTo(path, "default", RedLauncherClient.CONFIG);
                        status = "Profile exported to " + path.getFileName();
                    } else {
                        RedLauncherClient.importConfig(path);
                        status = "Profile imported successfully";
                    }
                } catch (IOException | RuntimeException error) {
                    status = "Profile operation failed: " + error.getMessage();
                }
            });
        });
    }

    private String bindingLabel(String moduleId) {
        if (bindingModuleId != null) {
            return "Press key...";
        }
        KeybindManager.Keybind keybind = RedLauncherClient.KEYBINDS.bindings().get(moduleId);
        return keybind == null ? "Bind key" : "Key " + keybind.keyCode();
    }

    private int controlWidth() {
        return Math.max(54, (width - 494 - 28 - 20) / 3);
    }

    private String favoritesLabel() {
        return favoritesOnly ? "★ Favorites" : "Favorites";
    }

    private String enabledLabel() {
        return enabledOnly ? "● Enabled" : "Enabled";
    }

    private static String categoryName(ModuleCategory category) {
        return switch (category) {
            case PVP -> "PvP";
            case HUD -> "HUD";
            case VISUALS -> "Visuals";
            case PERFORMANCE -> "Performance";
            case WORLD -> "World";
            case UTILITY -> "Utility";
            case SKYBLOCK -> "SkyBlock";
            case COSMETICS -> "Cosmetics";
            case SOCIAL -> "Social";
        };
    }

    private static String truncate(String value, int maximum) {
        return value.length() <= maximum ? value : value.substring(0, maximum - 1) + "…";
    }

    private void drawText(GuiGraphics graphics, String text, int x, int y, int color) {
        graphics.drawString(font, text, x, y, color);
    }
}
