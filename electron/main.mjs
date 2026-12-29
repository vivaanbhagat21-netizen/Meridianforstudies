import {
  app,
  BrowserWindow,
  ipcMain,
  Notification,
  dialog,
  shell,
  Tray,
  Menu,
  nativeImage,
  globalShortcut,
  session as electronSession
} from "electron";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { exec, execFile, spawn } from "node:child_process";
import { macProcessMatches } from "./macProcesses.mjs";
import {
  getMacTrayMenuKey,
  getMacTrayModeLabel,
  getMacTrayTitle,
  getMacTrayTooltip
} from "./macTray.mjs";
import { decryptJson, encryptJson, hashPassword, verifyPassword } from "./crypto.mjs";
import { crawlAcademicPage } from "./crawlPage.mjs";
import {
  UNIVERSAL_CRAWLER_SCRIPT,
  PREPARE_PAGE_FOR_CRAWL_SCRIPT,
  extractTasksFromJson
} from "./crawlerScript.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const isDev = !app.isPackaged;

function logEvent(level, message, extra) {
  try {
    const logsDir = path.join(app.getPath("userData"), "logs");
    fs.mkdirSync(logsDir, { recursive: true });
    const logFile = path.join(logsDir, "meredian.log");
    if (fs.existsSync(logFile) && fs.statSync(logFile).size > 2 * 1024 * 1024) {
      const rotated = path.join(logsDir, "meredian.1.log");
      if (fs.existsSync(rotated)) fs.unlinkSync(rotated);
      fs.renameSync(logFile, rotated);
    }
    const line = `[${new Date().toISOString()}] [${level}] ${message}${extra ? ` ${String(extra)}` : ""}\n`;
    fs.appendFileSync(logFile, line, "utf8");
  } catch {
    /* ignore logging errors */
  }
}

process.on("uncaughtException", (err) => {
  logEvent("ERROR", "Uncaught exception", err?.stack || err?.message || err);
});

process.on("unhandledRejection", (reason) => {
  logEvent("ERROR", "Unhandled rejection", reason?.stack || reason);
});

const CHROME_USER_AGENT =
  `Mozilla/5.0 (${process.platform === "darwin" ? "Macintosh; Intel Mac OS X 10_15_7" : "Windows NT 10.0; Win64; x64"}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36`;

app.userAgentFallback = CHROME_USER_AGENT;
if (process.platform === "win32") {
  app.setAppUserModelId("com.meredian.desktop");
}

app.on("web-contents-created", (_event, contents) => {
  contents.setUserAgent(CHROME_USER_AGENT);

  contents.setWindowOpenHandler(({ url }) => {
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      return { action: "deny" };
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return { action: "deny" };
    }
    return {
      action: "allow",
      overrideBrowserWindowOptions: {
        width: 580,
        height: 720,
        autoHideMenuBar: true,
        backgroundColor: "#ffffff",
        webPreferences: {
          partition: "persist:meredian-school-google",
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
          userAgent: CHROME_USER_AGENT
        }
      }
    };
  });
});

app.on("browser-window-created", (_event, win) => {
  if (process.platform === "darwin") return;
  try {
    win.removeMenu();
  } catch {}
});

let mainWindow;
let focusWidgetWindow = null;
let tray;
let isQuitting = false;
let hotkeyProcess = null;
let session = null;
let reminderTimer;
let focusTimer;
let autoCrawlTimer;
let autoCrawlInFlight = false;
const lastBlockedNotifyAt = new Map();
const DEFAULT_CRAWL_PERMISSIONS = [
  "classroom.google.com",
  "web.toddleapp.com",
  "canvas.instructure.com",
  "managebac.com",
  "mail.google.com",
  "google.com"
];
let focusState = {
  active: false,
  mode: "pomodoro",
  remainingMs: 0,
  running: false,
  blockedApps: [],
  blockedSites: []
};
let macFocusSessionActive = false;
let lastMacTrayMenuKey = null;

function dataDir() {
  return app.getPath("userData");
}

function readJson(file, fallback) {
  const target = path.join(dataDir(), file);
  if (!fs.existsSync(target)) return fallback;
  try {
    return JSON.parse(fs.readFileSync(target, "utf8"));
  } catch {
    return fallback;
  }
}

function writeJson(file, value) {
  fs.mkdirSync(dataDir(), { recursive: true });
  fs.writeFileSync(path.join(dataDir(), file), JSON.stringify(value, null, 2), "utf8");
}

function uiIndex() {
  return path.join(__dirname, "..", "dist", "index.html");
}

function loadInterface() {
  const dist = uiIndex();
  const useVite = process.env.MEREDIAN_DEV === "1" || process.argv.includes("--dev");
  if (useVite) {
    mainWindow.loadURL("http://127.0.0.1:5173");
    return;
  }
  if (fs.existsSync(dist)) {
    mainWindow.loadFile(dist);
    return;
  }
  mainWindow.loadURL("http://127.0.0.1:5173");
}

function createWindow() {
  if (mainWindow) {
    showHelm();
    return;
  }
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1100,
    minHeight: 740,
    backgroundColor: "#041525",
    title: "Meredian",
    icon: path.join(__dirname, process.platform === "win32" ? "icon.ico" : "icon.png"),
    autoHideMenuBar: process.platform !== "darwin",
    show: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true,
      sandbox: false
    }
  });

  loadInterface();
  mainWindow.webContents.on("did-fail-load", () => {
    const dist = uiIndex();
    if (fs.existsSync(dist) && !mainWindow.webContents.getURL().startsWith("file:")) {
      mainWindow.loadFile(dist);
    }
  });
  mainWindow.on("close", (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow.hide();
    }
  });
  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

function showHelm() {
  if (!mainWindow) {
    createWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.moveTop();
  mainWindow.setAlwaysOnTop(true);
  app.focus({ steal: true });
  mainWindow.focus();
  setTimeout(() => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.setAlwaysOnTop(false);
  }, 400);
}

function registerHelmHotkey() {
  if (process.platform === "darwin") {
    if (!globalShortcut.register("Command+Option+M", showHelm)) logEvent("WARN", "Could not register Command+Option+M");
    return;
  }
  const okCtrlAlt = globalShortcut.register("Control+Alt+M", showHelm);
  const okAltShift = globalShortcut.register("Alt+Shift+M", showHelm);
  if (!okCtrlAlt) logEvent("WARN", "Could not register Control+Alt+M");
  if (!okAltShift) logEvent("WARN", "Could not register Alt+Shift+M");
}

const activeToasts = new Set();

function resolveExternalIconPath(fileName = "icon.png") {
  const candidates = [
    path.join(process.resourcesPath || "", "app.asar.unpacked", "electron", fileName),
    path.join(process.resourcesPath || "", fileName),
    path.join(__dirname, fileName)
  ];
  // Windows native Toast & Shortcut APIs cannot read files inside app.asar
  for (const p of candidates) {
    if (p && !p.includes("app.asar" + path.sep) && fs.existsSync(p)) {
      return p;
    }
  }
  return null;
}

function ensureWindowsLaunchHotkey() {
  if (process.platform !== "win32") return;
  try {
    const startMenuDir = path.join(
      app.getPath("appData"),
      "Microsoft",
      "Windows",
      "Start Menu",
      "Programs"
    );
    const startMenuLink = path.join(startMenuDir, "Meredian.lnk");
    const desktopLink = path.join(app.getPath("desktop"), "Meredian.lnk");
    const portableExe = process.env.PORTABLE_EXECUTABLE_FILE;
    const targetPath = app.isPackaged && portableExe ? portableExe : process.execPath;
    const args = app.isPackaged ? "" : `"${path.join(__dirname, "..")}"`;
    const workDir = app.isPackaged ? path.dirname(targetPath) : path.join(__dirname, "..");
    const iconPath = resolveExternalIconPath("icon.ico");

    fs.mkdirSync(startMenuDir, { recursive: true });

    // Stamp System.AppUserModel.ID onto Start Menu (and Desktop if present) shortcuts
    // so Windows 10/11 Action Center accepts native toast notifications.
    const shortcutOpts = {
      target: targetPath,
      args,
      cwd: workDir,
      description: "Meredian",
      appUserModelId: "com.meredian.desktop",
      ...(iconPath ? { icon: iconPath, iconIndex: 0 } : {})
    };

    const okStart = shell.writeShortcutLink(startMenuLink, "replace", shortcutOpts);
    if (!okStart) {
      logEvent("WARN", "Failed to write Start Menu shortcut with AppUserModelId", startMenuLink);
    }
    if (fs.existsSync(desktopLink)) {
      shell.writeShortcutLink(desktopLink, "replace", shortcutOpts);
    }

    const esc = (v) => String(v).replace(/'/g, "''");
    const psLines = [
      "New-Item -Path 'HKCU:\\Software\\Classes\\AppUserModelId\\com.meredian.desktop' -Force | Out-Null;",
      "Set-ItemProperty -Path 'HKCU:\\Software\\Classes\\AppUserModelId\\com.meredian.desktop' -Name 'DisplayName' -Value 'Meredian';",
      iconPath
        ? `Set-ItemProperty -Path 'HKCU:\\Software\\Classes\\AppUserModelId\\com.meredian.desktop' -Name 'IconUri' -Value '${esc(iconPath)}';`
        : ""
    ].filter(Boolean);

    spawn("powershell.exe", ["-NoProfile", "-Command", psLines.join(" ")], {
      windowsHide: true,
      stdio: "ignore"
    });
  } catch (err) {
    logEvent("WARN", "Failed to register Windows launch shortcut / AppUserModelId", err?.message || err);
  }
}

function applyAutoLaunch(enabled) {
  const isEnabled = Boolean(enabled);
  const portableExe = process.env.PORTABLE_EXECUTABLE_FILE;
  const targetPath = app.isPackaged && portableExe ? portableExe : process.execPath;
  const launchArgs = app.isPackaged ? "" : `"${path.join(__dirname, "..")}"`;
  const workDir = app.isPackaged ? path.dirname(targetPath) : path.join(__dirname, "..");

  if (process.platform !== "win32") {
    app.setLoginItemSettings({
      openAtLogin: isEnabled,
      openAsHidden: false
    });
    return;
  }

  // Clear any legacy/unquoted HKCU Run entry from Electron's setLoginItemSettings
  try {
    app.setLoginItemSettings({ openAtLogin: false });
  } catch {
    /* ignore */
  }

  try {
    const startupDir = path.join(
      app.getPath("appData"),
      "Microsoft",
      "Windows",
      "Start Menu",
      "Programs",
      "Startup"
    );
    const startupLink = path.join(startupDir, "Meredian.lnk");

    if (!isEnabled) {
      if (fs.existsSync(startupLink)) {
        fs.unlinkSync(startupLink);
        logEvent("INFO", "Removed Windows Startup shortcut", startupLink);
      }
      return;
    }

    fs.mkdirSync(startupDir, { recursive: true });

    const iconCandidates = [
      path.join(process.resourcesPath || "", "icon.ico"),
      path.join(path.dirname(targetPath), "icon.ico"),
      path.join(__dirname, "icon.ico")
    ];
    const resolvedIcon = iconCandidates.find((p) => p && fs.existsSync(p));

    const ok = shell.writeShortcutLink(startupLink, "replace", {
      target: targetPath,
      args: launchArgs,
      cwd: workDir,
      description: "Launch Meredian at Windows sign-in",
      appUserModelId: "com.meredian.desktop",
      ...(resolvedIcon ? { icon: resolvedIcon, iconIndex: 0 } : {})
    });

    if (ok) {
      logEvent("INFO", "Windows Startup shortcut updated", `${startupLink} -> ${targetPath}`);
    } else {
      logEvent("WARN", "shell.writeShortcutLink returned false for Windows Startup shortcut", startupLink);
    }
  } catch (err) {
    logEvent("WARN", "Failed to configure Windows Startup shortcut", err?.message || err);
  }
}

function sendToWindow(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function broadcastFocus(channel, payload) {
  sendToWindow(channel, payload);
  if (focusWidgetWindow && !focusWidgetWindow.isDestroyed()) {
    focusWidgetWindow.webContents.send(channel, payload);
  }
}

function createFocusWidgetWindow() {
  if (focusWidgetWindow && !focusWidgetWindow.isDestroyed()) {
    focusWidgetWindow.show();
    focusWidgetWindow.focus();
    return;
  }
  focusWidgetWindow = new BrowserWindow({
    width: 280,
    height: 126,
    alwaysOnTop: true,
    frame: false,
    transparent: true,
    resizable: false,
    maximizable: false,
    minimizable: false,
    skipTaskbar: false,
    backgroundColor: "#00000000",
    title: "Meredian Focus",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });
  focusWidgetWindow.setAlwaysOnTop(true, "floating");

  const dist = uiIndex();
  const useVite = process.env.MEREDIAN_DEV === "1" || process.argv.includes("--dev");
  if (useVite || !fs.existsSync(dist)) {
    focusWidgetWindow.loadURL("http://127.0.0.1:5173/?focusWidget=1");
  } else {
    focusWidgetWindow.loadFile(dist, { query: { focusWidget: "1" } });
  }

  focusWidgetWindow.on("closed", () => {
    focusWidgetWindow = null;
  });
}

function notify(title, body) {
  const settings = readJson("settings.json", { reminderSound: true });
  const silent = settings.reminderSound === false;
  const fallbackBalloon = () => {
    if (process.platform === "win32" && tray) {
      try {
        tray.displayBalloon({ iconType: "info", title, content: body });
      } catch (err) {
        logEvent("WARN", "Tray balloon fallback failed", err?.message || err);
      }
    }
  };

  if (Notification.isSupported()) {
    try {
      const iconPath = resolveExternalIconPath("icon.png");
      const toast = new Notification({
        title: String(title || "Meredian"),
        body: String(body || ""),
        silent,
        ...(iconPath ? { icon: iconPath } : {})
      });
      // Keep the notification alive until it closes.
      activeToasts.add(toast);
      const cleanup = () => activeToasts.delete(toast);
      toast.on("click", () => {
        cleanup();
        showHelm();
      });
      toast.on("close", cleanup);
      toast.on("show", () => {
        logEvent("INFO", "Native notification displayed", title);
      });
      toast.on("failed", (_ev, err) => {
        cleanup();
        logEvent("WARN", "Native notification failed", err);
        fallbackBalloon();
      });
      toast.show();
    } catch (err) {
      logEvent("WARN", "Failed to create native notification", err?.message || err);
      fallbackBalloon();
    }
  } else {
    fallbackBalloon();
  }
  sendToWindow("notice", { title, body, at: Date.now() });
}

function reminderLeadMs(task) {
  const difficulty = Number(task.difficulty || 3);
  const lengthMin = Number(task.lengthMinutes || 45);
  const base = 3 * 24 * 60 * 60 * 1000;
  const difficultyBoost = ((difficulty - 1) / 4) * 2 * 24 * 60 * 60 * 1000;
  const lengthBoost = Math.min(lengthMin / 180, 1) * 24 * 60 * 60 * 1000;
  return Math.round(base + difficultyBoost + lengthBoost);
}

function tickReminders() {
  if (!session) return;
  const store = readJson("workspace.json", { tasks: [], notices: [] });
  const now = Date.now();
  let changed = false;
  for (const task of store.tasks || []) {
    if (task.done || !task.due) continue;
    const due = new Date(task.due).getTime();
    if (Number.isNaN(due)) continue;
    const lead = reminderLeadMs(task);
    const first = due - lead;
    const dayOf = due - 2 * 60 * 60 * 1000;
    const marks = task.remindersSent || [];
    const fire = (key, title, body) => {
      if (marks.includes(key)) return;
      notify(title, body);
      marks.push(key);
      task.remindersSent = marks;
      changed = true;
    };
    if (now >= first && now < due) {
      fire(
        "lead",
        "Meredian · Due Soon",
        `${task.title} is due soon. Difficulty ${task.difficulty}/5 · ${task.lengthMinutes || 45} min. Plan it now.`
      );
    }
    if (now >= dayOf && now < due) {
      fire(
        "day-of",
        "Meredian · Due in 2 Hours",
        `${task.title} is due in about two hours.`
      );
    }
    if (now >= due && !task.done) {
      fire("overdue", "Meredian overdue", `${task.title} has passed its due time.`);
    }
  }
  if (changed) writeJson("workspace.json", store);
}

function tickFocus() {
  if (!focusState.active || !focusState.running) return;
  if (focusState.mode === "stopwatch") {
    focusState.remainingMs += 1000;
  } else {
    focusState.remainingMs = Math.max(0, focusState.remainingMs - 1000);
  }
  broadcastFocus("focus:tick", { ...focusState });
  if (focusState.mode !== "stopwatch" && focusState.remainingMs <= 0) {
    focusState.running = false;
    macFocusSessionActive = false;
    notify("Focus Timer complete", "Your focus session is complete. Take a short break.");
    broadcastFocus("focus:tick", { ...focusState });
  }
  syncMacTray();
  if (focusState.blockedApps?.length && process.platform === "darwin") {
    execFile("/bin/ps", ["-axo", "pid=,comm="], (error, stdout) => {
      if (error || !focusState.running) return;
      const hits = macProcessMatches(stdout, focusState.blockedApps, process.pid);
      if (!hits.length) return;
      sendToWindow("focus:blocked", { apps: [...new Set(hits.map(hit => hit.name))] });
      const now = Date.now();
      for (const hit of hits) {
        if (now - (lastBlockedNotifyAt.get(hit.name) || 0) > 15_000) {
          lastBlockedNotifyAt.set(hit.name, now);
          notify("Meredian Deep Focus", hit.name + (focusState.enforce ? " was closed during focus." : " is running during focus."));
        }
        if (focusState.enforce) {
          try { process.kill(hit.pid, "SIGTERM"); } catch { /* Process already exited or is protected. */ }
        }
      }
    });
  }
  if (focusState.blockedApps?.length && process.platform === "win32") {
    const list = focusState.blockedApps
      .map((n) => String(n || "").trim().toLowerCase())
      .filter(Boolean)
      .map((n) => (n.endsWith(".exe") ? n : `${n}.exe`));
    exec("tasklist /fo csv /nh", { windowsHide: true }, (error, stdout) => {
      if (error || !stdout) return;
      const running = stdout
        .split(/\r?\n/)
        .map((line) => line.replace(/^"|"$/g, "").split('","')[0]?.replaceAll('"', "").toLowerCase())
        .filter(Boolean);
      const hits = [...new Set(running.filter((name) => list.includes(name)))];
      if (!hits.length) return;
      sendToWindow("focus:blocked", { apps: hits });
      const nowMs = Date.now();
      const unthrottled = hits.filter((appName) => nowMs - (lastBlockedNotifyAt.get(appName) || 0) > 15_000);
      if (unthrottled.length) {
        for (const appName of unthrottled) lastBlockedNotifyAt.set(appName, nowMs);
        notify(
          focusState.enforce ? "Meredian Deep Focus · App Closed" : "Meredian Deep Focus · Distraction Detected",
          `${unthrottled.join(", ")} ${focusState.enforce ? "was closed during your focus session." : "is running during your focus session."}`
        );
      }
      if (focusState.enforce) {
        for (const appName of hits) {
          spawn("taskkill", ["/IM", appName, "/F"], { windowsHide: true });
        }
      }
    });
  }
}

function createMacTrayImage() {
  const oneXPath = resolveExternalIconPath("trayTemplate.png") || path.join(__dirname, "trayTemplate.png");
  const twoXPath = resolveExternalIconPath("trayTemplate@2x.png") || path.join(__dirname, "trayTemplate@2x.png");
  const image = nativeImage.createEmpty();
  if (fs.existsSync(oneXPath)) {
    image.addRepresentation({ scaleFactor: 1.0, buffer: fs.readFileSync(oneXPath) });
  }
  if (fs.existsSync(twoXPath)) {
    image.addRepresentation({ scaleFactor: 2.0, buffer: fs.readFileSync(twoXPath) });
  }
  if (image.isEmpty()) {
    const fallbackPath = path.join(__dirname, "icon.png");
    const fallback = nativeImage.createFromPath(fallbackPath);
    fallback.setTemplateImage(true);
    return fallback;
  }
  image.setTemplateImage(true);
  return image;
}

function setMacDockIcon() {
  if (process.platform !== "darwin" || app.isPackaged || !app.dock) return;
  const dockPath = resolveExternalIconPath("icon-mac.png") || path.join(__dirname, "icon-mac.png");
  if (fs.existsSync(dockPath)) {
    try {
      const dockImage = nativeImage.createFromPath(dockPath);
      if (!dockImage.isEmpty()) app.dock.setIcon(dockImage);
    } catch (err) {
      logEvent("WARN", "Failed to set macOS dock icon", err?.message || err);
    }
  }
}

function startMacFocusPreset(mode, remainingMs) {
  focusState = {
    ...focusState,
    active: true,
    mode,
    remainingMs,
    running: true
  };
  macFocusSessionActive = true;
  broadcastFocus("focus:tick", { ...focusState });
  syncMacTray();
}

function buildMacTrayMenu() {
  const modeLabel = getMacTrayModeLabel(focusState.mode);
  const hasVisibleSession = focusState.active && (focusState.running || (macFocusSessionActive && focusState.remainingMs > 0));
  const items = [{ label: "Open Meredian", click: showHelm }, { type: "separator" }];

  if (hasVisibleSession) {
    items.push({
      label: focusState.running ? `Pause ${modeLabel}` : `Resume ${modeLabel}`,
      click: () => {
        focusState = { ...focusState, active: true, running: !focusState.running };
        macFocusSessionActive = true;
        broadcastFocus("focus:tick", { ...focusState });
        syncMacTray();
      }
    });
    items.push({
      label: "Reset Focus Timer",
      click: () => {
        const defaultMs = focusState.mode === "pomodoro" ? 25 * 60 * 1000 : focusState.mode === "timer" ? 50 * 60 * 1000 : 0;
        focusState = { ...focusState, active: true, remainingMs: defaultMs, running: false };
        macFocusSessionActive = false;
        broadcastFocus("focus:tick", { ...focusState });
        syncMacTray();
      }
    });
    items.push({
      label: "Pop Out Floating Timer",
      click: () => {
        createFocusWidgetWindow();
      }
    });
  } else {
    items.push(
      { label: "Start Pomodoro (25 min)", click: () => startMacFocusPreset("pomodoro", 25 * 60 * 1000) },
      { label: "Start Deep Block (50 min)", click: () => startMacFocusPreset("timer", 50 * 60 * 1000) },
      { label: "Start Stopwatch", click: () => startMacFocusPreset("stopwatch", 0) }
    );
  }

  items.push(
    { type: "separator" },
    {
      label: "Restart Meredian",
      click: () => {
        isQuitting = true;
        app.relaunch();
        app.exit(0);
      }
    },
    {
      label: "Quit",
      click: () => {
        isQuitting = true;
        app.quit();
      }
    }
  );

  return Menu.buildFromTemplate(items);
}

function syncMacTray() {
  if (process.platform !== "darwin" || !tray) return;
  try {
    const title = getMacTrayTitle(focusState, macFocusSessionActive);
    tray.setTitle(title, { fontType: "monospacedDigit" });
    tray.setToolTip(getMacTrayTooltip(focusState, macFocusSessionActive));
    const menuKey = getMacTrayMenuKey(focusState, macFocusSessionActive);
    if (menuKey !== lastMacTrayMenuKey) {
      lastMacTrayMenuKey = menuKey;
      tray.setContextMenu(buildMacTrayMenu());
    }
  } catch (err) {
    logEvent("WARN", "Failed to update macOS menu bar tray", err?.message || err);
  }
}

function createTray() {
  if (process.platform === "darwin") {
    tray = new Tray(createMacTrayImage());
    lastMacTrayMenuKey = null;
    syncMacTray();
    return;
  }
  const trayPath = path.join(__dirname, "tray.png");
  const image = fs.existsSync(trayPath)
    ? nativeImage.createFromPath(trayPath)
    : nativeImage.createFromPath(path.join(__dirname, "icon.png"));
  tray = new Tray(image);
  tray.setToolTip("Meredian · Ctrl+Alt+M");
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "Open Meredian", click: showHelm },
      {
        label: "Restart Meredian",
        click: () => {
          isQuitting = true;
          app.relaunch();
          app.exit(0);
        }
      },
      { type: "separator" },
      {
        label: "Quit",
        click: () => {
          isQuitting = true;
          app.quit();
        }
      }
    ])
  );
  tray.on("click", showHelm);
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    showHelm();
  });

  app.whenReady().then(() => {
    if (process.platform === "darwin") {
      setMacDockIcon();
      Menu.setApplicationMenu(Menu.buildFromTemplate([
        { role: "appMenu" },
        { role: "editMenu" },
        { role: "viewMenu" },
        { role: "windowMenu" }
      ]));
    }
    const googleSession = electronSession.fromPartition("persist:meredian-school-google");
    googleSession.setUserAgent(CHROME_USER_AGENT);
    googleSession.webRequest.onBeforeSendHeaders((details, callback) => {
      details.requestHeaders["User-Agent"] = CHROME_USER_AGENT;
      delete details.requestHeaders["sec-ch-ua"];
      delete details.requestHeaders["sec-ch-ua-mobile"];
      delete details.requestHeaders["sec-ch-ua-platform"];
      callback({ cancel: false, requestHeaders: details.requestHeaders });
    });

    const settings = readJson("settings.json", { theme: "abyss-current", openAtLogin: true });
    applyAutoLaunch(settings.openAtLogin !== false);
    createWindow();
    createTray();
    registerHelmHotkey();
    ensureWindowsLaunchHotkey();
    reminderTimer = setInterval(tickReminders, 30_000);
    setTimeout(tickReminders, 4000);
    focusTimer = setInterval(tickFocus, 1000);
    autoCrawlTimer = setInterval(tickAutoCrawl, 60_000);
    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
      else showHelm();
    });
  });
}

app.on("window-all-closed", () => {
  /* stay in the tray so Win+Alt+M still opens the helm */
});

app.on("before-quit", () => {
  isQuitting = true;
  globalShortcut.unregisterAll();
  if (hotkeyProcess) {
    try {
      hotkeyProcess.kill();
    } catch {
      /* already gone */
    }
    hotkeyProcess = null;
  }
  clearInterval(reminderTimer);
  clearInterval(focusTimer);
  clearInterval(autoCrawlTimer);
  if (focusWidgetWindow && !focusWidgetWindow.isDestroyed()) {
    focusWidgetWindow.destroy();
    focusWidgetWindow = null;
  }
});

function requireSession() {
  if (!session) throw new Error("Sign in first.");
  return session;
}

ipcMain.handle("auth:session", () => {
  if (!session) return null;
  return {
    id: session.id,
    name: session.name,
    email: session.email,
    schoolGmail: session.schoolGmail || session.email,
    school: session.school
  };
});

ipcMain.handle("auth:signup", (_e, payload) => {
  const users = readJson("users.json", []);
  const schoolGmail = String(payload.schoolGmail || payload.email || "").trim().toLowerCase();
  if (!schoolGmail || !payload.password || !payload.name) {
    throw new Error("Name, School Gmail and password are required.");
  }
  if (users.some((u) => u.email === schoolGmail || u.schoolGmail === schoolGmail)) {
    throw new Error("An account with that School Gmail already exists.");
  }
  const { salt, hash } = hashPassword(payload.password);
  const user = {
    id: `u_${Date.now()}`,
    name: payload.name.trim(),
    email: schoolGmail,
    schoolGmail,
    school: payload.school?.trim() || "",
    salt,
    hash,
    createdAt: new Date().toISOString()
  };
  users.push(user);
  writeJson("users.json", users);
  session = { ...user, secret: payload.password };
  const workspace = {
    tasks: [],
    curriculum: { subjects: [], exams: [], notes: "" },
    lms: { provider: "school-gmail", portalUrl: "https://mail.google.com" },
    files: [],
    papers: []
  };
  writeJson("workspace.json", workspace);
  writeJson("vault.enc.json", { blob: encryptJson({ credentials: [] }, payload.password) });
  return { id: user.id, name: user.name, email: user.email, schoolGmail: user.schoolGmail, school: user.school };
});

ipcMain.handle("auth:login", (_e, payload) => {
  const users = readJson("users.json", []);
  const key = String(payload.schoolGmail || payload.email || "").trim().toLowerCase();
  const matches = users.filter(
    (u) =>
      String(u.email || "").trim().toLowerCase() === key ||
      String(u.schoolGmail || "").trim().toLowerCase() === key
  );
  if (matches.length === 0) {
    throw new Error(`No Meredian account found for ${key}. Try signing up or check your School Gmail.`);
  }
  const user = matches.find((u) => verifyPassword(String(payload.password || ""), u.salt, u.hash));
  if (!user) {
    throw new Error("Incorrect Meredian master password. (Note: this is the password you created for Meredian, not your Google/Toddle password.)");
  }
  session = { ...user, secret: payload.password };
  return { id: user.id, name: user.name, email: user.email, schoolGmail: user.schoolGmail || user.email, school: user.school };
});

ipcMain.handle("auth:update-profile", (_e, payload) => {
  requireSession();
  const users = readJson("users.json", []);
  const idx = users.findIndex((u) => u.id === session.id);
  if (idx !== -1) {
    if (payload.name) users[idx].name = payload.name.trim();
    if (payload.school) users[idx].school = payload.school.trim();
    if (payload.schoolGmail) {
      users[idx].schoolGmail = payload.schoolGmail.trim().toLowerCase();
      users[idx].email = payload.schoolGmail.trim().toLowerCase();
    }
    writeJson("users.json", users);
    session = { ...session, ...users[idx] };
  }
  return {
    id: session.id,
    name: session.name,
    email: session.email,
    schoolGmail: session.schoolGmail || session.email,
    school: session.school
  };
});

ipcMain.handle("auth:change-password", (_e, payload) => {
  requireSession();
  const currentPassword = String(payload?.currentPassword || "");
  const newPassword = String(payload?.newPassword || "");
  if (!currentPassword || newPassword.length < 6) {
    throw new Error("Current password and a new password (at least 6 characters) are required.");
  }
  const users = readJson("users.json", []);
  const idx = users.findIndex((u) => u.id === session.id);
  if (idx === -1) throw new Error("Account not found.");
  if (!verifyPassword(currentPassword, users[idx].salt, users[idx].hash)) {
    throw new Error("Current password is incorrect.");
  }
  const packed = readJson("vault.enc.json", null);
  let credentials = [];
  if (packed?.blob) {
    credentials = decryptJson(packed.blob, currentPassword).credentials || [];
  }
  const { salt, hash } = hashPassword(newPassword);
  users[idx].salt = salt;
  users[idx].hash = hash;
  writeJson("users.json", users);
  writeJson("vault.enc.json", { blob: encryptJson({ credentials }, newPassword) });
  session = { ...session, ...users[idx], secret: newPassword };
  return true;
});

ipcMain.handle("auth:logout", () => {
  session = null;
  focusState.active = false;
  focusState.running = false;
  macFocusSessionActive = false;
  syncMacTray();
  return true;
});

ipcMain.handle("settings:get", () => {
  const settings = readJson("settings.json", {
    theme: "abyss-current",
    openAtLogin: true,
    reminderSound: true
  });
  return settings;
});

ipcMain.handle("settings:set", (_e, patch) => {
  const settings = {
    ...readJson("settings.json", { theme: "abyss-current", openAtLogin: true }),
    ...patch
  };
  writeJson("settings.json", settings);
  if (Object.prototype.hasOwnProperty.call(patch, "openAtLogin")) {
    applyAutoLaunch(settings.openAtLogin);
  }
  return settings;
});

ipcMain.handle("workspace:get", () => {
  requireSession();
  return readJson("workspace.json", { tasks: [], curriculum: {}, lms: {}, files: [], papers: [] });
});

ipcMain.handle("workspace:set", (_e, workspace) => {
  requireSession();
  writeJson("workspace.json", workspace);
  return workspace;
});

ipcMain.handle("workspace:reset", () => {
  requireSession();
  const fresh = {
    tasks: [],
    curriculum: { subjects: [], exams: [], notes: "" },
    lms: { provider: "school-gmail", portalUrl: "https://mail.google.com" },
    files: [],
    papers: []
  };
  writeJson("workspace.json", fresh);
  return fresh;
});

ipcMain.handle("workspace:import", (_e, incoming) => {
  requireSession();
  if (!incoming || typeof incoming !== "object" || !Array.isArray(incoming.tasks)) {
    throw new Error("Invalid backup file: expected a workspace JSON object with a tasks array.");
  }
  const current = readJson("workspace.json", {});
  const merged = {
    ...current,
    ...incoming,
    tasks: incoming.tasks,
    curriculum: incoming.curriculum || current.curriculum || { subjects: [], exams: [], notes: "" },
    lms: incoming.lms || current.lms || { provider: "school-gmail", portalUrl: "https://mail.google.com" }
  };
  writeJson("workspace.json", merged);
  return merged;
});

ipcMain.handle("vault:list", () => {
  requireSession();
  const packed = readJson("vault.enc.json", null);
  if (!packed?.blob) return [];
  try {
    return decryptJson(packed.blob, session.secret).credentials || [];
  } catch {
    throw new Error("Vault could not be unlocked.");
  }
});

ipcMain.handle("vault:save", (_e, credentials) => {
  requireSession();
  writeJson("vault.enc.json", { blob: encryptJson({ credentials }, session.secret) });
  return true;
});

ipcMain.handle("files:pick-downloads", async () => {
  requireSession();
  const result = await dialog.showOpenDialog(mainWindow, {
    title: "Analyze personal downloads",
    properties: ["openFile", "multiSelections"],
    filters: [
      { name: "Academic files", extensions: ["pdf", "docx", "txt", "csv", "ics", "json", "md"] }
    ]
  });
  if (result.canceled) return [];
  return result.filePaths.map((filePath) => {
    const name = path.basename(filePath);
    const dueMatch = name.match(/(20\d{2}[-_.]?\d{2}[-_.]?\d{2})/);
    const due = dueMatch
      ? dueMatch[1].replace(/[_.]/g, "-").replace(/(\d{4})(\d{2})(\d{2})/, "$1-$2-$3")
      : null;
    return {
      title: name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " "),
      source: "download",
      filePath,
      due: due ? `${due}T16:00:00` : null
    };
  });
});

ipcMain.handle("focus:get", () => {
  return { ...focusState };
});

ipcMain.handle("focus:set", (_e, next) => {
  focusState = { ...focusState, ...next };
  if (focusState.running) {
    macFocusSessionActive = true;
  } else if (!focusState.active || (focusState.mode !== "stopwatch" && focusState.remainingMs <= 0)) {
    macFocusSessionActive = false;
  }
  broadcastFocus("focus:tick", { ...focusState });
  syncMacTray();
  return focusState;
});

ipcMain.handle("focus:popout", () => {
  createFocusWidgetWindow();
  return true;
});

ipcMain.handle("focus:close-popout", () => {
  if (focusWidgetWindow && !focusWidgetWindow.isDestroyed()) {
    focusWidgetWindow.close();
  }
  return true;
});

ipcMain.handle("notify:show", (_e, payload) => {
  notify(payload.title || "Meredian", payload.body || "");
  return true;
});

ipcMain.handle("shell:open", (_e, url) => {
  if (typeof url === "string" && /^https?:\/\//i.test(url)) {
    shell.openExternal(url);
  }
  return true;
});

function isDomainPermitted(targetUrl) {
  let parsed;
  try {
    parsed = new URL(targetUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
  const host = parsed.hostname.toLowerCase();
  const ws = readJson("workspace.json", {});
  const allowed = Array.isArray(ws.crawlPermissions) && ws.crawlPermissions.length
    ? ws.crawlPermissions
    : DEFAULT_CRAWL_PERMISSIONS;
  return allowed.some((d) => {
    const clean = String(d || "").toLowerCase().trim();
    return Boolean(clean) && (host === clean || host.endsWith(`.${clean}`));
  });
}

function getConfiguredCrawlUrls(settings) {
  const list = Array.isArray(settings?.autoCrawlUrls)
    ? settings.autoCrawlUrls
    : settings?.autoCrawlUrl
    ? [settings.autoCrawlUrl]
    : [];
  const seen = new Set();
  const out = [];
  for (const raw of list) {
    const clean = String(raw || "").trim();
    if (!clean) continue;
    const normalized = clean.startsWith("http") ? clean : `https://${clean}`;
    if (!seen.has(normalized)) {
      seen.add(normalized);
      out.push(normalized);
    }
  }
  return out;
}

function tickAutoCrawl() {
  if (!session || autoCrawlInFlight) return;
  const settings = readJson("settings.json", {});
  const urls = getConfiguredCrawlUrls(settings);
  if (!settings.autoCrawlEnabled || urls.length === 0) return;
  const intervalMs = Math.max(5, Number(settings.autoCrawlIntervalMinutes || 30)) * 60 * 1000;
  const lastRun = Number(settings.autoCrawlLastRun || 0);
  if (Date.now() - lastRun < intervalMs) return;
  sendToWindow("auto-crawl:trigger", { url: urls[0], urls });
}

ipcMain.handle("crawl:background", async (_e, payload) => {
  requireSession();
  const targetUrl = String(payload?.url || "").trim();
  if (!targetUrl) {
    throw new Error("Target URL is required.");
  }
  let parsed;
  try {
    parsed = new URL(targetUrl);
  } catch {
    throw new Error("Invalid crawl URL.");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Only HTTP and HTTPS URLs can be crawled.");
  }
  if (!isDomainPermitted(targetUrl)) {
    throw new Error(`Domain "${parsed.hostname}" is not in Permitted Web Crawler Domains.`);
  }
  if (autoCrawlInFlight) {
    return { skipped: true, reason: "A background crawl is already in progress." };
  }

  autoCrawlInFlight = true;
  let crawlWin = null;
  let timeoutId = null;
  let debuggerAttached = false;
  const capturedRequests = [];
  const API_URL_HINT_RE = /graphql|\/api\/|assignment|task|submission|coursework|assessment|planner|todo|deadline|homework/i;

  try {
    logEvent("INFO", "Background crawl started", targetUrl);
    crawlWin = new BrowserWindow({
      show: false,
      width: 1280,
      height: 800,
      webPreferences: {
        partition: "persist:meredian-school-google",
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        userAgent: CHROME_USER_AGENT
      }
    });

    // Attach CDP Network listener to capture structured JSON/GraphQL API payloads
    try {
      crawlWin.webContents.debugger.attach("1.3");
      debuggerAttached = true;
      await crawlWin.webContents.debugger.sendCommand("Network.enable");
      crawlWin.webContents.debugger.on("message", (_ev, method, params) => {
        if (method !== "Network.responseReceived") return;
        const mime = String(params?.response?.mimeType || "").toLowerCase();
        const reqUrl = String(params?.response?.url || "");
        const status = Number(params?.response?.status || 0);
        if (
          status >= 200 &&
          status < 300 &&
          mime.includes("json") &&
          API_URL_HINT_RE.test(reqUrl) &&
          capturedRequests.length < 25
        ) {
          capturedRequests.push({ requestId: params.requestId, url: reqUrl });
        }
      });
    } catch (dbgErr) {
      logEvent("WARN", "CDP Network listener unavailable; using DOM crawl only", dbgErr?.message || dbgErr);
    }

    let timedOut = false;
    await new Promise((resolve, reject) => {
      timeoutId = setTimeout(() => {
        timedOut = true;
        reject(new Error("Background crawl timed out after 30 seconds."));
      }, 30_000);

      crawlWin.webContents.once("did-finish-load", () => {
        setTimeout(resolve, 2500);
      });
      crawlWin.webContents.once("did-fail-load", (_ev, errorCode, errorDesc) => {
        if (errorCode !== -3) {
          reject(new Error(`Failed to load page (${errorDesc || errorCode}).`));
        }
      });
      crawlWin.loadURL(targetUrl).catch(reject);
    });

    const isAuthRedirect = (u, t) => {
      const lu = String(u || "").toLowerCase();
      return (
        lu.includes("accounts.google") ||
        lu.includes("/login") ||
        lu.includes("/signin") ||
        /sign in|log in/i.test(String(t || ""))
      );
    };

    const mergeTaskLists = (apiTasks, domTasks) => {
      const merged = [];
      const seen = new Set();
      for (const t of [...apiTasks, ...domTasks]) {
        if (!t || !t.title) continue;
        const dayKey = t.due ? String(t.due).slice(0, 10) : "nodue";
        const key = t.id
          ? `id:${String(t.id)}`
          : `${String(t.title).toLowerCase().trim()}|${String(t.subject || "").toLowerCase().trim()}|${dayKey}`;
        if (seen.has(key)) continue;
        seen.add(key);
        merged.push(t);
      }
      return merged;
    };

    let finalUrl = crawlWin.webContents.getURL();
    let pageTitle = crawlWin.webContents.getTitle();
    let domResult = null;
    let apiTasks = [];

    // Retry briefly for slow-hydrating SPAs (Toddle, Google Classroom, Canvas, ManageBac)
    const maxAttempts = 3;
    for (let attempt = 1; attempt <= maxAttempts && !timedOut; attempt++) {
      if (crawlWin.isDestroyed()) break;
      if (crawlWin.webContents.isLoading()) {
        await new Promise((r) => setTimeout(r, 1500));
      }
      finalUrl = crawlWin.webContents.getURL();
      pageTitle = crawlWin.webContents.getTitle();
      if (isAuthRedirect(finalUrl, pageTitle)) {
        break;
      }

      domResult = await crawlAcademicPage(
        script => crawlWin.webContents.executeJavaScript(script, true),
        new URL(finalUrl).hostname
      );
      const domCount = Array.isArray(domResult?.tasks) ? domResult.tasks.length : 0;
      if (domCount > 0 || capturedRequests.length > 0) {
        break;
      }
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 3000));
      }
    }

    // Parse captured JSON API payloads (structured data immune to obfuscated DOM)
    if (debuggerAttached && capturedRequests.length > 0 && !crawlWin.isDestroyed()) {
      const hostLabel = (() => {
        try {
          const h = new URL(finalUrl).hostname.toLowerCase();
          if (h.includes("classroom")) return "Google Classroom";
          if (h.includes("toddle")) return "Toddle LMS";
          if (h.includes("canvas")) return "Canvas LMS";
          if (h.includes("managebac")) return "ManageBac";
          return h;
        } catch {
          return "Academic API";
        }
      })();
      for (const req of capturedRequests) {
        try {
          const bodyRes = await crawlWin.webContents.debugger.sendCommand("Network.getResponseBody", {
            requestId: req.requestId
          });
          const rawBody = bodyRes?.base64Encoded
            ? Buffer.from(bodyRes.body, "base64").toString("utf8")
            : bodyRes?.body;
          if (!rawBody || rawBody.length > 2 * 1024 * 1024) continue;
          const json = JSON.parse(rawBody);
          const extracted = extractTasksFromJson(json, hostLabel);
          if (extracted.length > 0) {
            apiTasks.push(...extracted);
          }
        } catch {
          /* ignore evicted or non-JSON response bodies */
        }
      }
    }

    const domTasks = Array.isArray(domResult?.tasks) ? domResult.tasks : [];
    const tasks = mergeTaskLists(apiTasks, domTasks);
    logEvent(
      "INFO",
      "Background crawl finished",
      `${finalUrl} -> ${tasks.length} tasks (api=${apiTasks.length}, dom=${domTasks.length}, payloads=${capturedRequests.length})`
    );
    return {
      skipped: false,
      tasks,
      title: domResult?.title || pageTitle || "",
      finalUrl
    };
  } catch (err) {
    logEvent("WARN", "Background crawl failed", `${targetUrl}: ${err?.message || err}`);
    throw err;
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
    if (debuggerAttached && crawlWin && !crawlWin.isDestroyed()) {
      try {
        crawlWin.webContents.debugger.detach();
      } catch {
        /* already detached */
      }
    }
    if (crawlWin && !crawlWin.isDestroyed()) {
      crawlWin.destroy();
    }
    autoCrawlInFlight = false;
  }
});

ipcMain.handle("app:check-updates", async () => {
  if (!app.isPackaged) {
    return { status: "dev", message: "Update checks are only active in packaged builds." };
  }
  try {
    const updaterMod = await import("electron-updater");
    const autoUpdater = updaterMod.autoUpdater || updaterMod.default?.autoUpdater;
    if (!autoUpdater) {
      throw new Error("electron-updater autoUpdater export not found.");
    }
    const result = await autoUpdater.checkForUpdatesAndNotify();
    return {
      status: "checked",
      version: result?.updateInfo?.version || app.getVersion()
    };
  } catch (err) {
    logEvent("WARN", "Update check unavailable", err?.message || err);
    return { status: "unavailable", message: err?.message || "Auto-updater is not configured yet." };
  }
});

ipcMain.handle("app:restart", () => {
  isQuitting = true;
  app.relaunch();
  app.exit(0);
  return true;
});

ipcMain.handle("app:quit", () => {
  isQuitting = true;
  app.quit();
  return true;
});
