import test from "node:test";
import assert from "node:assert/strict";
import { macProcessMatches } from "../electron/macProcesses.mjs";

test("mac focus matching uses exact process names and excludes the app itself", () => {
  const output = "  1 /sbin/launchd\n  45 /Applications/Discord.app/Contents/MacOS/Discord\n  46 Discord Helper\n  47 /Applications/Spotify.app/Contents/MacOS/Spotify\n  48 Meredian\n";
  assert.deepEqual(macProcessMatches(output, ["discord.exe", "Spotify", "Meredian"], 48), [
    { pid: 45, name: "discord" }, { pid: 47, name: "spotify" }
  ]);
});
