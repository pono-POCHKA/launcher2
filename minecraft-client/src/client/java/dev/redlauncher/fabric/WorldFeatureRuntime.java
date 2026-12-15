package dev.redlauncher.fabric;

import dev.redlauncher.core.EventBus;
import dev.redlauncher.core.ModuleManager;
import net.minecraft.client.Minecraft;
import net.minecraft.core.BlockPos;
import net.minecraft.world.level.material.MapColor;
import net.minecraft.world.level.levelgen.Heightmap;

import java.util.List;

final class WorldFeatureRuntime {
    private static final int MAP_SIZE = 17;
    private static final int BLOCKS_PER_CELL = 2;
    private final WaypointManager waypoints;
    private final ClientFeatureRuntime features;
    private long sessionStartedAt = System.currentTimeMillis();
    private long stopwatchStartedAt = -1;
    private boolean stopwatchWasEnabled;
    private long lastDeathCount;
    private String deathPosition = "";
    private long tick;
    private int[][] minimap = new int[MAP_SIZE][MAP_SIZE];
    private SkyBlockSnapshot skyBlock = SkyBlockSnapshot.empty();

    WorldFeatureRuntime(EventBus events, WaypointManager waypoints, ClientFeatureRuntime features,
                       ModuleManager modules) {
        this.waypoints = waypoints;
        this.features = features;
        this.stopwatchWasEnabled = modules.isEnabled("utility.stopwatch");
        events.subscribe(ClientTickEvent.class, event -> update(event.client(), event.tick(), modules));
    }

    List<WaypointManager.Waypoint> waypoints(Minecraft client) {
        return waypoints.listForWorld(WaypointManager.currentWorldId(client));
    }

    SkyBlockSnapshot skyBlock() {
        return skyBlock;
    }

    int[][] minimap() {
        return minimap;
    }

    String deathPosition() {
        return deathPosition;
    }

    long sessionSeconds() {
        return Math.max(0, (System.currentTimeMillis() - sessionStartedAt) / 1000);
    }

    long stopwatchSeconds() {
        return stopwatchStartedAt < 0
                ? 0
                : Math.max(0, (System.currentTimeMillis() - stopwatchStartedAt) / 1000);
    }

    private void update(Minecraft client, long currentTick, ModuleManager modules) {
        tick = currentTick;
        if (client.player == null || client.level == null) {
            skyBlock = SkyBlockSnapshot.empty();
            return;
        }
        skyBlock = SkyBlockSnapshot.read(client);
        if (features.localDeaths() > lastDeathCount) {
            lastDeathCount = features.localDeaths();
            deathPosition = features.lastDeathPosition();
        }
        boolean stopwatchEnabled = modules.isEnabled("utility.stopwatch");
        if (stopwatchEnabled && !stopwatchWasEnabled) {
            stopwatchStartedAt = System.currentTimeMillis();
        } else if (!stopwatchEnabled && stopwatchWasEnabled) {
            stopwatchStartedAt = -1;
        }
        stopwatchWasEnabled = stopwatchEnabled;
        if (stopwatchEnabled && stopwatchStartedAt < 0) {
            stopwatchStartedAt = System.currentTimeMillis();
        }
        if (modules.isEnabled("world.minimap") && tick % 5 == 0) {
            minimap = sampleMinimap(client);
        }
    }

    private static int[][] sampleMinimap(Minecraft client) {
        int[][] colors = new int[MAP_SIZE][MAP_SIZE];
        BlockPos player = client.player.blockPosition();
        for (int mapZ = 0; mapZ < MAP_SIZE; mapZ++) {
            for (int mapX = 0; mapX < MAP_SIZE; mapX++) {
                int worldX = player.getX() + (mapX - MAP_SIZE / 2) * BLOCKS_PER_CELL;
                int worldZ = player.getZ() + (mapZ - MAP_SIZE / 2) * BLOCKS_PER_CELL;
                BlockPos probe = new BlockPos(worldX, player.getY(), worldZ);
                if (!client.level.hasChunkAt(probe)) {
                    colors[mapZ][mapX] = 0xFF161616;
                    continue;
                }
                int surfaceY = client.level.getHeight(Heightmap.Types.MOTION_BLOCKING, worldX, worldZ) - 1;
                BlockPos surface = new BlockPos(worldX, surfaceY, worldZ);
                MapColor mapColor = client.level.getBlockState(surface).getMapColor(client.level, surface);
                colors[mapZ][mapX] = 0xFF000000 | mapColor.col;
            }
        }
        return colors;
    }
}
