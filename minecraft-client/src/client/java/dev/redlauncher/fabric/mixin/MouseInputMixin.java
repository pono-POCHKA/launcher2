package dev.redlauncher.fabric.mixin;

import dev.redlauncher.fabric.RedLauncherClient;
import net.minecraft.client.MouseHandler;
import net.minecraft.client.input.MouseButtonInfo;
import org.lwjgl.glfw.GLFW;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

@Mixin(MouseHandler.class)
abstract class MouseInputMixin {
    @Inject(method = "onButton", at = @At("HEAD"))
    private void redlauncher$onButton(long window, MouseButtonInfo button, int action, CallbackInfo callback) {
        if (action == GLFW.GLFW_PRESS) {
            RedLauncherClient.captureMousePress(button.button());
        }
    }
}
