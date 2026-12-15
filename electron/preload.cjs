const { contextBridge, ipcRenderer } = require('electron')
const call = (ch, ...a) => ipcRenderer.invoke(ch, ...a)
const listen = (ch, cb) => {
  const listener = (_e, p) => cb(p)
  ipcRenderer.on(ch, listener)
  return () => ipcRenderer.removeListener(ch, listener)
}
contextBridge.exposeInMainWorld('launcher', {
  minimize: () => ipcRenderer.send('win:minimize'),
  close: () => ipcRenderer.send('win:close'),
  totalRam: () => call('sys:ram'),
  hardwareInfo: () => call('sys:hardware'),
  versions: () => call('mc:versions'),
  jvmArgs: (ram, version) => call('mc:jvm', ram, version),
  content: (kind, op, inst, ...a) => call('content', kind, op, inst, ...a),
  importLocalMod: (inst) => call('content:import-local', inst),
  search: (q) => call('modrinth:search', q),
  preset: (inst, id) => call('content:preset', inst, id),
  openFolder: (inst, kind) => call('content:open', inst, kind),
  importModpack: () => call('modpack:import'),
  getLauncherConfig: () => call('launcher:config:get'),
  saveLauncherConfig: (config) => call('launcher:config:save', config),
  importLauncherConfig: () => call('launcher:config:import'),
  exportLauncherConfig: () => call('launcher:config:export'),
  chooseGameDirectory: () => call('launcher:choose-directory'),
  chooseJavaPath: () => call('launcher:choose-java'),
  importExistingInstallation: () => call('launcher:import-existing'),
  openDiagnostics: (inst, kind) => call('launcher:open-diagnostics', inst, kind),
  verifyMinecraftFiles: (inst) => call('mc:verify', inst),
  microsoftLogin: (clientId) => call('auth:microsoft:start', clientId),
  cancelMicrosoftLogin: () => call('auth:microsoft:cancel'),
  microsoftAccounts: () => call('auth:microsoft:accounts'),
  removeMicrosoftAccount: (accountId) => call('auth:microsoft:remove', accountId),
  openMicrosoftLogin: () => call('auth:microsoft:open-login'),
  launchMinecraft: (options) => call('mc:launch', options),
  stopMinecraft: () => call('mc:stop'),
  onLaunchProgress: (cb) => listen('mc:progress', cb),
  onGameState: (cb) => listen('mc:game-state', cb),
  onMicrosoftAuth: (cb) => listen('auth:state', cb),
  onProgress: (cb) => listen('content:progress', cb),
  onModpackProgress: (cb) => listen('modpack:progress', cb),
  updateInfo: () => call('update:info'),
  checkUpdate: () => call('update:check'),
  installUpdate: () => call('update:install'),
  onUpdate: (cb) => listen('update:state', cb)
})
