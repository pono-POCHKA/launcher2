package dev.redlauncher.core;

import java.util.List;
import java.util.Objects;
import java.util.regex.Pattern;

public record ModuleSetting(
        String id,
        String name,
        String description,
        Type type,
        String defaultValue,
        double minimum,
        double maximum,
        double step,
        List<String> options
) {
    private static final Pattern ID = Pattern.compile("[a-z0-9][a-z0-9._-]{0,63}");
    private static final Pattern COLOR = Pattern.compile("#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{8})");

    public ModuleSetting {
        if (id == null || !ID.matcher(id).matches()) {
            throw new IllegalArgumentException("Invalid setting id: " + id);
        }
        Objects.requireNonNull(name, "name");
        Objects.requireNonNull(description, "description");
        Objects.requireNonNull(type, "type");
        options = List.copyOf(options);
        if (type == Type.SLIDER
                && (!Double.isFinite(minimum) || !Double.isFinite(maximum) || !Double.isFinite(step)
                || minimum >= maximum || step <= 0)) {
            throw new IllegalArgumentException("Invalid slider bounds for " + id);
        }
        if (type == Type.SELECT && options.isEmpty()) {
            throw new IllegalArgumentException("Select setting must have options: " + id);
        }
        defaultValue = validateValue(id, type, defaultValue, minimum, maximum, options);
    }

    public static ModuleSetting checkbox(String id, String name, String description, boolean defaultValue) {
        return new ModuleSetting(id, name, description, Type.CHECKBOX, Boolean.toString(defaultValue), 0, 0, 0, List.of());
    }

    public static ModuleSetting slider(String id, String name, String description,
                                       double defaultValue, double minimum, double maximum, double step) {
        return new ModuleSetting(id, name, description, Type.SLIDER, Double.toString(defaultValue),
                minimum, maximum, step, List.of());
    }

    public static ModuleSetting select(String id, String name, String description,
                                       String defaultValue, List<String> options) {
        return new ModuleSetting(id, name, description, Type.SELECT, defaultValue, 0, 0, 0, options);
    }

    public static ModuleSetting color(String id, String name, String description, String defaultValue) {
        return new ModuleSetting(id, name, description, Type.COLOR, defaultValue, 0, 0, 0, List.of());
    }

    public String validate(String value) {
        return validateValue(id, type, value, minimum, maximum, options);
    }

    private static String validateValue(String id, Type type, String value, double minimum,
                                        double maximum, List<String> options) {
        Objects.requireNonNull(value, "value");
        return switch (type) {
            case CHECKBOX -> {
                if (!"true".equals(value) && !"false".equals(value)) {
                    throw new IllegalArgumentException("Expected true or false for " + id);
                }
                yield value;
            }
            case SLIDER -> {
                double parsed;
                try {
                    parsed = Double.parseDouble(value);
                } catch (NumberFormatException error) {
                    throw new IllegalArgumentException("Expected a numeric value for " + id, error);
                }
                if (!Double.isFinite(parsed) || parsed < minimum || parsed > maximum) {
                    throw new IllegalArgumentException("Value is outside slider bounds for " + id);
                }
                yield Double.toString(parsed);
            }
            case SELECT -> {
                if (!options.contains(value)) {
                    throw new IllegalArgumentException("Unknown option for " + id + ": " + value);
                }
                yield value;
            }
            case COLOR -> {
                if (!COLOR.matcher(value).matches()) {
                    throw new IllegalArgumentException("Expected a #RRGGBB or #AARRGGBB color for " + id);
                }
                yield value.toUpperCase(java.util.Locale.ROOT);
            }
        };
    }

    public enum Type {
        CHECKBOX,
        SLIDER,
        SELECT,
        COLOR
    }
}
