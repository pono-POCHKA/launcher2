package dev.redlauncher.fabric;

import dev.redlauncher.core.ConfigManager;
import dev.redlauncher.core.EventBus;
import dev.redlauncher.core.ModuleManager;
import net.minecraft.client.Minecraft;
import net.minecraft.client.multiplayer.PlayerInfo;

import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

final class SocialManager {
    private static final String FRIEND_PREFIX = "social.friend.";
    private static final String BLOCK_PREFIX = "social.block.";
    private static final long NOTIFICATION_MILLIS = 5_000;

    private final ConfigManager config;
    private final ModuleManager modules;
    private Object lastConnection;
    private Set<String> previousOnline = Set.of();
    private Map<String, Presence> presence = Map.of();
    private String notification = "";
    private long notificationUntil;
    private String localStatus = "online";
    private String currentServer = "Not connected";

    SocialManager(EventBus events, ConfigManager config, ModuleManager modules) {
        this.config = config;
        this.modules = modules;
        events.subscribe(ClientTickEvent.class, event -> update(event.client()));
    }

    List<Contact> friends() {
        return readContacts(FRIEND_PREFIX);
    }

    List<Contact> blocked() {
        return readContacts(BLOCK_PREFIX);
    }

    void addFriend(String username) {
        addContact(FRIEND_PREFIX, username);
    }

    void addBlocked(String username) {
        addContact(BLOCK_PREFIX, username);
    }

    void removeFriend(String id) {
        removeContact(FRIEND_PREFIX, id);
    }

    void removeBlocked(String id) {
        removeContact(BLOCK_PREFIX, id);
    }

    String status(String username) {
        Presence current = presence.get(normalize(username));
        return current == null ? "offline" : current.state();
    }

    String server(String username) {
        Presence current = presence.get(normalize(username));
        return current == null ? "private / unknown" : current.server();
    }

    String localStatus() {
        return localStatus;
    }

    String currentServer() {
        return currentServer;
    }

    String notification() {
        return System.currentTimeMillis() < notificationUntil ? notification : "";
    }

    private void update(Minecraft client) {
        localStatus = client.player == null ? "online" : "playing";
        if (client.getCurrentServer() != null) {
            currentServer = client.getCurrentServer().name;
        } else if (client.getSingleplayerServer() != null) {
            currentServer = "Singleplayer";
        } else {
            currentServer = "Not connected";
        }

        Set<String> currentOnline = new HashSet<>();
        Map<String, Presence> nextPresence = new HashMap<>();
        if (client.getConnection() != null) {
            for (PlayerInfo info : client.getConnection().getOnlinePlayers()) {
                String name = info.getProfile().name();
                String normalized = normalize(name);
                boolean entityLoaded = client.level != null && client.level.players().stream()
                        .anyMatch(player -> player.getGameProfile().id().equals(info.getProfile().id()));
                String state = entityLoaded ? "playing" : "online";
                nextPresence.put(normalized, new Presence(state, currentServer));
                currentOnline.add(normalized);
            }
        }

        Object connection = client.getConnection();
        if (connection != lastConnection) {
            lastConnection = connection;
            previousOnline = currentOnline;
        } else if (modules.isEnabled("social.notifications")) {
            Set<String> blockedNames = blocked().stream().map(contact -> normalize(contact.username()))
                    .collect(java.util.stream.Collectors.toSet());
            for (String name : currentOnline) {
                if (!previousOnline.contains(name) && !blockedNames.contains(name)
                        && friends().stream().anyMatch(friend -> normalize(friend.username()).equals(name))) {
                    notification = "Friend joined: " + displayName(name);
                    notificationUntil = System.currentTimeMillis() + NOTIFICATION_MILLIS;
                }
            }
            for (String name : previousOnline) {
                if (!currentOnline.contains(name) && !blockedNames.contains(name)
                        && friends().stream().anyMatch(friend -> normalize(friend.username()).equals(name))) {
                    notification = "Friend left: " + displayName(name);
                    notificationUntil = System.currentTimeMillis() + NOTIFICATION_MILLIS;
                }
            }
            previousOnline = currentOnline;
        } else {
            previousOnline = currentOnline;
        }
        presence = Map.copyOf(nextPresence);
    }

    private List<Contact> readContacts(String prefix) {
        Map<String, String> values = config.entriesWithPrefix(prefix);
        Set<String> ids = new HashSet<>();
        for (String key : values.keySet()) {
            String remainder = key.substring(prefix.length());
            int separator = remainder.indexOf('.');
            if (separator > 0) {
                ids.add(remainder.substring(0, separator));
            }
        }
        return ids.stream()
                .map(id -> {
                    String username = values.get(prefix + id + ".username");
                    if (username == null) {
                        throw new IllegalStateException("Missing saved social contact: " + id);
                    }
                    return new Contact(id, validateUsername(username));
                })
                .sorted(Comparator.comparing(Contact::username, String.CASE_INSENSITIVE_ORDER))
                .toList();
    }

    private void addContact(String prefix, String username) {
        String validated = validateUsername(username);
        boolean exists = readContacts(prefix).stream()
                .anyMatch(contact -> normalize(contact.username()).equals(normalize(validated)));
        if (exists) {
            throw new IllegalArgumentException("Contact already exists");
        }
        config.set(prefix + UUID.randomUUID() + ".username", validated);
    }

    private void removeContact(String prefix, String id) {
        Set<String> keys = config.keysWithPrefix(prefix + id + ".");
        if (keys.isEmpty()) {
            throw new IllegalArgumentException("Contact not found");
        }
        config.update(Map.of(), keys);
    }

    private static String validateUsername(String value) {
        if (value == null || !value.matches("[A-Za-z0-9_]{1,16}")) {
            throw new IllegalArgumentException("Minecraft usernames must be 1-16 letters, numbers or underscores");
        }
        return value;
    }

    private static String normalize(String value) {
        return value.toLowerCase(Locale.ROOT);
    }

    private static String displayName(String normalized) {
        return normalized.isEmpty() ? normalized : Character.toUpperCase(normalized.charAt(0)) + normalized.substring(1);
    }

    record Contact(String id, String username) {
    }

    private record Presence(String state, String server) {
    }
}
