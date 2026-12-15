package dev.redlauncher.fabric.mixin;

import dev.redlauncher.fabric.RedLauncherClient;
import net.minecraft.client.player.AbstractClientPlayer;
import net.minecraft.world.entity.player.PlayerSkin;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

@Mixin(AbstractClientPlayer.class)
abstract class CosmeticsSkinMixin {
    @Inject(method = "getSkin", at = @At("RETURN"), cancellable = true)
    private void redlauncher$overrideLocalSkin(CallbackInfoReturnable<PlayerSkin> callback) {
        AbstractClientPlayer player = (AbstractClientPlayer) (Object) this;
        callback.setReturnValue(RedLauncherClient.applyLocalCosmetics(player, callback.getReturnValue()));
    }
}
