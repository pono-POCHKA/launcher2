package dev.redlauncher.fabric;

import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiGraphics;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.components.EditBox;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.network.chat.Component;
import net.minecraft.world.phys.Vec3;

import java.util.List;
import java.util.Locale;

final class WaypointsScreen extends Screen {
    private static final int RED = 0xFFE53945;
    private static final int TEXT = 0xFFF2F2F2;
    private static final int MUTED = 0xFF999999;
    private final WaypointManager waypoints = new WaypointManager(RedLauncherClient.CONFIG);
    private EditBox name;
    private EditBox world;
    private EditBox x;
    private EditBox y;
    private EditBox z;
    private String selectedId;
    private String status = "Waypoints are saved per server/local world and dimension";
    private int scrollOffset;

    WaypointsScreen() {
        super(Component.literal("RED LAUNCHER WAYPOINTS"));
    }

    @Override
    protected void init() {
        name = new EditBox(font, 24, 76, 180, 22, Component.literal("Name"));
        name.setHint(Component.literal("Waypoint name"));
        world = new EditBox(font, 214, 76, Math.max(130, width - 530), 22, Component.literal("World"));
        world.setHint(Component.literal("Server and dimension"));
        x = coordinateBox(24, "X");
        y = coordinateBox(132, "Y");
        z = coordinateBox(240, "Z");
        addRenderableWidget(name);
        addRenderableWidget(world);
        addRenderableWidget(x);
        addRenderableWidget(y);
        addRenderableWidget(z);
        addRenderableWidget(Button.builder(Component.literal("Current position"), button -> fillCurrentPosition())
                .bounds(348, 104, 132, 22).build());
        addRenderableWidget(Button.builder(Component.literal("Add"), button -> addWaypoint())
                .bounds(488, 104, 74, 22).build());
        addRenderableWidget(Button.builder(Component.literal("Update"), button -> updateWaypoint())
                .bounds(570, 104, 82, 22).build());
        addRenderableWidget(Button.builder(Component.literal("Delete"), button -> deleteWaypoint())
                .bounds(660, 104, 76, 22).build());
        addRenderableWidget(Button.builder(Component.literal("Back"), button ->
                minecraft.setScreen(new ModMenuScreen())).bounds(width - 104, 104, 80, 22).build());
    }

    @Override
    public void render(GuiGraphics graphics, int mouseX, int mouseY, float delta) {
        renderBackground(graphics, mouseX, mouseY, delta);
        graphics.fill(18, 30, width - 18, height - 24, 0xF2111111);
        graphics.drawString(font, "WAYPOINTS", 28, 42, RED);
        graphics.drawString(font, "Current world: " + truncate(WaypointManager.currentWorldId(Minecraft.getInstance()), 90),
                28, 58, MUTED);
        graphics.drawString(font, status, 28, height - 42, MUTED);
        drawList(graphics);
        super.render(graphics, mouseX, mouseY, delta);
    }

    @Override
    public boolean mouseClicked(net.minecraft.client.input.MouseButtonEvent event, boolean doubleClick) {
        if (event.button() == 0 && event.x() < width - 270 && event.y() >= 146 && event.y() < height - 55) {
            int row = (int) ((event.y() - 146) / 26);
            List<WaypointManager.Waypoint> list = waypoints.list();
            int index = scrollOffset + row;
            if (index >= 0 && index < list.size()) {
                select(list.get(index));
                return true;
            }
        }
        return super.mouseClicked(event, doubleClick);
    }

    @Override
    public boolean mouseScrolled(double mouseX, double mouseY, double horizontalAmount, double verticalAmount) {
        if (mouseX < width - 270 && mouseY >= 146) {
            int rows = Math.max(1, (height - 205) / 26);
            scrollOffset = Math.max(0, Math.min(Math.max(0, waypoints.list().size() - rows),
                    scrollOffset - (int) Math.signum(verticalAmount)));
            return true;
        }
        return super.mouseScrolled(mouseX, mouseY, horizontalAmount, verticalAmount);
    }

    private EditBox coordinateBox(int left, String label) {
        EditBox box = new EditBox(font, left, 104, 98, 22, Component.literal(label));
        box.setHint(Component.literal(label));
        return box;
    }

    private void drawList(GuiGraphics graphics) {
        List<WaypointManager.Waypoint> all = waypoints.list();
        int rows = Math.max(1, (height - 205) / 26);
        scrollOffset = Math.min(scrollOffset, Math.max(0, all.size() - rows));
        for (int row = 0; row < rows && scrollOffset + row < all.size(); row++) {
            WaypointManager.Waypoint waypoint = all.get(scrollOffset + row);
            int top = 146 + row * 26;
            boolean selected = waypoint.id().equals(selectedId);
            graphics.fill(28, top, width - 28, top + 23, selected ? 0xFF302022 : 0xFF202020);
            if (selected) {
                graphics.fill(28, top, 31, top + 23, RED);
            }
            String location = String.format(Locale.ROOT, "%.0f, %.0f, %.0f", waypoint.x(), waypoint.y(), waypoint.z());
            graphics.drawString(font, truncate(waypoint.name(), 24) + "  " + location, 38, top + 7, TEXT);
            String distance = distanceLabel(waypoint);
            graphics.drawString(font, truncate(waypoint.worldId(), 42) + "  " + distance,
                    Math.max(300, width - 310), top + 7, MUTED);
        }
        if (all.isEmpty()) {
            graphics.drawString(font, "No saved waypoints. Set coordinates above, then select Add.", 38, 156, MUTED);
        }
    }

    private void fillCurrentPosition() {
        Minecraft client = Minecraft.getInstance();
        if (client.player == null) {
            status = "Join a world before using the current position";
            return;
        }
        Vec3 position = client.player.position();
        if (name.getValue().isBlank()) {
            name.setValue("Waypoint");
        }
        world.setValue(WaypointManager.currentWorldId(client));
        x.setValue(String.format(Locale.ROOT, "%.1f", position.x));
        y.setValue(String.format(Locale.ROOT, "%.1f", position.y));
        z.setValue(String.format(Locale.ROOT, "%.1f", position.z));
        status = "Current position copied";
    }

    private void addWaypoint() {
        try {
            WaypointManager.Waypoint created = waypoints.add(name.getValue(), world.getValue(),
                    parse(x.getValue()), parse(y.getValue()), parse(z.getValue()));
            select(created);
            status = "Waypoint added";
        } catch (RuntimeException error) {
            status = "Could not add waypoint: " + error.getMessage();
        }
    }

    private void updateWaypoint() {
        if (selectedId == null) {
            status = "Select a waypoint first";
            return;
        }
        try {
            WaypointManager.Waypoint updated = waypoints.update(selectedId, name.getValue(), world.getValue(),
                    parse(x.getValue()), parse(y.getValue()), parse(z.getValue()));
            select(updated);
            status = "Waypoint updated";
        } catch (RuntimeException error) {
            status = "Could not update waypoint: " + error.getMessage();
        }
    }

    private void deleteWaypoint() {
        if (selectedId == null) {
            status = "Select a waypoint first";
            return;
        }
        try {
            waypoints.remove(selectedId);
            selectedId = null;
            status = "Waypoint deleted";
        } catch (RuntimeException error) {
            status = "Could not delete waypoint: " + error.getMessage();
        }
    }

    private void select(WaypointManager.Waypoint waypoint) {
        selectedId = waypoint.id();
        name.setValue(waypoint.name());
        world.setValue(waypoint.worldId());
        x.setValue(Double.toString(waypoint.x()));
        y.setValue(Double.toString(waypoint.y()));
        z.setValue(Double.toString(waypoint.z()));
    }

    private String distanceLabel(WaypointManager.Waypoint waypoint) {
        Minecraft client = Minecraft.getInstance();
        if (client.player == null || !waypoint.worldId().equals(WaypointManager.currentWorldId(client))) {
            return "different world";
        }
        return String.format(Locale.ROOT, "%.0f m",
                Math.sqrt(client.player.distanceToSqr(waypoint.x(), waypoint.y(), waypoint.z())));
    }

    private static double parse(String value) {
        return Double.parseDouble(value.trim());
    }

    private static String truncate(String value, int maxLength) {
        return value.length() <= maxLength ? value : value.substring(0, maxLength - 1) + "…";
    }
}
