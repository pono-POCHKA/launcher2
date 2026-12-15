const { app, BrowserWindow, ipcMain, shell } = require('electron')
const path = require('node:path')
const os = require('node:os')
const fsp = require('node:fs/promises')
const { jvmArgs } = require('./jvm.cjs')
const { ModrinthClient } = require('./modrinth.cjs')
const { Content } = require('./content.cjs')
const { Updater } = require('./updater.cjs')
const { MinecraftLauncher } = require('./minecraft.cjs')

const FALLBACK = ['26.4', '26.3', '1.21.1', '1.20.1']
const LOADERS = ['vanilla', 'fabric', 'quilt', 'neoforge', 'forge']
const PRESETS = { // slug'и проектов на Modrinth
  performance: ['sodium', 'lithium', 'ferrite-core'],
  shaders: ['sodium', 'lithium', 'ferrite-core', 'iris']
}
const splashHtml = `<body style="margin:0;height:100vh;display:grid;place-items:center;background:#0A0A0C;color:#FF1E27;font:700 28px Bahnschrift,sans-serif">RED LAUNCHER</body>`

// Каждая связка «версия + загрузчик» получает свою папку игры
const paths = {
  instances: path.join(app.getPath('userData'), 'instances'),
  instanceDir({ version, loader }) {
    if (!/^[\w.+-]{1,64}$/.test(String(version)) || !LOADERS.includes(loader)) throw new Error('Некорректная версия или загрузчик')
    return path.join(this.instances, `${version}-${loader}`)
  }
}
const modrinth = new ModrinthClient()
const content = {
  mods: new Content({ paths, modrinth, kind: 'mods' }),
  resourcepacks: new Content({ paths, modrinth, kind: 'resourcepacks' })
}
const minecraft = new MinecraftLauncher({
  userDataPath: app.getPath('userData'),
  getGameDirectory: (version, loader) => paths.instanceDir({ version, loader })
})
let win, updater
const send = (ch, p) => { if (win && !win.isDestroyed()) win.webContents.send(ch, p) }
minecraft.on('progress', (p) => send('mc:progress', p))
minecraft.on('state', (s) => send('mc:game-state', s))

function createWindow() {
  const splash = new BrowserWindow({ width: 360, height: 220, frame: false, resizable: false })
  splash.loadURL('data:text/html,' + encodeURIComponent(splashHtml))
  win = new BrowserWindow({
    width: 1100, height: 680, minWidth: 940, minHeight: 600,
    frame: false, show: false, backgroundColor: '#0A0A0C',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true }
  })
  win.once('ready-to-show', () => { splash.destroy(); win.show(); updater.start() })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  if (app.isPackaged) win.loadFile(path.join(__dirname, '../dist/index.html'))
  else win.loadURL('http://127.0.0.1:5173')
}

// Принимаем запросы только от нашего окна
const handle = (ch, fn) => ipcMain.handle(ch, (e, ...a) => {
  if (e.sender !== win?.webContents) throw new Error('Запрос из недоверенного источника')
  return fn(...a)
})
ipcMain.on('win:minimize', (e) => BrowserWindow.fromWebContents(e.sender).minimize())
ipcMain.on('win:close', (e) => BrowserWindow.fromWebContents(e.sender).close())
handle('sys:ram', () => Math.floor(os.totalmem() / 1024 ** 3 + 0.5))
handle('mc:jvm', (ram, version) => jvmArgs(Number(ram), String(version)))
handle('mc:versions', async () => {
  try {
    const res = await fetch('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json', { signal: AbortSignal.timeout(6000) })
    if (!res.ok) throw new Error(res.status)
    const { versions } = await res.json()
    return { list: versions.filter((v) => v.type === 'release').map((v) => v.id), offline: false }
  } catch {
    return { list: FALLBACK, offline: true }
  }
})

handle('mc:launch', (options = {}) => minecraft.launch({
  version: String(options.version || ''),
  nick: String(options.nick || ''),
  ram: Number(options.ram),
  loader: String(options.loader || 'fabric')
}))

handle('mc:stop', () => {
  minecraft.stop()
  return { stopped: true }
})

// Моды и ресурспаки
const OPS = ['list', 'install', 'toggle', 'remove', 'checkUpdates', 'update']
handle('content', (kind, op, inst, ...args) => {
  if (!content[kind] || !OPS.includes(op)) throw new Error('Неизвестная операция')
  return content[kind][op](inst, ...args)
})
handle('modrinth:search', (q = {}) => modrinth.search({
  query: String(q.query || ''), gameVersion: q.gameVersion, loader: q.loader,
  projectType: q.projectType === 'resourcepack' ? 'resourcepack' : 'mod', offset: Number(q.offset) || 0
}))
handle('content:preset', async (inst, id) => {
  if (!PRESETS[id]) throw new Error('Неизвестная сборка')
  if (inst.loader !== 'fabric') throw new Error('Готовые сборки рассчитаны на Fabric')
  const out = []
  for (const slug of PRESETS[id]) { // зависимости (Fabric API и др.) подтянутся сами
    try { await content.mods.install(inst, slug); out.push({ slug }) } catch (e) { out.push({ slug, error: e.message }) }
  }
  return out
})
handle('content:open', async (inst, kind) => {
  if (!content[kind]) throw new Error('Неизвестный раздел')
  const dir = content[kind]._dir(inst)
  await fsp.mkdir(dir, { recursive: true })
  const err = await shell.openPath(dir)
  if (err) throw new Error(err)
  return dir
})

// Автообновление
handle('update:info', () => updater.info())
handle('update:check', () => updater.check())
handle('update:install', () => updater.install())

app.whenReady().then(() => {
  updater = new Updater()
  updater.on('state', (s) => send('update:state', s))
  for (const c of Object.values(content)) c.on('progress', (p) => send('content:progress', p))
  createWindow()
})
app.on('window-all-closed', () => app.quit())
