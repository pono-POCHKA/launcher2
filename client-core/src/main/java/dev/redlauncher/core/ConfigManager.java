package dev.redlauncher.core;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.Map;
import java.util.Objects;
import java.util.Properties;
import java.util.HashSet;
import java.util.Set;
import java.util.TreeMap;
import java.util.regex.Pattern;

public final class ConfigManager {
    private static final Pattern PROFILE_NAME = Pattern.compile("[A-Za-z0-9._-]{1,64}");

    private final Path directory;
    private final Path file;
    private final Properties values = new Properties();

    public ConfigManager(Path directory, String profileName) throws IOException {
        this.directory = Objects.requireNonNull(directory, "directory").toAbsolutePath().normalize();
        if (profileName == null || !PROFILE_NAME.matcher(profileName).matches()) {
            throw new IllegalArgumentException("Invalid profile name: " + profileName);
        }
        this.file = this.directory.resolve(profileName + ".properties");
        Files.createDirectories(this.directory);
        if (Files.exists(file)) {
            try (InputStream input = Files.newInputStream(file)) {
                values.load(input);
            }
        }
    }

    public synchronized String get(String key, String fallback) {
        return values.getProperty(validateKey(key), fallback);
    }

    public synchronized boolean getBoolean(String key, boolean fallback) {
        String value = values.getProperty(validateKey(key));
        if (value == null) {
            return fallback;
        }
        if ("true".equalsIgnoreCase(value)) {
            return true;
        }
        if ("false".equalsIgnoreCase(value)) {
            return false;
        }
        throw new IllegalStateException("Invalid boolean config value for " + key + ": " + value);
    }

    public synchronized void set(String key, String value) {
        update(Map.of(key, value), Set.of());
    }

    public synchronized void setBoolean(String key, boolean value) {
        set(key, Boolean.toString(value));
    }

    public synchronized void remove(String key) {
        update(Map.of(), Set.of(key));
    }

    public synchronized Map<String, String> snapshot() {
        Map<String, String> result = new TreeMap<>();
        for (String key : values.stringPropertyNames()) {
            result.put(key, values.getProperty(key));
        }
        return Map.copyOf(result);
    }

    public synchronized void update(Map<String, String> updates, Set<String> removals) {
        Objects.requireNonNull(updates, "updates");
        Objects.requireNonNull(removals, "removals");
        Properties previous = new Properties();
        previous.putAll(values);
        try {
            for (String key : removals) {
                values.remove(validateKey(key));
            }
            for (Map.Entry<String, String> entry : updates.entrySet()) {
                values.setProperty(validateKey(entry.getKey()), Objects.requireNonNull(entry.getValue(), "config value"));
            }
            persist();
        } catch (IOException error) {
            values.clear();
            values.putAll(previous);
            throw new IllegalStateException("Could not save client config: " + file, error);
        } catch (RuntimeException error) {
            values.clear();
            values.putAll(previous);
            throw error;
        }
    }

    public synchronized void replacePrefix(String prefix, Map<String, String> replacements) {
        Objects.requireNonNull(prefix, "prefix");
        Objects.requireNonNull(replacements, "replacements");
        Set<String> removals = new HashSet<>();
        for (String key : values.stringPropertyNames()) {
            if (key.startsWith(prefix)) {
                removals.add(key);
            }
        }
        for (String key : replacements.keySet()) {
            if (!key.startsWith(prefix)) {
                throw new IllegalArgumentException("Replacement key is outside prefix: " + key);
            }
        }
        update(replacements, removals);
    }

    public synchronized Map<String, String> entriesWithPrefix(String prefix) {
        Objects.requireNonNull(prefix, "prefix");
        Map<String, String> result = new TreeMap<>();
        for (String key : values.stringPropertyNames()) {
            if (key.startsWith(prefix)) {
                result.put(key, values.getProperty(key));
            }
        }
        return Map.copyOf(result);
    }

    public synchronized Set<String> keysWithPrefix(String prefix) {
        return Set.copyOf(entriesWithPrefix(prefix).keySet());
    }

    public Path file() {
        return file;
    }

    private void persist() throws IOException {
        Path temporary = Files.createTempFile(directory, "config-", ".tmp");
        try {
            try (OutputStream output = Files.newOutputStream(temporary)) {
                values.store(output, "RED LAUNCHER client profile");
            }
            try {
                Files.move(temporary, file, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
            } catch (AtomicMoveNotSupportedException error) {
                Files.move(temporary, file, StandardCopyOption.REPLACE_EXISTING);
            }
        } finally {
            Files.deleteIfExists(temporary);
        }
    }

    private static String validateKey(String key) {
        if (key == null || key.isBlank() || key.length() > 160) {
            throw new IllegalArgumentException("Invalid config key: " + key);
        }
        return key;
    }
}
