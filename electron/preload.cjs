const { contextBridge, ipcRenderer } = require('electron')
const call = (ch, ...a) => ipcRenderer.invoke(ch, ...a)
const listen = (ch, cb) => { ipcRenderer.on(ch, (_e, p) => cb(p)) }
contextBridge.exposeInMainWorld('launcher', {
  minimize: () => ipcRenderer.send('win:minimize'),
  close: () => ipcRenderer.send('win:close'),
  totalRam: () => call('sys:ram'),
  versions: () => call('mc:versions'),
  jvmArgs: (ram, version) => call('mc:jvm', ram, version),
  content: (kind, op, inst, ...a) => call('content', kind, op, inst, ...a),
  search: (q) => call('modrinth:search', q),
  preset: (inst, id) => call('content:preset', inst, id),
  openFolder: (inst, kind) => call('content:open', inst, kind),
  onProgress: (cb) => listen('content:progress', cb),
  updateInfo: () => call('update:info'),
  checkUpdate: () => call('update:check'),
  installUpdate: () => call('update:install'),
  onUpdate: (cb) => listen('update:state', cb)
})
