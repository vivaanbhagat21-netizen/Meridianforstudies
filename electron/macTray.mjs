export function formatMacTrayTimer(remainingMs) {
  const totalSeconds = Math.floor(Math.max(0, Number(remainingMs) || 0) / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const ss = String(seconds).padStart(2, "0");
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}:${ss}`;
  }
  return `${String(minutes).padStart(2, "0")}:${ss}`;
}

export function getMacTrayModeLabel(mode) {
  if (mode === "timer") return "Deep Block";
  if (mode === "stopwatch") return "Stopwatch";
  return "Pomodoro";
}

export function getMacTrayTitle(focusState, hasActiveSession = false) {
  if (!focusState || !focusState.active) return "";
  if (focusState.running) return formatMacTrayTimer(focusState.remainingMs);
  if (hasActiveSession && Number(focusState.remainingMs) > 0) {
    return formatMacTrayTimer(focusState.remainingMs);
  }
  return "";
}

export function getMacTrayTooltip(focusState, hasActiveSession = false) {
  const title = getMacTrayTitle(focusState, hasActiveSession);
  if (!title) return "Meredian · Cmd+Option+M";
  const status = focusState?.running ? "Running" : "Paused";
  return `Meredian · ${getMacTrayModeLabel(focusState?.mode)} ${title} (${status}) · Cmd+Option+M`;
}

export function getMacTrayMenuKey(focusState, hasActiveSession = false) {
  const mode = focusState?.mode || "pomodoro";
  if (focusState?.active && focusState?.running) return `running:${mode}`;
  if (focusState?.active && hasActiveSession && Number(focusState?.remainingMs) > 0) return `paused:${mode}`;
  return "idle";
}
