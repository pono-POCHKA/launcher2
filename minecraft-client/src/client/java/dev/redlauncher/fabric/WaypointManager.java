package dev.redlauncher.fabric;

import dev.redlauncher.core.ConfigManager;
import net.minecraft.client.Minecraft;
import net.minecraft.client.multiplayer.ServerData;
import net.minecraft.resources.ResourceKey;

import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

final class WaypointManager {
    private static final String PREFIX = "world.waypoint.";
    private final ConfigManager config;

    WaypointManager(ConfigManager config) {
        this.config = config;
    }

    List<Waypoint> list() {
        Map<String, String> values = config.entriesWithPrefix(PREFIX);
        Set<String> ids = new HashSet<>();
        for (String key : values.keySet()) {
            String remainder = key.substring(PREFIX.length());
            int separator = remainder.indexOf('.');
            if (separator > 0) {
                ids.add(remainder.substring(0, separator));
            }
        }
        return ids.stream()
                .map(id -> read(values, id))
                .sorted(Comparator.comparing(Waypoint::name, String.CASE_INSENSITIVE_ORDER))
                .toList();
    }

    List<Waypoint> listForWorld(String worldId) {
        return list().stream().filter(waypoint -> waypoint.worldId().equals(worldId)).toList();
    }

    Waypoint add(String name, String worldId, double x, double y, double z) {
        Waypoint waypoint = validate(new Waypoint(UUID.randomUUID().toString(), name, worldId, x, y, z));
        write(waypoint);
        return waypoint;
    }

    Waypoint update(String id, String name, String worldId, double x, double y, double z) {
        if (list().stream().noneMatch(waypoint -> waypoint.id().equals(id))) {
            throw new IllegalArgumentException("Waypoint not found: " + id);
        }
        Waypoint waypoint = validate(new Waypoint(id, name, worldId, x, y, z));
        write(waypoint);
        return waypoint;
    }

    void remove(String id) {
        Set<String> removals = config.keysWithPrefix(PREFIX + id + ".");
        if (removals.isEmpty()) {
            throw new IllegalArgumentException("Waypoint not found: " + id);
        }
        config.update(Map.of(), removals);
    }

    static String currentWorldId(Minecraft client) {
        if (client.level == null) {
            return "";
        }
        String world;
        if (client.getSingleplayerServer() != null) {
            world = "singleplayer:" + client.getSingleplayerServer().getWorldData().getLevelName();
        } else {
            ServerData server = client.getCurrentServer();
            world = server == null ? "unknown" : "server:" + server.ip.toLowerCase(java.util.Locale.ROOT);
        }
        ResourceKey<?> dimension = client.level.dimension();
        return world + "|" + dimension.identifier();
    }

    private Waypoint read(Map<String, String> values, String id) {
        try {
            return validate(new Waypoint(
                    id,
                    required(values, id, "name"),
                    required(values, id, "world"),
                    Double.parseDouble(required(values, id, "x")),
                    Double.parseDouble(required(values, id, "y")),
                    Double.parseDouble(required(values, id, "z"))
            ));
        } catch (RuntimeException error) {
            throw new IllegalStateException("Invalid saved waypoint " + id, error);
        }
    }

    private static String required(Map<String, String> values, String id, String field) {
        String value = values.get(PREFIX + id + "." + field);
        if (value == null) {
            throw new IllegalStateException("Missing waypoint field: " + field);
        }
        return value;
    }

    private void write(Waypoint waypoint) {
        String prefix = PREFIX + waypoint.id() + ".";
        config.update(Map.of(
                prefix + "name", waypoint.name(),
                prefix + "world", waypoint.worldId(),
                prefix + "x", Double.toString(waypoint.x()),
                prefix + "y", Double.toString(waypoint.y()),
                prefix + "z", Double.toString(waypoint.z())
        ), Set.of());
    }

    private static Waypoint validate(Waypoint waypoint) {
        if (waypoint.id() == null || !waypoint.id().matches("[A-Fa-f0-9-]{36}")) {
            throw new IllegalArgumentException("Invalid waypoint id");
        }
        if (waypoint.name() == null || waypoint.name().isBlank() || waypoint.name().length() > 32
                || waypoint.name().codePoints().anyMatch(Character::isISOControl)) {
            throw new IllegalArgumentException("Waypoint name must be 1-32 printable characters");
        }
        if (waypoint.worldId() == null || waypoint.worldId().isBlank() || waypoint.worldId().length() > 256
                || waypoint.worldId().codePoints().anyMatch(Character::isISOControl)) {
            throw new IllegalArgumentException("Invalid waypoint world");
        }
        for (double coordinate : new double[]{waypoint.x(), waypoint.y(), waypoint.z()}) {
            if (!Double.isFinite(coordinate) || Math.abs(coordinate) > 30_000_000) {
                throw new IllegalArgumentException("Waypoint coordinate is outside the supported range");
            }
        }
        return waypoint;
    }

    record Waypoint(String id, String name, String worldId, double x, double y, double z) {
    }

}
