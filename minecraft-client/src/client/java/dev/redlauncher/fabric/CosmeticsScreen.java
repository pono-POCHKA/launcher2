package dev.redlauncher.fabric;

import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiGraphics;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.gui.screens.inventory.InventoryScreen;
import net.minecraft.network.chat.Component;

import java.awt.EventQueue;
import java.awt.FileDialog;
import java.awt.Frame;
import java.io.File;
import java.io.IOException;
import java.nio.file.Path;

final class CosmeticsScreen extends Screen {
    private static final int RED = 0xFFE53945;
    private static final int TEXT = 0xFFF2F2F2;
    private static final int MUTED = 0xFF999999;
    private String status = "Custom textures are local-only and affect your client rendering";
    private boolean turntablePreview;

    CosmeticsScreen() {
        super(Component.literal("RED LAUNCHER COSMETICS"));
    }

    @Override
    protected void init() {
        int x = Math.max(330, width / 2 - 60);
        addRenderableWidget(Button.builder(Component.literal(assetLabel(CosmeticsManager.Asset.SKIN)), button ->
                chooseAsset(CosmeticsManager.Asset.SKIN)).bounds(x, 100, 220, 24).build());
        addRenderableWidget(Button.builder(Component.literal(assetLabel(CosmeticsManager.Asset.CAPE)), button ->
                chooseAsset(CosmeticsManager.Asset.CAPE)).bounds(x, 132, 220, 24).build());
        addRenderableWidget(Button.builder(Component.literal(assetLabel(CosmeticsManager.Asset.ELYTRA)), button ->
                chooseAsset(CosmeticsManager.Asset.ELYTRA)).bounds(x, 164, 220, 24).build());
        addRenderableWidget(toggleButton("cosmetics.skin-changer", "Skin Changer", x, 204));
        addRenderableWidget(toggleButton("cosmetics.cape-system", "Cape / Cloaks", x, 236));
        addRenderableWidget(toggleButton("cosmetics.custom-wings", "Custom Wings", x, 268));
        addRenderableWidget(Button.builder(Component.literal("Clear selected asset"), button -> clearAssets())
                .bounds(x, 308, 220, 24).build());
        addRenderableWidget(Button.builder(Component.literal("Turntable preview: OFF"), button -> {
            turntablePreview = !turntablePreview;
            button.setMessage(Component.literal("Turntable preview: " + (turntablePreview ? "ON" : "OFF")));
        }).bounds(x, 340, 220, 24).build());
        addRenderableWidget(Button.builder(Component.literal("Back"), button ->
                minecraft.setScreen(new FeatureToolsScreen())).bounds(24, height - 52, 82, 24).build());
    }

    @Override
    public void render(GuiGraphics graphics, int mouseX, int mouseY, float delta) {
        renderBackground(graphics, mouseX, mouseY, delta);
        graphics.fill(18, 30, width - 18, height - 24, 0xF2111111);
        graphics.drawString(font, "PLAYER COSMETICS", 28, 42, RED);
        graphics.drawString(font, "3D preview uses the local player model and current skin.", 28, 60, MUTED);
        graphics.fill(30, 82, 300, height - 76, 0xFF191919);
        Minecraft client = Minecraft.getInstance();
        if (client.player != null) {
            float previewX = turntablePreview
                    ? (float) (width / 2.0 + Math.sin(System.currentTimeMillis() / 900.0) * 90)
                    : mouseX;
            InventoryScreen.renderEntityInInventoryFollowsMouse(
                    graphics, 40, 100, 280, Math.max(250, height - 100), 95,
                    0.0625f, previewX, mouseY, client.player);
        } else {
            graphics.drawString(font, "Join a world to preview your player skin.", 44, 110, MUTED);
        }
        graphics.drawString(font, status, 28, height - 42, MUTED);
        String error = RedLauncherClient.COSMETICS.lastError();
        if (!error.isBlank()) {
            graphics.drawString(font, error, 28, height - 58, 0xFFFF7777);
        }
        super.render(graphics, mouseX, mouseY, delta);
    }

    private Button toggleButton(String moduleId, String label, int x, int y) {
        return Button.builder(Component.literal(toggleLabel(moduleId, label)), button -> {
            try {
                boolean enabled = RedLauncherClient.MODULES.toggle(moduleId);
                button.setMessage(Component.literal(toggleLabel(moduleId, label)));
                status = (enabled ? "Enabled " : "Disabled ") + label;
            } catch (RuntimeException error) {
                status = "Could not change " + label + ": " + error.getMessage();
            }
        }).bounds(x, y, 220, 24).build();
    }

    private String toggleLabel(String moduleId, String label) {
        return label + ": " + (RedLauncherClient.MODULES.isEnabled(moduleId) ? "ON" : "OFF");
    }

    private String assetLabel(CosmeticsManager.Asset asset) {
        return "Select " + asset.name().toLowerCase() + " PNG  (" +
                (RedLauncherClient.COSMETICS.hasAsset(asset) ? "installed" : "none") + ")";
    }

    private void chooseAsset(CosmeticsManager.Asset asset) {
        EventQueue.invokeLater(() -> {
            FileDialog dialog = new FileDialog((Frame) null, "Select " + asset.name().toLowerCase() + " PNG",
                    FileDialog.LOAD);
            dialog.setFilenameFilter((directory, name) -> name.toLowerCase(java.util.Locale.ROOT).endsWith(".png"));
            dialog.setVisible(true);
            String filename = dialog.getFile();
            if (filename == null) {
                return;
            }
            Path source = new File(dialog.getDirectory(), filename).toPath();
            Minecraft.getInstance().execute(() -> {
                try {
                    RedLauncherClient.COSMETICS.importAsset(Minecraft.getInstance(), asset, source);
                    status = asset.name() + " installed locally";
                } catch (IOException | RuntimeException error) {
                    status = "Could not import " + asset.name().toLowerCase() + ": " + error.getMessage();
                }
            });
        });
    }

    private void clearAssets() {
        for (CosmeticsManager.Asset asset : CosmeticsManager.Asset.values()) {
            try {
                RedLauncherClient.COSMETICS.clearAsset(Minecraft.getInstance(), asset);
            } catch (IOException | RuntimeException error) {
                status = "Could not clear " + asset.name().toLowerCase() + ": " + error.getMessage();
                return;
            }
        }
        status = "All local cosmetic textures removed";
    }
}
