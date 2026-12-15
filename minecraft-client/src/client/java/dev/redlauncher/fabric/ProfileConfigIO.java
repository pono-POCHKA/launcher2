package dev.redlauncher.fabric;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import dev.redlauncher.core.ConfigManager;

import java.io.IOException;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Objects;

final class ProfileConfigIO {
    private static final int SCHEMA_VERSION = 1;
    private static final long MAX_CONFIG_BYTES = 1_048_576;
    private static final Gson GSON = new GsonBuilder().setPrettyPrinting().create();

    private ProfileConfigIO() {
    }

    static void exportTo(Path destination, String profileName, ConfigManager config) throws IOException {
        Objects.requireNonNull(destination, "destination");
        JsonObject document = new JsonObject();
        document.addProperty("schemaVersion", SCHEMA_VERSION);
        document.addProperty("profile", profileName);
        JsonObject values = new JsonObject();
        config.snapshot().forEach(values::addProperty);
        document.add("values", values);
        writeAtomically(destination, GSON.toJson(document));
    }

    static void importFrom(Path source, ConfigManager config) throws IOException {
        Objects.requireNonNull(source, "source");
        long size = Files.size(source);
        if (size <= 0 || size > MAX_CONFIG_BYTES) {
            throw new IllegalArgumentException("Config JSON must be between 1 byte and 1 MiB");
        }
        JsonElement parsed = JsonParser.parseString(Files.readString(source));
        if (!parsed.isJsonObject()) {
            throw new IllegalArgumentException("Config JSON root must be an object");
        }
        JsonObject document = parsed.getAsJsonObject();
        JsonElement schema = document.get("schemaVersion");
        if (schema == null || !schema.isJsonPrimitive() || schema.getAsInt() != SCHEMA_VERSION) {
            throw new IllegalArgumentException("Unsupported config JSON schema version");
        }
        JsonElement valuesElement = document.get("values");
        if (valuesElement == null || !valuesElement.isJsonObject()) {
            throw new IllegalArgumentException("Config JSON must contain a values object");
        }

        Map<String, String> imported = new LinkedHashMap<>();
        for (Map.Entry<String, JsonElement> entry : valuesElement.getAsJsonObject().entrySet()) {
            JsonElement value = entry.getValue();
            if (entry.getKey().isBlank() || entry.getKey().length() > 160
                    || value == null || !value.isJsonPrimitive() || !value.getAsJsonPrimitive().isString()) {
                throw new IllegalArgumentException("Invalid config key/value in JSON");
            }
            imported.put(entry.getKey(), value.getAsString());
        }
        config.update(imported, config.snapshot().keySet());
    }

    private static void writeAtomically(Path destination, String content) throws IOException {
        Path absolute = destination.toAbsolutePath().normalize();
        Path parent = absolute.getParent();
        Files.createDirectories(parent);
        Path temporary = Files.createTempFile(parent, "red-launcher-", ".tmp");
        try {
            Files.writeString(temporary, content);
            try {
                Files.move(temporary, absolute, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
            } catch (AtomicMoveNotSupportedException error) {
                Files.move(temporary, absolute, StandardCopyOption.REPLACE_EXISTING);
            }
        } finally {
            Files.deleteIfExists(temporary);
        }
    }
}
