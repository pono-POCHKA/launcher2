package dev.redlauncher.fabric;

import dev.redlauncher.core.EventBus;
import dev.redlauncher.core.ModuleSetting;
import net.minecraft.client.Minecraft;
import net.minecraft.client.multiplayer.ClientLevel;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.entity.LivingEntity;
import net.minecraft.world.entity.player.Player;
import net.minecraft.world.phys.Vec3;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.Set;
import java.util.UUID;

final class ClientFeatureRuntime {
    private final EventBus eventBus;
    private final ArrayDeque<Long> mousePresses = new ArrayDeque<>();
    private final Set<UUID> seenPlayers = new HashSet<>();

    private Entity lastAttackedEntity;
    private long lastAttackAt;
    private long lastConfirmedHitAt;
    private long hitIndicatorUntil;
    private int observedHurtTime;
    private int combo;
    private int localDeaths;
    private boolean wasAlive;
    private UUID localPlayerId;
    private String lastDeathPosition = "";
    private String playerNotification = "";
    private long playerNotificationUntil;
    private ClientLevel observedLevel;
    private Vec3 previousVelocity;
    private Vec3 recentVelocityDelta = Vec3.ZERO;
    private long velocityDeltaUntil;
    private Integer originalFov;
    private Double originalGamma;

    ClientFeatureRuntime(EventBus eventBus) {
        this.eventBus = eventBus;
        eventBus.subscribe(MousePressed.class, event -> {
            if (event.button() == 0 || event.button() == 1) {
                Minecraft client = Minecraft.getInstance();
                if (client.screen == null && client.player != null) {
                    mousePresses.addLast(event.timestampMillis());
                }
            }
        });
        eventBus.subscribe(AttackStarted.class, event -> {
            Minecraft client = Minecraft.getInstance();
            if (event.attacker() == client.player
                    && (RedLauncherClient.MODULES.isEnabled("pvp.combo")
                    || RedLauncherClient.MODULES.isEnabled("pvp.hit-indicator"))) {
                if (lastAttackedEntity != event.target()) {
                    combo = 0;
                }
                lastAttackedEntity = event.target();
                lastAttackAt = event.timestampMillis();
                observedHurtTime = hurtTime(event.target());
            }
        });
    }

    static void captureMousePress(int button) {
        if (RedLauncherClient.FEATURES != null) {
            RedLauncherClient.FEATURES.eventBus.publish(new MousePressed(button, System.currentTimeMillis()));
        }
    }

    static void captureAttack(Player attacker, Entity target) {
        if (RedLauncherClient.FEATURES != null) {
            RedLauncherClient.FEATURES.eventBus.publish(
                    new AttackStarted(attacker, target, System.currentTimeMillis()));
        }
    }

    void tick(Minecraft client) {
        long now = System.currentTimeMillis();
        while (!mousePresses.isEmpty() && now - mousePresses.peekFirst() >= 1_000) {
            mousePresses.removeFirst();
        }
        updateWorldTracking(client, now);
        updateConfirmedHits(now);
        updateVelocity(client, now);
        updateLocalOptions(client);
    }

    int cps() {
        return mousePresses.size();
    }

    int combo() {
        return combo;
    }

    boolean hitIndicatorVisible() {
        return System.currentTimeMillis() < hitIndicatorUntil;
    }

    String lastDeathPosition() {
        return lastDeathPosition;
    }

    int localDeaths() {
        return localDeaths;
    }

    String playerNotification() {
        return System.currentTimeMillis() < playerNotificationUntil ? playerNotification : "";
    }

    Vec3 recentVelocityDelta() {
        return System.currentTimeMillis() < velocityDeltaUntil ? recentVelocityDelta : Vec3.ZERO;
    }

    void restoreClientOptions() {
        Minecraft client = Minecraft.getInstance();
        if (originalFov != null) {
            client.options.fov().set(originalFov);
            originalFov = null;
        }
        if (originalGamma != null) {
            client.options.gamma().set(originalGamma);
            originalGamma = null;
        }
    }

    private void updateWorldTracking(Minecraft client, long now) {
        if (client.level != observedLevel) {
            observedLevel = client.level;
            seenPlayers.clear();
            lastAttackedEntity = null;
            combo = 0;
            previousVelocity = null;
            wasAlive = false;
        }
        if (client.level == null || client.player == null) {
            return;
        }

        Player player = client.player;
        UUID currentId = player.getUUID();
        if (!currentId.equals(localPlayerId)) {
            localPlayerId = currentId;
            wasAlive = false;
        }
        if (player.isAlive()) {
            wasAlive = true;
        } else if (wasAlive) {
            wasAlive = false;
            localDeaths++;
            lastDeathPosition = player.blockPosition().getX() + ", "
                    + player.blockPosition().getY() + ", " + player.blockPosition().getZ();
        }

        for (Player remotePlayer : client.level.players()) {
            UUID id = remotePlayer.getUUID();
            if (remotePlayer != player && player.distanceTo(remotePlayer) <= 48
                    && player.hasLineOfSight(remotePlayer) && seenPlayers.add(id)) {
                playerNotification = remotePlayer.getName().getString() + " appeared nearby";
                playerNotificationUntil = now + 5_000;
            }
        }
    }

    private void updateConfirmedHits(long now) {
        if (!(lastAttackedEntity instanceof LivingEntity living)) {
            if (now - lastConfirmedHitAt > comboWindowMillis()) {
                combo = 0;
            }
            return;
        }

        int currentHurtTime = living.hurtTime;
        if (now - lastAttackAt <= 2_000 && currentHurtTime > observedHurtTime) {
            combo++;
            lastConfirmedHitAt = now;
            hitIndicatorUntil = now + 450;
        } else if (now - lastConfirmedHitAt > comboWindowMillis()) {
            combo = 0;
        }
        observedHurtTime = currentHurtTime;
    }

    private void updateVelocity(Minecraft client, long now) {
        if (client.player == null) {
            previousVelocity = null;
            return;
        }
        Vec3 velocity = client.player.getDeltaMovement();
        if (previousVelocity != null) {
            Vec3 change = velocity.subtract(previousVelocity);
            if (change.lengthSqr() >= 0.01) {
                recentVelocityDelta = change;
                velocityDeltaUntil = now + 1_000;
            }
        }
        previousVelocity = velocity;
    }

    private void updateLocalOptions(Minecraft client) {
        boolean fovEnabled = RedLauncherClient.MODULES.isEnabled("pvp.fov-changer");
        boolean zoomEnabled = RedLauncherClient.MODULES.isEnabled("pvp.zoom");
        if (fovEnabled || zoomEnabled) {
            if (originalFov == null) {
                originalFov = client.options.fov().get();
            }
            int baseFov = fovEnabled
                    ? (int) Math.round(setting("pvp.fov-changer", "fov", 90))
                    : originalFov;
            boolean zoomPressed = zoomEnabled
                    && client.screen == null
                    && org.lwjgl.glfw.GLFW.glfwGetKey(client.getWindow().handle(),
                    org.lwjgl.glfw.GLFW.GLFW_KEY_C) == org.lwjgl.glfw.GLFW.GLFW_PRESS;
            if (zoomPressed) {
                double factor = setting("pvp.zoom", "factor", 0.35);
                baseFov = (int) Math.round(baseFov * factor);
            }
            int targetFov = Math.max(30, Math.min(110, baseFov));
            if (!client.options.fov().get().equals(targetFov)) {
                client.options.fov().set(targetFov);
            }
        } else if (originalFov != null) {
            if (!client.options.fov().get().equals(originalFov)) {
                client.options.fov().set(originalFov);
            }
            originalFov = null;
        }

        boolean fullbright = RedLauncherClient.MODULES.isEnabled("visuals.fullbright");
        if (fullbright) {
            if (originalGamma == null) {
                originalGamma = client.options.gamma().get();
            }
            double targetGamma = setting("visuals.fullbright", "gamma", 1);
            if (!client.options.gamma().get().equals(targetGamma)) {
                client.options.gamma().set(targetGamma);
            }
        } else if (originalGamma != null) {
            if (!client.options.gamma().get().equals(originalGamma)) {
                client.options.gamma().set(originalGamma);
            }
            originalGamma = null;
        }
    }

    private static int hurtTime(Entity entity) {
        return entity instanceof LivingEntity living ? living.hurtTime : 0;
    }

    private static long comboWindowMillis() {
        return Math.round(setting("pvp.combo", "window", 2) * 1_000);
    }

    private static double setting(String moduleId, String settingId, double fallback) {
        String value = RedLauncherClient.CONFIG.get(
                "module." + moduleId + ".setting." + settingId, Double.toString(fallback));
        try {
            return Double.parseDouble(value);
        } catch (NumberFormatException error) {
            throw new IllegalStateException("Invalid numeric module setting " + moduleId + "." + settingId, error);
        }
    }

    record MousePressed(int button, long timestampMillis) {
    }

    record AttackStarted(Player attacker, Entity target, long timestampMillis) {
    }
}
