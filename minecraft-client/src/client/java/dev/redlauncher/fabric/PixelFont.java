package dev.redlauncher.fabric;

import net.minecraft.client.gui.GuiGraphics;

import java.util.Map;

final class PixelFont {
    private static final Map<Character, String[]> GLYPHS = Map.ofEntries(
            Map.entry('B', new String[]{"11110", "10001", "10001", "11110", "10001", "10001", "11110"}),
            Map.entry('C', new String[]{"01111", "10000", "10000", "10000", "10000", "10000", "01111"}),
            Map.entry('K', new String[]{"10001", "10010", "10100", "11000", "10100", "10010", "10001"}),
            Map.entry('L', new String[]{"10000", "10000", "10000", "10000", "10000", "10000", "11111"}),
            Map.entry('O', new String[]{"01110", "10001", "10001", "10001", "10001", "10001", "01110"}),
            Map.entry('X', new String[]{"10001", "10001", "01010", "00100", "01010", "10001", "10001"}),
            Map.entry('Y', new String[]{"10001", "10001", "01010", "00100", "00100", "00100", "00100"}),
            Map.entry('Z', new String[]{"11111", "00001", "00010", "00100", "01000", "10000", "11111"}),
            Map.entry('0', new String[]{"01110", "10001", "10011", "10101", "11001", "10001", "01110"}),
            Map.entry('1', new String[]{"00100", "01100", "00100", "00100", "00100", "00100", "01110"}),
            Map.entry('2', new String[]{"01110", "10001", "00001", "00010", "00100", "01000", "11111"}),
            Map.entry('3', new String[]{"11110", "00001", "00001", "01110", "00001", "00001", "11110"}),
            Map.entry('4', new String[]{"00010", "00110", "01010", "10010", "11111", "00010", "00010"}),
            Map.entry('5', new String[]{"11111", "10000", "10000", "11110", "00001", "00001", "11110"}),
            Map.entry('6', new String[]{"01110", "10000", "10000", "11110", "10001", "10001", "01110"}),
            Map.entry('7', new String[]{"11111", "00001", "00010", "00100", "01000", "01000", "01000"}),
            Map.entry('8', new String[]{"01110", "10001", "10001", "01110", "10001", "10001", "01110"}),
            Map.entry('9', new String[]{"01110", "10001", "10001", "01111", "00001", "00001", "01110"}),
            Map.entry('-', new String[]{"00000", "00000", "00000", "11111", "00000", "00000", "00000"}),
            Map.entry(',', new String[]{"00000", "00000", "00000", "00000", "00110", "00100", "01000"}),
            Map.entry(' ', new String[]{"00000", "00000", "00000", "00000", "00000", "00000", "00000"})
    );

    private PixelFont() {
    }

    static int draw(GuiGraphics graphics, String text, int x, int y, int color, int pixelSize) {
        int cursor = x;
        for (char character : text.toUpperCase(java.util.Locale.ROOT).toCharArray()) {
            String[] glyph = GLYPHS.getOrDefault(character, GLYPHS.get(' '));
            for (int row = 0; row < glyph.length; row++) {
                for (int column = 0; column < glyph[row].length(); column++) {
                    if (glyph[row].charAt(column) == '1') {
                        int left = cursor + column * pixelSize;
                        int top = y + row * pixelSize;
                        graphics.fill(left, top, left + pixelSize, top + pixelSize, color);
                    }
                }
            }
            cursor += 6 * pixelSize;
        }
        return cursor - x;
    }
}
