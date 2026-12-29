import test from "node:test";
import assert from "node:assert/strict";
import {
  formatMacTrayTimer,
  getMacTrayMenuKey,
  getMacTrayModeLabel,
  getMacTrayTitle,
  getMacTrayTooltip
} from "../electron/macTray.mjs";

test("formatMacTrayTimer formats mm:ss and h:mm:ss cleanly", () => {
  assert.equal(formatMacTrayTimer(0), "00:00");
  assert.equal(formatMacTrayTimer(-5000), "00:00");
  assert.equal(formatMacTrayTimer(25 * 60 * 1000), "25:00");
  assert.equal(formatMacTrayTimer(24 * 60 * 1000 + 59 * 1000), "24:59");
  assert.equal(formatMacTrayTimer(59 * 1000), "00:59");
  assert.equal(formatMacTrayTimer(3600 * 1000 + 2 * 60 * 1000 + 5 * 1000), "1:02:05");
});

test("getMacTrayTitle shows countdown when running or paused mid-session", () => {
  assert.equal(getMacTrayTitle({ active: false, running: false, remainingMs: 1500000 }, false), "");
  assert.equal(getMacTrayTitle({ active: true, running: false, remainingMs: 1500000 }, false), "");
  assert.equal(getMacTrayTitle({ active: true, running: true, remainingMs: 1499000 }, true), "24:59");
  assert.equal(getMacTrayTitle({ active: true, running: false, remainingMs: 1450000 }, true), "24:10");
  assert.equal(getMacTrayTitle({ active: true, running: false, remainingMs: 0 }, true), "");
  assert.equal(getMacTrayTitle({ active: true, running: true, mode: "stopwatch", remainingMs: 0 }, true), "00:00");
});

test("getMacTrayTooltip and menu key reflect active focus state", () => {
  assert.equal(getMacTrayModeLabel("pomodoro"), "Pomodoro");
  assert.equal(getMacTrayModeLabel("timer"), "Deep Block");
  assert.equal(getMacTrayModeLabel("stopwatch"), "Stopwatch");

  assert.equal(getMacTrayMenuKey({ active: true, running: false, remainingMs: 1500000 }, false), "idle");
  assert.equal(getMacTrayMenuKey({ active: true, running: true, mode: "timer", remainingMs: 60000 }, true), "running:timer");
  assert.equal(getMacTrayMenuKey({ active: true, running: false, mode: "pomodoro", remainingMs: 60000 }, true), "paused:pomodoro");

  assert.equal(getMacTrayTooltip({ active: false, running: false, remainingMs: 0 }, false), "Meredian · Cmd+Option+M");
  assert.equal(
    getMacTrayTooltip({ active: true, running: true, mode: "pomodoro", remainingMs: 1499000 }, true),
    "Meredian · Pomodoro 24:59 (Running) · Cmd+Option+M"
  );
  assert.equal(
    getMacTrayTooltip({ active: true, running: false, mode: "timer", remainingMs: 60000 }, true),
    "Meredian · Deep Block 01:00 (Paused) · Cmd+Option+M"
  );
});
