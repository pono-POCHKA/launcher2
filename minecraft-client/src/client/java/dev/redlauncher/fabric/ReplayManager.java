package dev.redlauncher.fabric;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import dev.redlauncher.core.EventBus;
import net.minecraft.client.Minecraft;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.entity.LivingEntity;
import net.minecraft.world.entity.player.Player;
import net.minecraft.world.phys.Vec3;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.io.FilterInputStream;
import java.io.FilterOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.io.OutputStreamWriter;
import java.nio.charset.StandardCharsets;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.DirectoryStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.nio.file.attribute.FileTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.zip.GZIPInputStream;
import java.util.zip.GZIPOutputStream;

final class ReplayManager {
    private static final Logger LOGGER = LoggerFactory.getLogger("RED LAUNCHER Replay");
    private static final Gson GSON = new GsonBuilder().create();
    private static final long MAX_CLIP_MILLIS = 5 * 60 * 1_000L;
    private static final long MAX_STORAGE_BYTES = 500L * 1024 * 1024;
    private static final long MAX_UNCOMPRESSED_BYTES = 256L * 1024 * 1024;
    private static final long SAMPLE_INTERVAL_TICKS = 4;
    private static final int MAX_ENTITIES_PER_FRAME = 128;
    private static final String FILE_PATTERN = "replay-[0-9]+-[a-f0-9-]{36}\\.rpl";

    private final Path directory;
    private final ExecutorService saveExecutor = Executors.newSingleThreadExecutor(task -> {
        Thread thread = new Thread(task, "RED LAUNCHER Replay Writer");
        thread.setDaemon(false);
        return thread;
    });
    private RecordingBuilder active;
    private volatile String status = "Replay capture is idle";
    private CompletableFuture<Void> pendingSave = CompletableFuture.completedFuture(null);

    ReplayManager(EventBus events, Path gameDirectory) {
        directory = gameDirectory.resolve("redlauncher").resolve("replays").toAbsolutePath().normalize();
        events.subscribe(ClientTickEvent.class, event -> capture(event.client(), event.tick()));
    }

    synchronized boolean isRecording() {
        return active != null;
    }

    String status() {
        return status;
    }

    synchronized void startRecording(Minecraft client) throws IOException {
        if (active != null) {
            throw new IllegalStateException("A replay is already being recorded");
        }
        if (!pendingSave.isDone()) {
            throw new IllegalStateException("The previous replay is still being saved");
        }
        if (client.player == null || client.level == null) {
            throw new IllegalStateException("Join a world before recording a replay");
        }
        Files.createDirectories(directory);
        long storedBytes = storedBytes();
        if (storedBytes >= MAX_STORAGE_BYTES) {
            throw new IllegalStateException("Replay storage is full; delete a recording before starting another");
        }
        active = new RecordingBuilder(
                System.currentTimeMillis(),
                client.level.dimension().identifier().toString(),
                client.getSingleplayerServer() != null
        );
        status = "Recording local entity snapshots (5-minute maximum)";
    }

    synchronized void stopRecording() throws IOException {
        if (active == null) {
            throw new IllegalStateException("No replay is currently being recorded");
        }
        RecordingBuilder builder = active;
        active = null;
        long duration = Math.min(MAX_CLIP_MILLIS,
                Math.max(0, System.currentTimeMillis() - builder.startedAtMillis));
        Recording recording = new Recording(1, builder.dimension, builder.startedAtMillis,
                duration, builder.singleplayer, List.copyOf(builder.frames));
        if (recording.frames().isEmpty()) {
            status = "Recording discarded: no snapshots were captured";
            return;
        }
        status = "Saving replay...";
        pendingSave = CompletableFuture.runAsync(() -> {
            try {
                save(recording);
            } catch (IOException error) {
                status = "Replay save failed: " + error.getMessage();
                LOGGER.error(status, error);
            }
        }, saveExecutor);
    }

    synchronized List<ReplayInfo> list() throws IOException {
        if (!Files.isDirectory(directory)) {
            return List.of();
        }
        List<ReplayInfo> files = new ArrayList<>();
        try (DirectoryStream<Path> entries = Files.newDirectoryStream(directory, "*.rpl")) {
            for (Path path : entries) {
                if (!path.getFileName().toString().matches(FILE_PATTERN) || !Files.isRegularFile(path)) {
                    continue;
                }
                FileTime modified = Files.getLastModifiedTime(path);
                files.add(new ReplayInfo(path.getFileName().toString(), modified.toMillis(), Files.size(path)));
            }
        }
        return files.stream().sorted(Comparator.comparingLong(ReplayInfo::modifiedAt).reversed()).toList();
    }

    synchronized Recording load(String id) throws IOException {
        Path file = resolveFile(id);
        long size = Files.size(file);
        if (size <= 0 || size > MAX_STORAGE_BYTES) {
            throw new IOException("Replay file is empty or exceeds the supported size");
        }
        Recording recording;
        try (InputStream input = new BoundedInputStream(new GZIPInputStream(Files.newInputStream(file)),
                MAX_UNCOMPRESSED_BYTES);
             InputStreamReader reader = new InputStreamReader(input, StandardCharsets.UTF_8)) {
            recording = GSON.fromJson(reader, Recording.class);
        } catch (RuntimeException error) {
            throw new IOException("Replay file is invalid", error);
        }
        validate(recording);
        return recording;
    }

    synchronized void delete(String id) throws IOException {
        Files.delete(resolveFile(id));
        status = "Replay deleted";
    }

    synchronized void shutdown() {
        try {
            if (active != null) {
                stopRecording();
            }
        } catch (IOException | RuntimeException error) {
            status = "Could not finish saving replay: " + error.getMessage();
            LOGGER.error(status, error);
        } finally {
            saveExecutor.shutdown();
        }
        try {
            if (!saveExecutor.awaitTermination(30, TimeUnit.SECONDS)) {
                status = "Replay save is still running; the replay writer will finish before process exit";
                LOGGER.warn(status);
            }
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            status = "Interrupted while waiting for replay save";
            LOGGER.error(status, error);
        }
    }

    private synchronized void capture(Minecraft client, long tick) {
        if (active == null) {
            return;
        }
        if (client.player == null || client.level == null) {
            try {
                stopRecording();
                status = "Recording stopped because the world was closed";
            } catch (IOException | RuntimeException error) {
                status = "Could not save replay: " + error.getMessage();
                LOGGER.error(status, error);
            }
            return;
        }
        long elapsed = System.currentTimeMillis() - active.startedAtMillis;
        if (elapsed >= MAX_CLIP_MILLIS) {
            try {
                stopRecording();
                status = "Five-minute capture limit reached; replay saved";
            } catch (IOException | RuntimeException error) {
                status = "Could not save replay: " + error.getMessage();
                LOGGER.error(status, error);
            }
            return;
        }
        if (tick % SAMPLE_INTERVAL_TICKS != 0) {
            return;
        }
        Player player = client.player;
        List<EntitySnapshot> entities = new ArrayList<>();
        Vec3 origin = player.position();
        List<Entity> visible = new ArrayList<>();
        for (Entity entity : client.level.entitiesForRendering()) {
            if (entity != player && !entity.isRemoved()) {
                visible.add(entity);
            }
        }
        visible.sort(Comparator.comparingDouble(entity -> entity.distanceToSqr(player)));
        for (Entity entity : visible.stream().limit(MAX_ENTITIES_PER_FRAME).toList()) {
            entities.add(new EntitySnapshot(
                    entity.getUUID().toString(),
                    bounded(entity.getDisplayName().getString(), 64),
                    entity.getType().toString(),
                    entity.getX(), entity.getY(), entity.getZ(),
                    entity.getYRot(), entity.getXRot(),
                    entity instanceof LivingEntity living ? living.getHealth() : -1
            ));
        }
        active.frames.add(new Frame(
                elapsed,
                origin.x, origin.y, origin.z,
                player.getYRot(), player.getXRot(),
                List.copyOf(entities)
        ));
    }

    private void save(Recording recording) throws IOException {
        Files.createDirectories(directory);
        long currentBytes = storedBytes();
        long remainingBytes = MAX_STORAGE_BYTES - currentBytes;
        if (remainingBytes <= 0) {
            throw new IOException("Replay storage limit of 500 MiB has been reached");
        }
        Path temporary = Files.createTempFile(directory, "recording-", ".tmp");
        try {
            try (OutputStream file = Files.newOutputStream(temporary);
                 LimitedOutputStream bounded = new LimitedOutputStream(file, remainingBytes);
                 GZIPOutputStream gzip = new GZIPOutputStream(bounded);
                 OutputStreamWriter writer = new OutputStreamWriter(gzip, StandardCharsets.UTF_8)) {
                GSON.toJson(recording, writer);
            }
            currentBytes = storedBytes();
            long recordingBytes = Files.size(temporary);
            if (currentBytes + recordingBytes > MAX_STORAGE_BYTES) {
                throw new IOException("Replay storage limit of 500 MiB would be exceeded");
            }
            String filename = "replay-" + recording.startedAtMillis() + "-" + UUID.randomUUID() + ".rpl";
            Path target = directory.resolve(filename);
            try {
                Files.move(temporary, target, StandardCopyOption.ATOMIC_MOVE);
            } catch (AtomicMoveNotSupportedException error) {
                Files.move(temporary, target);
            }
            status = "Replay saved: " + filename;
        } catch (IOException error) {
            status = "Replay save failed: " + error.getMessage();
            throw error;
        } finally {
            Files.deleteIfExists(temporary);
        }
    }

    private long storedBytes() throws IOException {
        if (!Files.isDirectory(directory)) {
            return 0;
        }
        long total = 0;
        try (DirectoryStream<Path> entries = Files.newDirectoryStream(directory, "*.rpl")) {
            for (Path path : entries) {
                if (Files.isRegularFile(path) && path.getFileName().toString().matches(FILE_PATTERN)) {
                    total = Math.addExact(total, Files.size(path));
                }
            }
        }
        return total;
    }

    private Path resolveFile(String id) throws IOException {
        if (id == null || !id.matches(FILE_PATTERN)) {
            throw new IOException("Invalid replay identifier");
        }
        Path file = directory.resolve(id).normalize();
        if (!file.getParent().equals(directory)) {
            throw new IOException("Replay path is outside the replay directory");
        }
        return file;
    }

    private static void validate(Recording recording) throws IOException {
        if (recording == null || recording.schemaVersion() != 1 || recording.frames() == null
                || recording.frames().isEmpty() || recording.frames().size() > 1_500
                || recording.durationMillis() < 0 || recording.durationMillis() > MAX_CLIP_MILLIS) {
            throw new IOException("Replay metadata is invalid or outside supported limits");
        }
        long previous = -1;
        for (Frame frame : recording.frames()) {
            if (frame == null || frame.elapsedMillis() < previous
                    || frame.elapsedMillis() > recording.durationMillis() || frame.entities() == null
                    || frame.entities().size() > MAX_ENTITIES_PER_FRAME
                    || !Double.isFinite(frame.playerX()) || !Double.isFinite(frame.playerY())
                    || !Double.isFinite(frame.playerZ()) || !Float.isFinite(frame.playerYaw())
                    || !Float.isFinite(frame.playerPitch())
                    || Math.abs(frame.playerX()) > 30_000_000 || Math.abs(frame.playerY()) > 30_000_000
                    || Math.abs(frame.playerZ()) > 30_000_000) {
                throw new IOException("Replay frame is invalid or outside supported limits");
            }
            for (EntitySnapshot entity : frame.entities()) {
                if (entity == null || entity.name() == null || entity.type() == null
                        || entity.name().length() > 64 || entity.type().length() > 128
                        || !Double.isFinite(entity.x()) || !Double.isFinite(entity.y())
                        || !Double.isFinite(entity.z()) || Math.abs(entity.x()) > 30_000_000
                        || Math.abs(entity.y()) > 30_000_000 || Math.abs(entity.z()) > 30_000_000
                        || !Float.isFinite(entity.yaw()) || !Float.isFinite(entity.pitch())
                        || !Float.isFinite(entity.health())) {
                    throw new IOException("Replay contains an invalid entity snapshot");
                }
            }
            previous = frame.elapsedMillis();
        }
    }

    private static String bounded(String value, int maxLength) {
        return value.length() <= maxLength ? value : value.substring(0, maxLength);
    }

    record ReplayInfo(String id, long modifiedAt, long sizeBytes) {
    }

    record Recording(int schemaVersion, String dimension, long startedAtMillis, long durationMillis,
                     boolean singleplayer, List<Frame> frames) {
    }

    record Frame(long elapsedMillis, double playerX, double playerY, double playerZ,
                 float playerYaw, float playerPitch, List<EntitySnapshot> entities) {
    }

    record EntitySnapshot(String uuid, String name, String type, double x, double y, double z,
                          float yaw, float pitch, float health) {
    }

    private static final class RecordingBuilder {
        private final long startedAtMillis;
        private final String dimension;
        private final boolean singleplayer;
        private final List<Frame> frames = new ArrayList<>();

        private RecordingBuilder(long startedAtMillis, String dimension, boolean singleplayer) {
            this.startedAtMillis = startedAtMillis;
            this.dimension = dimension;
            this.singleplayer = singleplayer;
        }
    }

    private static final class BoundedInputStream extends FilterInputStream {
        private final long limit;
        private long bytesRead;

        private BoundedInputStream(InputStream input, long limit) {
            super(input);
            this.limit = limit;
        }

        @Override
        public int read() throws IOException {
            if (bytesRead >= limit) {
                if (super.read() == -1) {
                    return -1;
                }
                throw new IOException("Replay exceeds the 256 MiB decompression limit");
            }
            int value = super.read();
            if (value != -1) {
                bytesRead++;
            }
            return value;
        }

        @Override
        public int read(byte[] buffer, int offset, int length) throws IOException {
            if (length == 0) {
                return 0;
            }
            if (bytesRead >= limit) {
                return read() == -1 ? -1 : fail();
            }
            int allowed = (int) Math.min(length, limit - bytesRead);
            int count = super.read(buffer, offset, allowed);
            if (count > 0) {
                bytesRead += count;
            }
            return count;
        }

        private int fail() throws IOException {
            throw new IOException("Replay exceeds the 256 MiB decompression limit");
        }
    }

    private static final class LimitedOutputStream extends FilterOutputStream {
        private final long limit;
        private long bytesWritten;

        private LimitedOutputStream(OutputStream output, long limit) {
            super(output);
            this.limit = limit;
        }

        @Override
        public void write(int value) throws IOException {
            if (bytesWritten >= limit) {
                throw new IOException("Replay exceeds the 500 MiB storage limit");
            }
            out.write(value);
            bytesWritten++;
        }

        @Override
        public void write(byte[] buffer, int offset, int length) throws IOException {
            if (length < 0 || bytesWritten + length > limit) {
                throw new IOException("Replay exceeds the 500 MiB storage limit");
            }
            out.write(buffer, offset, length);
            bytesWritten += length;
        }
    }
}
