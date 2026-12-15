package dev.redlauncher.fabric;

import net.minecraft.client.gui.GuiGraphics;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.network.chat.Component;

final class FeatureToolsScreen extends Screen {
    private static final int RED = 0xFFE53945;
    private static final int MUTED = 0xFF999999;
    private String status = "Opens local-data tools";

    FeatureToolsScreen() {
        super(Component.literal("RED LAUNCHER TOOLS"));
    }

    @Override
    protected void init() {
        int left = width / 2 - 110;
        int top = Math.max(70, height / 2 - 125);
        addRenderableWidget(Button.builder(Component.literal("Waypoints"), button ->
                openModule("world.waypoints", new WaypointsScreen())).bounds(left, top, 220, 24).build());
        addRenderableWidget(Button.builder(Component.literal("Inventory Search"), button ->
                openModule("world.inventory-search", new InventorySearchScreen(false)))
                .bounds(left, top + 32, 220, 24).build());
        addRenderableWidget(Button.builder(Component.literal("SkyBlock Inventory Search"), button ->
                openModule("skyblock.inventory-search", new InventorySearchScreen(true)))
                .bounds(left, top + 64, 220, 24).build());
        addRenderableWidget(Button.builder(Component.literal("Quick Messages / Auto Text"), button ->
                openModule("utility.auto-text", new QuickMessagesScreen()))
                .bounds(left, top + 96, 220, 24).build());
        addRenderableWidget(Button.builder(Component.literal("Cosmetics Preview"), button ->
                minecraft.setScreen(new CosmeticsScreen())).bounds(left, top + 128, 220, 24).build());
        addRenderableWidget(Button.builder(Component.literal("Friends / Block List"), button ->
                minecraft.setScreen(new SocialScreen())).bounds(left, top + 160, 220, 24).build());
        addRenderableWidget(Button.builder(Component.literal("Replay Manager"), button ->
                minecraft.setScreen(new ReplayManagerScreen())).bounds(left, top + 192, 220, 24).build());
        addRenderableWidget(Button.builder(Component.literal("Back"), button ->
                minecraft.setScreen(new ModMenuScreen())).bounds(left, top + 224, 220, 24).build());
    }

    @Override
    public void render(GuiGraphics graphics, int mouseX, int mouseY, float delta) {
        renderBackground(graphics, mouseX, mouseY, delta);
        graphics.fill(18, 30, width - 18, height - 24, 0xF2111111);
        graphics.drawString(font, "CLIENT TOOLS", width / 2 - 48, 54, RED);
        graphics.drawString(font, status, width / 2 - 140, height - 48, MUTED);
        super.render(graphics, mouseX, mouseY, delta);
    }

    private void openModule(String id, Screen target) {
        try {
            RedLauncherClient.MODULES.setEnabled(id, true);
            minecraft.setScreen(target);
        } catch (RuntimeException error) {
            status = "Could not open tool: " + error.getMessage();
        }
    }
}
