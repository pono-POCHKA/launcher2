package dev.redlauncher.fabric;

import net.minecraft.client.Minecraft;

record ClientTickEvent(Minecraft client, long tick) {
}
