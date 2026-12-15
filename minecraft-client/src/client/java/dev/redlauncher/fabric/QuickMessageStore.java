package dev.redlauncher.fabric;

import dev.redlauncher.core.ConfigManager;

import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

final class QuickMessageStore {
    private static final String PREFIX = "utility.quick-message.";
    private final ConfigManager config;

    QuickMessageStore(ConfigManager config) {
        this.config = config;
    }

    List<Message> list() {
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
                .map(id -> {
                    String text = values.get(PREFIX + id + ".text");
                    if (text == null) {
                        throw new IllegalStateException("Missing saved quick message: " + id);
                    }
                    return new Message(id, validate(text));
                })
                .sorted(Comparator.comparing(Message::text, String.CASE_INSENSITIVE_ORDER))
                .toList();
    }

    Message add(String text) {
        String validated = validate(text);
        Message message = new Message(UUID.randomUUID().toString(), validated);
        config.set(PREFIX + message.id() + ".text", message.text());
        return message;
    }

    void remove(String id) {
        Set<String> keys = config.keysWithPrefix(PREFIX + id + ".");
        if (keys.isEmpty()) {
            throw new IllegalArgumentException("Quick message not found");
        }
        config.update(Map.of(), keys);
    }

    static String validate(String text) {
        if (text == null || text.isBlank() || text.length() > 256
                || text.codePoints().anyMatch(Character::isISOControl)) {
            throw new IllegalArgumentException("Message must be 1-256 printable characters");
        }
        return text;
    }

    record Message(String id, String text) {
    }
}
