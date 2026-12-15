package dev.redlauncher.core;

public record HudLayout(
        float x,
        float y,
        float width,
        float height,
        float scale,
        float opacity,
        int colorArgb,
        float cornerRadius,
        boolean visible
) {
    public HudLayout {
        requireFinite("x", x);
        requireFinite("y", y);
        requireFinite("width", width);
        requireFinite("height", height);
        requireFinite("scale", scale);
        requireFinite("opacity", opacity);
        requireFinite("cornerRadius", cornerRadius);
        if (x < 0 || y < 0 || width <= 0 || height <= 0 || scale < 0.1f || scale > 4f
                || opacity < 0 || opacity > 1 || cornerRadius < 0 || cornerRadius > 64) {
            throw new IllegalArgumentException("HUD layout values are outside supported bounds");
        }
    }

    public HudLayout moveTo(float nextX, float nextY, float viewportWidth, float viewportHeight) {
        requireFinite("viewportWidth", viewportWidth);
        requireFinite("viewportHeight", viewportHeight);
        if (viewportWidth <= 0 || viewportHeight <= 0) {
            throw new IllegalArgumentException("Viewport dimensions must be positive");
        }
        float maxX = Math.max(0, viewportWidth - width * scale);
        float maxY = Math.max(0, viewportHeight - height * scale);
        return new HudLayout(
                clamp(nextX, 0, maxX),
                clamp(nextY, 0, maxY),
                width,
                height,
                scale,
                opacity,
                colorArgb,
                cornerRadius,
                visible
        );
    }

    String toConfigValue() {
        return String.join(",",
                Float.toString(x),
                Float.toString(y),
                Float.toString(width),
                Float.toString(height),
                Float.toString(scale),
                Float.toString(opacity),
                Integer.toString(colorArgb),
                Float.toString(cornerRadius),
                Boolean.toString(visible)
        );
    }

    static HudLayout fromConfigValue(String value) {
        String[] parts = value.split(",", -1);
        if (parts.length != 9) {
            throw new IllegalStateException("Invalid saved HUD layout: " + value);
        }
        try {
            return new HudLayout(
                    Float.parseFloat(parts[0]),
                    Float.parseFloat(parts[1]),
                    Float.parseFloat(parts[2]),
                    Float.parseFloat(parts[3]),
                    Float.parseFloat(parts[4]),
                    Float.parseFloat(parts[5]),
                    Integer.parseInt(parts[6]),
                    Float.parseFloat(parts[7]),
                    parseBoolean(parts[8])
            );
        } catch (NumberFormatException error) {
            throw new IllegalStateException("Invalid saved HUD layout: " + value, error);
        }
    }

    private static float clamp(float value, float min, float max) {
        requireFinite("position", value);
        return Math.max(min, Math.min(max, value));
    }

    private static void requireFinite(String name, float value) {
        if (!Float.isFinite(value)) {
            throw new IllegalArgumentException(name + " must be finite");
        }
    }

    private static boolean parseBoolean(String value) {
        if ("true".equals(value)) {
            return true;
        }
        if ("false".equals(value)) {
            return false;
        }
        throw new IllegalStateException("Invalid saved HUD visibility: " + value);
    }
}
