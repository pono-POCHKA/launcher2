package dev.redlauncher.fabric;

import net.minecraft.client.Minecraft;
import net.minecraft.client.multiplayer.PlayerInfo;
import net.minecraft.world.scores.DisplaySlot;
import net.minecraft.world.scores.Objective;
import net.minecraft.world.scores.PlayerScoreEntry;
import net.minecraft.world.scores.Scoreboard;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

record SkyBlockSnapshot(String title, List<String> scoreboardLines, List<String> tabList,
                        boolean skyBlockDetected, String teamName, List<String> teamMembers) {
    SkyBlockSnapshot {
        scoreboardLines = List.copyOf(scoreboardLines);
        tabList = List.copyOf(tabList);
        teamMembers = List.copyOf(teamMembers);
    }

    static SkyBlockSnapshot empty() {
        return new SkyBlockSnapshot("", List.of(), List.of(), false, "", List.of());
    }

    static SkyBlockSnapshot read(Minecraft client) {
        if (client.level == null || client.player == null) {
            return empty();
        }
        Scoreboard scoreboard = client.level.getScoreboard();
        Objective objective = scoreboard.getDisplayObjective(DisplaySlot.SIDEBAR);
        String title = objective == null ? "" : objective.getDisplayName().getString();
        List<String> lines = new ArrayList<>();
        if (objective != null) {
            for (PlayerScoreEntry entry : scoreboard.listPlayerScores(objective)) {
                if (!entry.isHidden() && lines.size() < 15) {
                    String name = entry.display().getString();
                    lines.add(name + " " + entry.value());
                }
            }
        }
        List<String> tabList = new ArrayList<>();
        if (client.getConnection() != null) {
            for (PlayerInfo info : client.getConnection().getOnlinePlayers()) {
                String name = info.getTabListDisplayName() == null
                        ? info.getProfile().name()
                        : info.getTabListDisplayName().getString();
                if (!name.isBlank()) {
                    tabList.add(name);
                }
            }
        }
        String haystack = (title + " " + String.join(" ", lines) + " "
                + String.join(" ", tabList)).toLowerCase(Locale.ROOT);
        boolean detected = haystack.contains("skyblock") || haystack.contains("sky block");

        var team = scoreboard.getPlayersTeam(client.player.getScoreboardName());
        String teamName = team == null ? "" : team.getDisplayName().getString();
        List<String> teamMembers = team == null
                ? List.of()
                : team.getPlayers().stream().sorted(String.CASE_INSENSITIVE_ORDER).toList();
        return new SkyBlockSnapshot(title, lines, tabList, detected, teamName, teamMembers);
    }
}
