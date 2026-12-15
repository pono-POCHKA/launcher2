package dev.redlauncher.fabric;

import com.mojang.blaze3d.platform.NativeImage;
import dev.redlauncher.core.ConfigManager;
import net.minecraft.client.Minecraft;
import net.minecraft.client.player.AbstractClientPlayer;
import net.minecraft.client.renderer.texture.DynamicTexture;
import net.minecraft.core.ClientAsset;
import net.minecraft.resources.Identifier;
import net.minecraft.world.entity.player.PlayerSkin;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.io.IOException;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.EnumMap;
import java.util.Map;
import java.util.Optional;

final class CosmeticsManager {
    private static final Logger LOGGER = LoggerFactory.getLogger("RED LAUNCHER Cosmetics");
    private static final byte[] PNG_SIGNATURE = {(byte) 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A};
    private static final Map<Asset, Identifier> TEXTURES = Map.of(
            Asset.SKIN, Identifier.fromNamespaceAndPath("redlauncher", "custom_skin"),
            Asset.CAPE, Identifier.fromNamespaceAndPath("redlauncher", "custom_cape"),
            Asset.ELYTRA, Identifier.fromNamespaceAndPath("redlauncher", "custom_elytra")
    );

    private final ConfigManager config;
    private final Path directory;
    private final EnumMap<Asset, Boolean> loaded = new EnumMap<>(Asset.class);
    private String lastError = "";

    CosmeticsManager(ConfigManager config, Path configDirectory) {
        this.config = config;
        this.directory = configDirectory.resolve("cosmetics").toAbsolutePath().normalize();
        for (Asset asset : Asset.values()) {
            loaded.put(asset, false);
        }
    }

    void loadTextures(Minecraft client) {
        for (Asset asset : Asset.values()) {
            if (loaded.get(asset)) {
                continue;
            }
            Path file = file(asset);
            if (!Files.isRegularFile(file)) {
                loaded.put(asset, true);
                continue;
            }
            try {
                validatePng(file, asset.width, asset.height);
                NativeImage image;
                try (InputStream input = Files.newInputStream(file)) {
                    image = NativeImage.read(input);
                }
                client.getTextureManager().register(TEXTURES.get(asset),
                        new DynamicTexture(() -> "RED LAUNCHER " + asset.name().toLowerCase(), image));
                loaded.put(asset, true);
                config.set("cosmetics.asset." + asset.configName, asset.fileName);
                lastError = "";
            } catch (IOException | RuntimeException error) {
                loaded.put(asset, true);
                lastError = "Could not load " + asset.label + ": " + error.getMessage();
                LOGGER.error(lastError, error);
            }
        }
    }

    void importAsset(Minecraft client, Asset asset, Path source) throws IOException {
        validatePng(source, asset.width, asset.height);
        Files.createDirectories(directory);
        Path temporary = Files.createTempFile(directory, "cosmetic-", ".png");
        try {
            Files.copy(source, temporary, StandardCopyOption.REPLACE_EXISTING);
            validatePng(temporary, asset.width, asset.height);
            Path target = file(asset);
            try {
                Files.move(temporary, target, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
            } catch (AtomicMoveNotSupportedException error) {
                Files.move(temporary, target, StandardCopyOption.REPLACE_EXISTING);
            }
        } finally {
            Files.deleteIfExists(temporary);
        }
        client.getTextureManager().release(TEXTURES.get(asset));
        loaded.put(asset, false);
        config.set("cosmetics.asset." + asset.configName, asset.fileName);
        lastError = "";
        loadTextures(client);
        if (!lastError.isBlank()) {
            throw new IOException(lastError);
        }
    }

    void clearAsset(Minecraft client, Asset asset) throws IOException {
        Files.deleteIfExists(file(asset));
        config.remove("cosmetics.asset." + asset.configName);
        client.getTextureManager().release(TEXTURES.get(asset));
        loaded.put(asset, true);
        lastError = "";
    }

    void releaseTextures(Minecraft client) {
        for (Identifier identifier : TEXTURES.values()) {
            client.getTextureManager().release(identifier);
        }
    }

    boolean hasAsset(Asset asset) {
        return Files.isRegularFile(file(asset));
    }

    String lastError() {
        return lastError;
    }

    PlayerSkin apply(AbstractClientPlayer player, PlayerSkin original) {
        if (player != Minecraft.getInstance().player || RedLauncherClient.MODULES == null) {
            return original;
        }
        Optional<ClientAsset.ResourceTexture> skin = texture(Asset.SKIN, "cosmetics.skin-changer");
        Optional<ClientAsset.ResourceTexture> cape = texture(Asset.CAPE, "cosmetics.cape-system",
                "cosmetics.cloaks");
        Optional<ClientAsset.ResourceTexture> elytra = texture(Asset.ELYTRA, "cosmetics.custom-wings");
        if (skin.isEmpty() && cape.isEmpty() && elytra.isEmpty()) {
            return original;
        }
        return original.with(PlayerSkin.Patch.create(skin, cape, elytra, Optional.empty()));
    }

    private Optional<ClientAsset.ResourceTexture> texture(Asset asset, String... requiredModules) {
        if (!loaded.get(asset) || !Files.isRegularFile(file(asset))) {
            return Optional.empty();
        }
        boolean enabled = false;
        for (String id : requiredModules) {
            if (RedLauncherClient.MODULES.isEnabled(id)) {
                enabled = true;
                break;
            }
        }
        return enabled ? Optional.of(new ClientAsset.ResourceTexture(TEXTURES.get(asset), TEXTURES.get(asset)))
                : Optional.empty();
    }

    private Path file(Asset asset) {
        return directory.resolve(asset.fileName);
    }

    private static void validatePng(Path path, int expectedWidth, int expectedHeight) throws IOException {
        if (!Files.isRegularFile(path) || Files.size(path) < 24 || Files.size(path) > 1_048_576) {
            throw new IllegalArgumentException("PNG must be a regular file between 24 bytes and 1 MiB");
        }
        byte[] header = new byte[24];
        try (InputStream input = Files.newInputStream(path)) {
            int read = input.readNBytes(header, 0, header.length);
            if (read != header.length) {
                throw new IllegalArgumentException("PNG header is incomplete");
            }
        }
        for (int index = 0; index < PNG_SIGNATURE.length; index++) {
            if (header[index] != PNG_SIGNATURE[index]) {
                throw new IllegalArgumentException("Selected image is not a PNG");
            }
        }
        if (header[12] != 'I' || header[13] != 'H' || header[14] != 'D' || header[15] != 'R') {
            throw new IllegalArgumentException("PNG does not contain a valid IHDR header");
        }
        ByteBuffer dimensions = ByteBuffer.wrap(header, 16, 8).order(ByteOrder.BIG_ENDIAN);
        if (dimensions.getInt() != expectedWidth || dimensions.getInt() != expectedHeight) {
            throw new IllegalArgumentException("Expected a " + expectedWidth + "x" + expectedHeight + " PNG");
        }
    }

    enum Asset {
        SKIN("skin.png", "skin", "Skin", 64, 64),
        CAPE("cape.png", "cape", "Cape", 64, 32),
        ELYTRA("elytra.png", "elytra", "Elytra", 64, 32);

        private final String fileName;
        private final String configName;
        private final String label;
        private final int width;
        private final int height;

        Asset(String fileName, String configName, String label, int width, int height) {
            this.fileName = fileName;
            this.configName = configName;
            this.label = label;
            this.width = width;
            this.height = height;
        }
    }
}
