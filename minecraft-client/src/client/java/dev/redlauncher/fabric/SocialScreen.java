package dev.redlauncher.fabric;

import net.minecraft.client.gui.GuiGraphics;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.components.EditBox;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.input.MouseButtonEvent;
import net.minecraft.network.chat.Component;

import java.util.List;

final class SocialScreen extends Screen {
    private static final int RED = 0xFFE53945;
    private static final int TEXT = 0xFFF2F2F2;
    private static final int MUTED = 0xFF999999;
    private final SocialManager social = RedLauncherClient.SOCIAL;
    private EditBox username;
    private boolean showingBlocked;
    private String selectedId;
    private String status = "Local contact list; remote presence requires a shared service";
    private int scrollOffset;
    private Button listButton;
    private Button removeButton;

    SocialScreen() {
        super(Component.literal("RED LAUNCHER SOCIAL"));
    }

    @Override
    protected void init() {
        username = new EditBox(font, 24, 76, 220, 22, Component.literal("Minecraft username"));
        username.setHint(Component.literal("Minecraft username"));
        addRenderableWidget(username);
        addRenderableWidget(Button.builder(Component.literal("Add friend"), button -> addFriend())
                .bounds(252, 76, 94, 22).build());
        addRenderableWidget(Button.builder(Component.literal("Add to block list"), button -> addBlocked())
                .bounds(352, 76, 136, 22).build());
        listButton = Button.builder(Component.literal(listLabel()), button -> {
            showingBlocked = !showingBlocked;
            selectedId = null;
            scrollOffset = 0;
            button.setMessage(Component.literal(listLabel()));
            if (removeButton != null) {
                removeButton.setMessage(Component.literal(showingBlocked ? "Unblock selected" : "Remove friend"));
            }
        }).bounds(494, 76, 130, 22).build();
        addRenderableWidget(listButton);
        removeButton = Button.builder(Component.literal("Remove friend"), button -> removeSelected())
                .bounds(630, 76, 120, 22).build();
        addRenderableWidget(removeButton);
        addRenderableWidget(Button.builder(Component.literal("Back"), button ->
                minecraft.setScreen(new FeatureToolsScreen())).bounds(width - 104, 76, 80, 22).build());
    }

    @Override
    public void render(GuiGraphics graphics, int mouseX, int mouseY, float delta) {
        renderBackground(graphics, mouseX, mouseY, delta);
        graphics.fill(18, 30, width - 18, height - 24, 0xF2111111);
        graphics.drawString(font, "FRIENDS & BLOCK LIST", 28, 42, RED);
        graphics.drawString(font, "Your status: " + social.localStatus() + "  ·  Server: "
                + social.currentServer(), 28, 58, MUTED);
        List<SocialManager.Contact> contacts = showingBlocked ? social.blocked() : social.friends();
        int rows = Math.max(1, (height - 205) / 28);
        scrollOffset = Math.min(scrollOffset, Math.max(0, contacts.size() - rows));
        for (int row = 0; row < rows && scrollOffset + row < contacts.size(); row++) {
            SocialManager.Contact contact = contacts.get(scrollOffset + row);
            int top = 118 + row * 28;
            boolean selected = contact.id().equals(selectedId);
            graphics.fill(28, top, width - 28, top + 24, selected ? 0xFF302022 : 0xFF202020);
            if (selected) {
                graphics.fill(28, top, 31, top + 24, RED);
            }
            String state = showingBlocked ? "Blocked locally"
                    : social.status(contact.username()) + "  ·  " + social.server(contact.username());
            graphics.drawString(font, contact.username(), 40, top + 7, TEXT);
            graphics.drawString(font, truncate(state, 48), Math.max(320, width - 350), top + 7, MUTED);
        }
        if (contacts.isEmpty()) {
            graphics.drawString(font, showingBlocked ? "Block list is empty." : "No friends saved yet.",
                    40, 128, MUTED);
        }
        graphics.drawString(font, status, 28, height - 42, MUTED);
        graphics.drawString(font, "Presence is visible only for players on your current server.",
                28, height - 58, MUTED);
        super.render(graphics, mouseX, mouseY, delta);
    }

    @Override
    public boolean mouseClicked(MouseButtonEvent event, boolean doubleClick) {
        if (event.button() == 0 && event.x() < width - 150 && event.y() >= 118 && event.y() < height - 70) {
            List<SocialManager.Contact> contacts = showingBlocked ? social.blocked() : social.friends();
            int index = scrollOffset + (int) ((event.y() - 118) / 28);
            if (index >= 0 && index < contacts.size()) {
                selectedId = contacts.get(index).id();
                return true;
            }
        }
        return super.mouseClicked(event, doubleClick);
    }

    @Override
    public boolean mouseScrolled(double mouseX, double mouseY, double horizontalAmount, double verticalAmount) {
        if (mouseY >= 118 && mouseY < height - 70) {
            int rows = Math.max(1, (height - 205) / 28);
            List<SocialManager.Contact> contacts = showingBlocked ? social.blocked() : social.friends();
            scrollOffset = Math.max(0, Math.min(Math.max(0, contacts.size() - rows),
                    scrollOffset - (int) Math.signum(verticalAmount)));
            return true;
        }
        return super.mouseScrolled(mouseX, mouseY, horizontalAmount, verticalAmount);
    }

    private void addFriend() {
        try {
            social.addFriend(username.getValue());
            username.setValue("");
            status = "Friend saved";
        } catch (RuntimeException error) {
            status = "Could not add friend: " + error.getMessage();
        }
    }

    private void addBlocked() {
        try {
            social.addBlocked(username.getValue());
            username.setValue("");
            status = "Added to local block list";
        } catch (RuntimeException error) {
            status = "Could not block locally: " + error.getMessage();
        }
    }

    private void removeSelected() {
        if (selectedId == null) {
            status = "Select a contact first";
            return;
        }
        try {
            if (showingBlocked) {
                social.removeBlocked(selectedId);
            } else {
                social.removeFriend(selectedId);
            }
            selectedId = null;
            status = showingBlocked ? "Removed from local block list" : "Friend removed";
        } catch (RuntimeException error) {
            status = "Could not remove contact: " + error.getMessage();
        }
    }

    private String listLabel() {
        return showingBlocked ? "Show friends" : "Show block list";
    }

    private static String truncate(String value, int maximum) {
        return value.length() <= maximum ? value : value.substring(0, maximum - 1) + "…";
    }
}
