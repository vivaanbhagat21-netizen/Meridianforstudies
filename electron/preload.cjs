const { contextBridge, ipcRenderer } = require("electron");

const ALLOWED_INVOKE_CHANNELS = new Set([
  "auth:session",
  "auth:signup",
  "auth:login",
  "auth:update-profile",
  "auth:change-password",
  "auth:logout",
  "settings:get",
  "settings:set",
  "workspace:get",
  "workspace:set",
  "workspace:reset",
  "workspace:import",
  "vault:list",
  "vault:save",
  "files:pick-downloads",
  "focus:get",
  "focus:set",
  "focus:popout",
  "focus:close-popout",
  "notify:show",
  "shell:open",
  "crawl:background",
  "app:check-updates",
  "app:restart",
  "app:quit"
]);

const ALLOWED_ON_CHANNELS = new Set([
  "notice",
  "focus:tick",
  "focus:blocked",
  "auto-crawl:trigger",
  "update:status"
]);

contextBridge.exposeInMainWorld("meredian", {
  platform: process.platform,
  invoke: (channel, payload) => {
    if (!ALLOWED_INVOKE_CHANNELS.has(channel)) {
      return Promise.reject(new Error(`Blocked IPC invoke channel: ${String(channel)}`));
    }
    return ipcRenderer.invoke(channel, payload);
  },
  on: (channel, callback) => {
    if (!ALLOWED_ON_CHANNELS.has(channel)) {
      throw new Error(`Blocked IPC listener channel: ${String(channel)}`);
    }
    const listener = (_event, data) => callback(data);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  }
});
