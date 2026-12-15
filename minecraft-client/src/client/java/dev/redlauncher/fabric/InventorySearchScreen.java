package dev.redlauncher.fabric;

import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiGraphics;
import net.minecraft.client.gui.components.EditBox;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.gui.screens.inventory.AbstractContainerScreen;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.network.chat.Component;
import net.minecraft.world.inventory.Slot;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.enchantment.Enchantment;
import net.minecraft.world.item.enchantment.ItemEnchantments;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

final class InventorySearchScreen extends Screen {
    private static final int RED = 0xFFE53945;
    private static final int TEXT = 0xFFF2F2F2;
    private static final int MUTED = 0xFF999999;
    private EditBox search;
    private int scrollOffset;

    InventorySearchScreen(boolean skyBlock) {
        super(Component.literal(skyBlock ? "SKYBLOCK INVENTORY SEARCH" : "INVENTORY SEARCH"));
    }

    @Override
    protected void init() {
        search = new EditBox(font, 24, 76, Math.min(420, width - 48), 22, Component.literal("Search inventory"));
        search.setHint(Component.literal("Item name, id or enchantment"));
        addRenderableWidget(search);
    }

    @Override
    public void render(GuiGraphics graphics, int mouseX, int mouseY, float delta) {
        renderBackground(graphics, mouseX, mouseY, delta);
        graphics.fill(18, 30, width - 18, height - 24, 0xF2111111);
        graphics.drawString(font, "INVENTORY SEARCH", 28, 42, RED);
        graphics.drawString(font, "Only item data currently visible to the client is searched.", 28, 108, MUTED);
        List<Entry> entries = matches();
        int rows = Math.max(1, (height - 180) / 25);
        scrollOffset = Math.min(scrollOffset, Math.max(0, entries.size() - rows));
        for (int row = 0; row < rows && scrollOffset + row < entries.size(); row++) {
            Entry entry = entries.get(scrollOffset + row);
            int top = 132 + row * 25;
            graphics.fill(28, top, width - 28, top + 22, 0xFF202020);
            graphics.drawString(font, truncate(entry.name(), 42), 38, top + 6, TEXT);
            graphics.drawString(font, truncate(entry.detail(), 96), Math.max(310, width - 460), top + 6, MUTED);
        }
        if (entries.isEmpty()) {
            graphics.drawString(font, "No matching visible items.", 38, 142, MUTED);
        }
        graphics.drawString(font, "ESC  Back", width - 98, height - 42, MUTED);
        super.render(graphics, mouseX, mouseY, delta);
    }

    @Override
    public boolean mouseScrolled(double mouseX, double mouseY, double horizontalAmount, double verticalAmount) {
        if (mouseY >= 132 && mouseY < height - 50) {
            int rows = Math.max(1, (height - 180) / 25);
            scrollOffset = Math.max(0, Math.min(Math.max(0, matches().size() - rows),
                    scrollOffset - (int) Math.signum(verticalAmount)));
            return true;
        }
        return super.mouseScrolled(mouseX, mouseY, horizontalAmount, verticalAmount);
    }

    @Override
    public boolean keyPressed(net.minecraft.client.input.KeyEvent event) {
        if (event.key() == org.lwjgl.glfw.GLFW.GLFW_KEY_ESCAPE) {
            minecraft.setScreen(new ModMenuScreen());
            return true;
        }
        return super.keyPressed(event);
    }

    private List<Entry> matches() {
        Minecraft client = Minecraft.getInstance();
        if (client.player == null) {
            return List.of();
        }
        List<Entry> entries = new ArrayList<>();
        for (int slot = 0; slot < client.player.getInventory().getContainerSize(); slot++) {
            addEntry(entries, client.player.getInventory().getItem(slot), "Inventory slot " + slot);
        }
        if (client.screen instanceof AbstractContainerScreen<?> containerScreen) {
            for (Slot slot : containerScreen.getMenu().slots) {
                if (slot.container != client.player.getInventory()) {
                    addEntry(entries, slot.getItem(), "Open container slot " + slot.getContainerSlot());
                }
            }
        }
        String query = search == null ? "" : search.getValue().trim().toLowerCase(Locale.ROOT);
        if (query.isEmpty()) {
            return entries;
        }
        return entries.stream().filter(entry -> entry.searchText().contains(query)).toList();
    }

    private static void addEntry(List<Entry> entries, ItemStack stack, String location) {
        if (stack.isEmpty()) {
            return;
        }
        String itemId = BuiltInRegistries.ITEM.getKey(stack.getItem()).toString();
        String enchantments = enchantments(stack.getEnchantments());
        String name = stack.getHoverName().getString();
        String detail = location + "  ·  ×" + stack.getCount()
                + (enchantments.isBlank() ? "" : "  ·  " + enchantments);
        entries.add(new Entry(name, detail, (name + " " + itemId + " " + enchantments).toLowerCase(Locale.ROOT)));
    }

    private static String enchantments(ItemEnchantments enchantments) {
        List<String> names = new ArrayList<>();
        for (var entry : enchantments.entrySet()) {
            names.add(Enchantment.getFullname(entry.getKey(), entry.getIntValue()).getString());
        }
        return String.join(", ", names);
    }

    private static String truncate(String value, int maximum) {
        return value.length() <= maximum ? value : value.substring(0, maximum - 1) + "…";
    }

    private record Entry(String name, String detail, String searchText) {
    }
}
