package dev.redlauncher.fabric;

import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiGraphics;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.components.EditBox;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.network.chat.Component;

import java.util.List;

final class QuickMessagesScreen extends Screen {
    private static final int RED = 0xFFE53945;
    private static final int TEXT = 0xFFF2F2F2;
    private static final int MUTED = 0xFF999999;
    private final QuickMessageStore store = new QuickMessageStore(RedLauncherClient.CONFIG);
    private EditBox message;
    private String selectedId;
    private String status = "Messages are sent through the normal Minecraft chat connection";
    private int scrollOffset;

    QuickMessagesScreen() {
        super(Component.literal("RED LAUNCHER QUICK MESSAGES"));
    }

    @Override
    protected void init() {
        message = new EditBox(font, 24, 76, Math.max(220, width - 390), 22, Component.literal("Message"));
        message.setHint(Component.literal("Chat message or /command"));
        addRenderableWidget(message);
        addRenderableWidget(Button.builder(Component.literal("Add"), button -> addMessage())
                .bounds(width - 154, 76, 58, 22).build());
        addRenderableWidget(Button.builder(Component.literal("Send"), button -> sendSelected())
                .bounds(width - 90, 76, 62, 22).build());
        addRenderableWidget(Button.builder(Component.literal("Delete"), button -> deleteSelected())
                .bounds(width - 156, 108, 72, 22).build());
        addRenderableWidget(Button.builder(Component.literal("Send text"), button -> sendText())
                .bounds(width - 78, 108, 60, 22).build());
        addRenderableWidget(Button.builder(Component.literal("Back"), button ->
                minecraft.setScreen(new ModMenuScreen())).bounds(24, height - 52, 82, 24).build());
    }

    @Override
    public void render(GuiGraphics graphics, int mouseX, int mouseY, float delta) {
        renderBackground(graphics, mouseX, mouseY, delta);
        graphics.fill(18, 30, width - 18, height - 72, 0xF2111111);
        graphics.drawString(font, "QUICK MESSAGES / AUTO TEXT", 28, 42, RED);
        graphics.drawString(font, status, 122, height - 42, MUTED);
        List<QuickMessageStore.Message> messages = store.list();
        int rows = Math.max(1, (height - 220) / 27);
        scrollOffset = Math.min(scrollOffset, Math.max(0, messages.size() - rows));
        for (int row = 0; row < rows && scrollOffset + row < messages.size(); row++) {
            QuickMessageStore.Message entry = messages.get(scrollOffset + row);
            int top = 146 + row * 27;
            boolean selected = entry.id().equals(selectedId);
            graphics.fill(28, top, width - 28, top + 23, selected ? 0xFF302022 : 0xFF202020);
            if (selected) {
                graphics.fill(28, top, 31, top + 23, RED);
            }
            graphics.drawString(font, truncate(entry.text(), 100), 38, top + 7, TEXT);
        }
        if (messages.isEmpty()) {
            graphics.drawString(font, "Add a message above to save it to the local launcher config.", 38, 156, MUTED);
        }
        super.render(graphics, mouseX, mouseY, delta);
    }

    @Override
    public boolean mouseClicked(net.minecraft.client.input.MouseButtonEvent event, boolean doubleClick) {
        if (event.button() == 0 && event.x() < width - 170 && event.y() >= 146 && event.y() < height - 68) {
            int row = (int) ((event.y() - 146) / 27);
            List<QuickMessageStore.Message> messages = store.list();
            int index = scrollOffset + row;
            if (index >= 0 && index < messages.size()) {
                QuickMessageStore.Message selected = messages.get(index);
                selectedId = selected.id();
                message.setValue(selected.text());
                return true;
            }
        }
        return super.mouseClicked(event, doubleClick);
    }

    @Override
    public boolean mouseScrolled(double mouseX, double mouseY, double horizontalAmount, double verticalAmount) {
        if (mouseY >= 146 && mouseY < height - 68) {
            int rows = Math.max(1, (height - 220) / 27);
            scrollOffset = Math.max(0, Math.min(Math.max(0, store.list().size() - rows),
                    scrollOffset - (int) Math.signum(verticalAmount)));
            return true;
        }
        return super.mouseScrolled(mouseX, mouseY, horizontalAmount, verticalAmount);
    }

    private void addMessage() {
        try {
            QuickMessageStore.Message added = store.add(message.getValue());
            selectedId = added.id();
            status = "Message saved";
        } catch (RuntimeException error) {
            status = "Could not save message: " + error.getMessage();
        }
    }

    private void sendSelected() {
        if (selectedId == null) {
            sendText();
            return;
        }
        store.list().stream().filter(entry -> entry.id().equals(selectedId))
                .findFirst().ifPresentOrElse(entry -> send(entry.text()),
                        () -> status = "Selected message no longer exists");
    }

    private void sendText() {
        try {
            send(QuickMessageStore.validate(message.getValue()));
        } catch (RuntimeException error) {
            status = "Could not send message: " + error.getMessage();
        }
    }

    private void send(String text) {
        Minecraft client = Minecraft.getInstance();
        if (!RedLauncherClient.MODULES.isEnabled("utility.auto-text")) {
            status = "Enable Auto Text before sending";
            return;
        }
        if (client.getConnection() == null) {
            status = "Join a world or server before sending a message";
            return;
        }
        try {
            if (text.startsWith("/")) {
                client.getConnection().sendCommand(text.substring(1));
            } else {
                client.getConnection().sendChat(text);
            }
            status = "Message sent";
        } catch (RuntimeException error) {
            status = "Could not send message: " + error.getMessage();
        }
    }

    private void deleteSelected() {
        if (selectedId == null) {
            status = "Select a saved message first";
            return;
        }
        try {
            store.remove(selectedId);
            selectedId = null;
            status = "Message deleted";
        } catch (RuntimeException error) {
            status = "Could not delete message: " + error.getMessage();
        }
    }

    private static String truncate(String value, int maxLength) {
        return value.length() <= maxLength ? value : value.substring(0, maxLength - 1) + "…";
    }
}
