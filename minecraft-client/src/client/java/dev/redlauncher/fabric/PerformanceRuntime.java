package dev.redlauncher.fabric;

import net.minecraft.client.CloudStatus;
import net.minecraft.client.Minecraft;
import net.minecraft.client.Options;
import net.minecraft.server.level.ParticleStatus;
import org.lwjgl.glfw.GLFW;

import java.util.ArrayDeque;
import java.util.List;
import java.util.Objects;

final class PerformanceRuntime {
    private static final int MAX_FRAME_SAMPLES = 90;

    private final ArrayDeque<Long> frameTimes = new ArrayDeque<>();
    private OptionSnapshot optionSnapshot;
    private Integer originalFramerateLimit;
    private String appliedPreset;
    private long frameTimeNanos;

    void tick(Minecraft client) {
        applySelectedPreset(client);
        applyOptionOverrides(client);
        applyDynamicFps(client);
    }

    void recordFrame(Minecraft client) {
        if (!enabled("performance.frame-time-monitor") && !enabled("performance.fps-graph")) {
            return;
        }
        frameTimeNanos = Math.max(0, client.getFrameTimeNs());
        if (frameTimeNanos > 0) {
            frameTimes.addLast(frameTimeNanos);
            while (frameTimes.size() > MAX_FRAME_SAMPLES) {
                frameTimes.removeFirst();
            }
        }
    }

    long frameTimeNanos() {
        return frameTimeNanos;
    }

    List<Long> frameTimes() {
        return List.copyOf(frameTimes);
    }

    void onConfigReloaded() {
        appliedPreset = null;
    }

    void restoreClientOptions() {
        Minecraft client = Minecraft.getInstance();
        restoreOptionOverrides(client.options);
        restoreFramerateLimit(client.options);
    }

    private void applySelectedPreset(Minecraft client) {
        String preset = RedLauncherClient.CONFIG.get("module.performance.graphics-preset.setting.preset", "custom");
        if (Objects.equals(preset, appliedPreset)) {
            return;
        }
        restoreOptionOverrides(client.options);
        applyPreset(client.options, preset);
        String recommendedPack = "custom".equals(preset) ? "none" : "performance";
        if (!recommendedPack.equals(RedLauncherClient.CONFIG.get(
                "performance.recommended-modrinth-pack", "none"))) {
            RedLauncherClient.CONFIG.set("performance.recommended-modrinth-pack", recommendedPack);
        }
        appliedPreset = preset;
    }

    private static void applyPreset(Options options, String preset) {
        switch (preset) {
            case "low-end" -> {
                options.renderDistance().set(4);
                options.particles().set(ParticleStatus.MINIMAL);
                options.cloudStatus().set(CloudStatus.OFF);
                options.entityShadows().set(false);
                options.biomeBlendRadius().set(0);
                options.mipmapLevels().set(0);
                options.entityDistanceScaling().set(0.5);
                options.bobView().set(false);
            }
            case "balanced" -> {
                options.renderDistance().set(12);
                options.particles().set(ParticleStatus.DECREASED);
                options.cloudStatus().set(CloudStatus.FAST);
                options.entityShadows().set(true);
                options.biomeBlendRadius().set(2);
                options.mipmapLevels().set(3);
                options.entityDistanceScaling().set(1.0);
                options.bobView().set(true);
            }
            case "performance" -> {
                options.renderDistance().set(8);
                options.particles().set(ParticleStatus.DECREASED);
                options.cloudStatus().set(CloudStatus.OFF);
                options.entityShadows().set(false);
                options.biomeBlendRadius().set(0);
                options.mipmapLevels().set(2);
                options.entityDistanceScaling().set(0.75);
                options.bobView().set(false);
            }
            case "maximum-quality" -> {
                options.renderDistance().set(16);
                options.particles().set(ParticleStatus.ALL);
                options.cloudStatus().set(CloudStatus.FANCY);
                options.entityShadows().set(true);
                options.biomeBlendRadius().set(5);
                options.mipmapLevels().set(4);
                options.entityDistanceScaling().set(1.25);
                options.bobView().set(true);
            }
            case "custom" -> {
                return;
            }
            default -> throw new IllegalStateException("Unknown graphics preset: " + preset);
        }
        options.save();
    }

    private void applyOptionOverrides(Minecraft client) {
        Options options = client.options;
        boolean active = anyEnabled(
                "performance.fps-optimizer",
                "performance.entity-culling",
                "performance.particle-optimizer",
                "performance.chunk-loading",
                "performance.rendering-optimizer",
                "performance.memory-optimizer",
                "performance.reduced-animations",
                "performance.reduced-particles"
        );
        if (!active) {
            restoreOptionOverrides(options);
            return;
        }
        if (optionSnapshot == null) {
            optionSnapshot = OptionSnapshot.capture(options);
        }

        int renderDistance = optionSnapshot.renderDistance();
        if (enabled("performance.chunk-loading")) {
            renderDistance = Math.min(renderDistance,
                    (int) setting("performance.chunk-loading", "render-distance", 8));
        }
        if (enabled("performance.memory-optimizer")) {
            renderDistance = Math.min(renderDistance,
                    (int) setting("performance.memory-optimizer", "render-distance", 6));
        }
        boolean changed = set(options.renderDistance(), renderDistance);

        int mipmapLevels = optionSnapshot.mipmapLevels();
        if (enabled("performance.rendering-optimizer")) {
            mipmapLevels = Math.min(mipmapLevels, 2);
        }
        if (enabled("performance.memory-optimizer")) {
            mipmapLevels = Math.min(mipmapLevels,
                    (int) setting("performance.memory-optimizer", "mipmap-levels", 2));
        }
        changed |= set(options.mipmapLevels(), mipmapLevels);

        boolean reduceRendering = enabled("performance.fps-optimizer")
                || enabled("performance.rendering-optimizer");
        changed |= set(options.cloudStatus(), reduceRendering ? CloudStatus.OFF : optionSnapshot.cloudStatus());
        changed |= set(options.entityShadows(), reduceRendering ? false : optionSnapshot.entityShadows());
        changed |= set(options.biomeBlendRadius(),
                reduceRendering ? 0 : optionSnapshot.biomeBlendRadius());

        double entityDistance = optionSnapshot.entityDistanceScaling();
        if (enabled("performance.entity-culling")) {
            entityDistance = Math.min(entityDistance,
                    setting("performance.entity-culling", "distance", 0.75));
        }
        changed |= set(options.entityDistanceScaling(), entityDistance);

        boolean reducedAnimations = enabled("performance.reduced-animations");
        changed |= set(options.bobView(), reducedAnimations ? false : optionSnapshot.bobView());
        changed |= set(options.screenEffectScale(), reducedAnimations
                ? Math.min(optionSnapshot.screenEffectScale(),
                setting("performance.reduced-animations", "screen-effects", 0.5))
                : optionSnapshot.screenEffectScale());

        ParticleStatus particles = optionSnapshot.particles();
        if (enabled("performance.particle-optimizer")) {
            particles = lowerParticleDensity(particles, particleSetting());
        }
        if (enabled("performance.reduced-particles")) {
            particles = ParticleStatus.MINIMAL;
        }
        changed |= set(options.particles(), particles);
        if (changed) {
            options.save();
        }
    }

    private void applyDynamicFps(Minecraft client) {
        Options options = client.options;
        if (!enabled("performance.dynamic-fps")) {
            restoreFramerateLimit(options);
            return;
        }
        if (originalFramerateLimit == null) {
            originalFramerateLimit = options.framerateLimit().get();
        }
        long window = client.getWindow().handle();
        boolean inactive = client.getWindow().isMinimized()
                || GLFW.glfwGetWindowAttrib(window, GLFW.GLFW_FOCUSED) == GLFW.GLFW_FALSE;
        int target = inactive
                ? Math.min(originalFramerateLimit,
                (int) setting("performance.dynamic-fps", "background-fps", 15))
                : originalFramerateLimit;
        set(options.framerateLimit(), target);
    }

    private void restoreOptionOverrides(Options options) {
        if (optionSnapshot == null) {
            return;
        }
        boolean changed = optionSnapshot.restore(options);
        optionSnapshot = null;
        if (changed) {
            options.save();
        }
    }

    private void restoreFramerateLimit(Options options) {
        if (originalFramerateLimit == null) {
            return;
        }
        boolean changed = set(options.framerateLimit(), originalFramerateLimit);
        originalFramerateLimit = null;
        if (changed) {
            options.save();
        }
    }

    private static ParticleStatus lowerParticleDensity(ParticleStatus current, ParticleStatus requested) {
        return particleRank(current) >= particleRank(requested) ? current : requested;
    }

    private ParticleStatus particleSetting() {
        String value = RedLauncherClient.CONFIG.get(
                "module.performance.particle-optimizer.setting.density", "DECREASED");
        try {
            return ParticleStatus.valueOf(value);
        } catch (IllegalArgumentException error) {
            throw new IllegalStateException("Invalid particle density: " + value, error);
        }
    }

    private static int particleRank(ParticleStatus value) {
        return switch (value) {
            case ALL -> 0;
            case DECREASED -> 1;
            case MINIMAL -> 2;
        };
    }

    private static boolean anyEnabled(String... ids) {
        for (String id : ids) {
            if (enabled(id)) {
                return true;
            }
        }
        return false;
    }

    private static boolean enabled(String id) {
        return RedLauncherClient.MODULES.isEnabled(id);
    }

    private static double setting(String moduleId, String settingId, double fallback) {
        String value = RedLauncherClient.CONFIG.get(
                "module." + moduleId + ".setting." + settingId, Double.toString(fallback));
        try {
            return Double.parseDouble(value);
        } catch (NumberFormatException error) {
            throw new IllegalStateException("Invalid performance setting " + moduleId + "." + settingId, error);
        }
    }

    private static <T> boolean set(net.minecraft.client.OptionInstance<T> option, T value) {
        if (!Objects.equals(option.get(), value)) {
            option.set(value);
            return true;
        }
        return false;
    }

    private record OptionSnapshot(
            int renderDistance,
            int mipmapLevels,
            int biomeBlendRadius,
            double entityDistanceScaling,
            CloudStatus cloudStatus,
            boolean entityShadows,
            boolean bobView,
            double screenEffectScale,
            ParticleStatus particles
    ) {
        static OptionSnapshot capture(Options options) {
            return new OptionSnapshot(
                    options.renderDistance().get(),
                    options.mipmapLevels().get(),
                    options.biomeBlendRadius().get(),
                    options.entityDistanceScaling().get(),
                    options.cloudStatus().get(),
                    options.entityShadows().get(),
                    options.bobView().get(),
                    options.screenEffectScale().get(),
                    options.particles().get()
            );
        }

        boolean restore(Options options) {
            boolean changed = set(options.renderDistance(), renderDistance);
            changed |= set(options.mipmapLevels(), mipmapLevels);
            changed |= set(options.biomeBlendRadius(), biomeBlendRadius);
            changed |= set(options.entityDistanceScaling(), entityDistanceScaling);
            changed |= set(options.cloudStatus(), cloudStatus);
            changed |= set(options.entityShadows(), entityShadows);
            changed |= set(options.bobView(), bobView);
            changed |= set(options.screenEffectScale(), screenEffectScale);
            changed |= set(options.particles(), particles);
            return changed;
        }
    }
}
