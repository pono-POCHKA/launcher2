const { app, BrowserWindow, ipcMain, shell, dialog, safeStorage } = require('electron')
const path = require('node:path')
const os = require('node:os')
const crypto = require('node:crypto')
const fsp = require('node:fs/promises')
const { jvmArgs } = require('./jvm.cjs')
const { ModrinthClient } = require('./modrinth.cjs')
const { Content } = require('./content.cjs')
const { Updater } = require('./updater.cjs')
const { MinecraftLauncher } = require('./minecraft.cjs')
const { LauncherConfigStore, normalizeConfig } = require('./launcher-config.cjs')
const { inspectPack, packLoader, installMrpack } = require('./mrpack.cjs')
const { MicrosoftAuth, LOGIN_URL } = require('./microsoft-auth.cjs')
const { isPathWithin, migrateGameData, migrateLegacyDefaultGameData, migrateLegacyUserData } = require('./persistence.cjs')
const { PresencePublisher } = require('./presence.cjs')
const { scanClient, importFromClient } = require('./import-client.cjs')

const legacyUserDataDirectory = app.getPath('userData')
const persistentUserDataDirectory = path.join(app.getPath('appData'), '.bibil_aClient')
app.setPath('userData', persistentUserDataDirectory)

const FALLBACK = ['26.4', '26.3', '1.21.1', '1.20.1']
const LOADERS = ['vanilla', 'fabric', 'quilt', 'neoforge', 'forge']
const PRESETS = { // slug'и проектов на Modrinth
  performance: [
    'sodium', 'sodium-extra', 'lithium', 'ferrite-core',
    'immediatelyfast', 'entityculling', 'iris', 'modernfix'
  ],
  shaders: ['sodium', 'lithium', 'ferrite-core', 'iris']
}
const splashHtml = `<body style="margin:0;height:100vh;display:grid;place-items:center;background:#0A0A0C;color:#FF1E27;font:700 28px Bahnschrift,sans-serif">RED LAUNCHER</body>`

// Игровые данные хранятся отдельно от версии и загрузчика.
const paths = {
  instances: path.join(app.getPath('userData'), 'instances'),
  instanceDir({ version, loader, profileId, gameDirectory }) {
    if (!/^[\w.+-]{1,64}$/.test(String(version)) || !LOADERS.includes(loader)) throw new Error('Некорректная версия или загрузчик')
    if (gameDirectory) {
      if (!path.isAbsolute(gameDirectory)) throw new Error('Папка игры должна быть абсолютным путём')
      return path.resolve(gameDirectory)
    }
    if (profileId) {
      if (!/^[a-z0-9-]{1,48}$/.test(profileId)) throw new Error('Некорректный ID профиля')
      return path.join(this.instances, 'profiles', profileId)
    }
    return path.join(this.instances, 'profiles', `unassigned-${version}-${loader}`)
  }
}
const configStore = new LauncherConfigStore(path.join(app.getPath('userData'), 'launcher-config.json'))
const microsoftAuth = new MicrosoftAuth({ userDataPath: app.getPath('userData'), safeStorage })
const presence = new PresencePublisher()
const modrinth = new ModrinthClient()
const content = {
  mods: new Content({ paths, modrinth, kind: 'mods' }),
  resourcepacks: new Content({ paths, modrinth, kind: 'resourcepacks' }),
  shaders: new Content({ paths, modrinth, kind: 'shaders' })
}
const minecraft = new MinecraftLauncher({
  userDataPath: app.getPath('userData'),
  getGameDirectory: (profile) => paths.instanceDir(profile)
})
let win, updater
const send = (ch, p) => { if (win && !win.isDestroyed()) win.webContents.send(ch, p) }
minecraft.on('progress', (p) => send('mc:progress', p))
minecraft.on('state', (s) => {
  void presence.setStatus(s.status === 'playing' ? 'playing' : 'online', s.status === 'playing' ? `Minecraft ${s.version}` : '')
  send('mc:game-state', s)
})
presence.on('connection', (connected) => send('presence:connection', connected))
microsoftAuth.on('state', (s) => send('auth:state', s))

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
async function resolveInstance(input = {}) {
  const version = String(input.version || '')
  const loader = String(input.loader || '')
  const profileId = input.profileId ? String(input.profileId) : ''
  if (!profileId) return { version, loader }
  const config = await readLauncherConfig()
  const profile = config.profiles.find((item) => item.id === profileId)
  if (!profile) throw new Error('Профиль не найден')
  if (version !== profile.version || loader !== profile.loader) throw new Error('Версия или загрузчик не совпадают с профилем')
  return { version, loader, profileId, gameDirectory: profile.gameDirectory }
}
function reportSkippedMigrationPath(source) {
  console.warn(`Пропускаю символическую ссылку при переносе пользовательских данных: ${source}`)
}

async function prepareProfilePaths(value) {
  const config = normalizeConfig(value)
  let changed = false
  const installDirectory = app.isPackaged ? path.dirname(app.getPath('exe')) : ''

  for (const profile of config.profiles) {
    if (profile.gameDirectory) {
      const currentDirectory = path.resolve(profile.gameDirectory)
      if (isPathWithin(legacyUserDataDirectory, currentDirectory)) {
        const relative = path.relative(legacyUserDataDirectory, currentDirectory)
        const destination = path.resolve(persistentUserDataDirectory, relative)
        await migrateGameData(currentDirectory, destination, reportSkippedMigrationPath)
        profile.gameDirectory = destination
        changed = true
      } else if (installDirectory && isPathWithin(installDirectory, currentDirectory)) {
        const destination = path.join(paths.instances, 'profiles', `preserved-${profile.id}`)
        await migrateGameData(currentDirectory, destination, reportSkippedMigrationPath)
        profile.gameDirectory = destination
        changed = true
      }
    } else if (profile.id === 'default') {
      await migrateLegacyDefaultGameData(
        paths.instances,
        paths.instanceDir(profile),
        path.join(persistentUserDataDirectory, '.migrations', 'default-game-data-v1'),
        profile,
        reportSkippedMigrationPath
      )
    }
  }
  return { config, changed }
}

async function readLauncherConfig() {
  const { config, changed } = await prepareProfilePaths(await configStore.read())
  return changed ? configStore.save(config) : config
}

async function syncProfileSettings(config, profileId = config.activeProfileId) {
  const profile = config.profiles.find((item) => item.id === profileId)
  if (!profile) throw new Error('Профиль для синхронизации настроек не найден')
  const directory = path.join(paths.instanceDir(profile), 'config', 'redlauncher')
  await fsp.mkdir(directory, { recursive: true })
  const destination = path.join(directory, 'launcher-profile.json')
  const temporary = `${destination}.${process.pid}.${crypto.randomBytes(5).toString('hex')}.tmp`
  let existing = {}
  try {
    const raw = await fsp.readFile(destination, 'utf8')
    if (Buffer.byteLength(raw, 'utf8') > 2 * 1024 * 1024) {
      throw new Error('Существующий launcher-profile.json превышает лимит 2 MiB')
    }
    try {
      const parsed = JSON.parse(raw.replace(/^\uFEFF/, '').replace(/^\0+/, '').trim())
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Неверный формат JSON')
      existing = parsed
    } catch {
      const backup = `${destination}.corrupt-${process.pid}.${crypto.randomBytes(4).toString('hex')}.bak`
      await fsp.copyFile(destination, backup).catch(() => {})
      existing = {}
    }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  const document = {
    ...existing,
    schemaVersion: 1,
    profileId: profile.id,
    version: profile.version,
    loader: profile.loader,
    preset: config.presets[profile.id] || 'Custom Preset',
    serverConfigs: {
      ...(existing.serverConfigs && typeof existing.serverConfigs === 'object' && !Array.isArray(existing.serverConfigs)
        ? existing.serverConfigs
        : {}),
      ...config.serverConfigs
    }
  }
  try {
    await fsp.writeFile(temporary, JSON.stringify(document, null, 2), { encoding: 'utf8', flag: 'wx' })
    await fsp.rename(temporary, destination)
  } catch (error) {
    await fsp.rm(temporary, { force: true }).catch(() => {})
    throw error
  }
}
async function saveLauncherConfig(config) {
  const prepared = await prepareProfilePaths(config)
  const saved = await configStore.save(prepared.config)
  await syncProfileSettings(saved)
  return saved
}
ipcMain.on('win:minimize', (e) => BrowserWindow.fromWebContents(e.sender).minimize())
ipcMain.on('win:close', (e) => BrowserWindow.fromWebContents(e.sender).close())
handle('sys:ram', () => Math.floor(os.totalmem() / 1024 ** 3 + 0.5))
handle('sys:hardware', async () => {
  const cpuList = os.cpus()
  const gpuInfo = await app.getGPUInfo('basic')
  const gpus = [...new Set((gpuInfo.gpuDevice || []).map((device) => {
    const name = [device.vendorString, device.deviceString].filter(Boolean).join(' ')
    return name || `${device.vendorId || 'GPU'}:${device.deviceId || 'unknown'}`
  }))]
  return {
    cpuModel: cpuList[0]?.model || 'Unavailable',
    logicalCores: os.availableParallelism ? os.availableParallelism() : cpuList.length,
    totalMemoryBytes: os.totalmem(),
    availableMemoryBytes: os.freemem(),
    gpus
  }
})
handle('mc:jvm', (ram, version) => jvmArgs(Number(ram), String(version)))
handle('presence:configure', (config = {}) => presence.configure({
  endpoint: config.endpoint,
  username: config.username
}))
handle('presence:sync', (friendNames) => presence.sync(friendNames))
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

handle('mc:launch', async (options = {}) => {
  const config = await readLauncherConfig()
  const requestedProfileId = String(options.profileId || config.activeProfileId)
  const profile = config.profiles.find((item) => item.id === requestedProfileId)
  if (!profile) throw new Error('Профиль запуска не найден')
  if (String(options.version || '') !== profile.version || String(options.loader || '') !== profile.loader) {
    throw new Error('Сначала сохраните выбранную версию и загрузчик в профиле')
  }
  const launchOptions = {
    version: profile.version,
    nick: String(options.nick || ''),
    ram: Number(options.ram || profile.ram),
    loader: profile.loader,
    profileId: profile.id,
    loaderVersion: profile.loaderVersion,
    javaPath: profile.javaPath,
    jvmArgs: profile.jvmArgs,
    gameDirectory: profile.gameDirectory
  }
  if (options.accountId) {
    const result = await microsoftAuth.launchAuthorization(String(options.accountId))
    launchOptions.nick = result.account.name
    launchOptions.authorization = result.authorization
    send('auth:state', { state: 'account-refreshed', account: result.account })
  }
  await syncProfileSettings(config, profile.id)
  const result = await minecraft.launch(launchOptions)
  if (!profile.loaderVersion && result.loaderVersion) {
    profile.loaderVersion = result.loaderVersion
    await saveLauncherConfig(config)
  }
  return result
})
handle('auth:microsoft:start', async (clientId) => {
  const device = await microsoftAuth.begin(clientId)
  void microsoftAuth.complete().catch((error) => send('auth:state', { state: 'error', message: error.message }))
  return device
})
handle('auth:microsoft:cancel', () => microsoftAuth.cancel())
handle('auth:microsoft:accounts', () => microsoftAuth.accounts())
handle('auth:microsoft:remove', (accountId) => microsoftAuth.removeAccount(accountId))
handle('auth:microsoft:open-login', () => shell.openExternal(LOGIN_URL))

handle('mc:stop', () => {
  minecraft.stop()
  return { stopped: true }
})

// Моды и ресурспаки
const OPS = ['list', 'install', 'toggle', 'remove', 'checkUpdates', 'update']
handle('content', async (kind, op, inst, ...args) => {
  if (!content[kind] || !OPS.includes(op)) throw new Error('Неизвестная операция')
  return content[kind][op](await resolveInstance(inst), ...args)
})
handle('modrinth:search', (q = {}) => modrinth.search({
  query: String(q.query || ''), gameVersion: q.gameVersion, loader: q.loader,
  projectType: ['resourcepack', 'shader'].includes(q.projectType) ? q.projectType : 'mod',
  offset: Number(q.offset) || 0
}))
handle('content:preset', async (inst, id) => {
  if (!PRESETS[id]) throw new Error('Неизвестная сборка')
  return content.mods.installPack(await resolveInstance(inst), PRESETS[id])
})
handle('content:open', async (inst, kind) => {
  if (!content[kind]) throw new Error('Неизвестный раздел')
  inst = await resolveInstance(inst)
  const dir = content[kind]._dir(inst)
  await fsp.mkdir(dir, { recursive: true })
  const err = await shell.openPath(dir)
  if (err) throw new Error(err)
  return dir
})

handle('content:import-local', async (inst) => {
  const selected = await dialog.showOpenDialog(win, {
    title: 'Импортировать локальный мод',
    properties: ['openFile'],
    filters: [{ name: 'Minecraft mod JAR', extensions: ['jar'] }]
  })
  if (selected.canceled || !selected.filePaths[0]) return { canceled: true }
  return content.mods.importLocal(await resolveInstance(inst), selected.filePaths[0])
})

handle('modpack:import', async () => {
  const selected = await dialog.showOpenDialog(win, {
    title: 'Импортировать Modrinth Modpack',
    properties: ['openFile'],
    filters: [{ name: 'Modrinth Modpack', extensions: ['mrpack'] }]
  })
  if (selected.canceled || !selected.filePaths[0]) return { canceled: true }
  const filePath = selected.filePaths[0]
  const manifest = await inspectPack(filePath)
  const loaderInfo = packLoader(manifest)
  const config = await readLauncherConfig()
  if (config.profiles.length >= 100) throw new Error('Достигнут лимит в 100 профилей')
  const profile = {
    id: `pack-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    name: String(manifest.name || 'Modrinth Modpack').slice(0, 48),
    version: manifest.dependencies.minecraft,
    loader: loaderInfo.loader,
    loaderVersion: loaderInfo.loaderVersion,
    ram: config.profiles.find((item) => item.id === config.activeProfileId)?.ram || 4,
    javaPath: '',
    jvmArgs: '',
    gameDirectory: ''
  }
  const gameDirectory = paths.instanceDir(profile)
  const stagingDirectory = `${gameDirectory}.import-${crypto.randomBytes(8).toString('hex')}`
  send('modpack:progress', { phase: 'preparing', message: `Подготовка профиля ${profile.name}` })
  let stagingCreated = false
  try {
    await fsp.mkdir(path.dirname(gameDirectory), { recursive: true })
    await fsp.mkdir(stagingDirectory)
    stagingCreated = true
    const result = await installMrpack(filePath, profile, stagingDirectory, (progress) => send('modpack:progress', progress))
    await fsp.rename(stagingDirectory, gameDirectory)
    stagingCreated = false
    config.profiles.push(profile)
    config.activeProfileId = profile.id
    const saved = await saveLauncherConfig(config)
    return { profile: saved.profiles.find((item) => item.id === profile.id), result, config: saved }
  } catch (error) {
    if (stagingCreated) await fsp.rm(stagingDirectory, { recursive: true, force: true })
    throw error
  }
})

handle('launcher:config:get', () => readLauncherConfig())
handle('launcher:config:save', (config) => saveLauncherConfig(config))
handle('launcher:config:import', async () => {
  const selected = await dialog.showOpenDialog(win, {
    title: 'Импортировать конфигурацию RED LAUNCHER',
    properties: ['openFile'],
    filters: [{ name: 'JSON configuration', extensions: ['json'] }]
  })
  if (selected.canceled || !selected.filePaths[0]) return { canceled: true }
  const imported = await configStore.importFile(selected.filePaths[0])
  const config = await saveLauncherConfig(imported)
  return { canceled: false, config }
})
handle('launcher:config:export', async () => {
  const selected = await dialog.showSaveDialog(win, {
    title: 'Экспортировать конфигурацию RED LAUNCHER',
    defaultPath: 'red-launcher-config.json',
    filters: [{ name: 'JSON configuration', extensions: ['json'] }]
  })
  if (selected.canceled || !selected.filePath) return { canceled: true }
  return { canceled: false, path: await configStore.exportFile(selected.filePath) }
})
handle('launcher:choose-directory', async () => {
  const selected = await dialog.showOpenDialog(win, {
    title: 'Выбрать папку Minecraft',
    properties: ['openDirectory', 'createDirectory']
  })
  return selected.canceled ? '' : selected.filePaths[0]
})
handle('launcher:import-client:scan', async () => {
  const selected = await dialog.showOpenDialog(win, {
    title: 'Выбрать папку другого Minecraft-клиента',
    properties: ['openDirectory']
  })
  if (selected.canceled || !selected.filePaths[0]) return { canceled: true }
  return { canceled: false, ...(await scanClient(selected.filePaths[0])) }
})
handle('launcher:import-client', async ({ source, profileId, selections, conflictMode }) => {
  if (typeof source !== 'string' || !source) throw new Error('Исходная папка не выбрана')
  if (!/^[a-z0-9-]{1,48}$/.test(String(profileId || ''))) throw new Error('Целевой профиль не выбран')
  const config = await readLauncherConfig()
  const profile = config.profiles.find((item) => item.id === profileId)
  if (!profile) throw new Error('Целевой профиль не найден')
  if (!['skip', 'backup'].includes(conflictMode)) throw new Error('Некорректный режим конфликтов')
  const targetDirectory = paths.instanceDir(profile)
  return importFromClient({
    root: source,
    targetDirectory,
    selections: selections && typeof selections === 'object' ? selections : {},
    conflictMode,
    onProgress: (progress) => send('import-client:progress', progress)
  })
})
handle('launcher:choose-java', async () => {
  const selected = await dialog.showOpenDialog(win, {
    title: 'Выбрать Java Runtime',
    properties: ['openFile'],
    filters: [{ name: 'Java executable', extensions: [process.platform === 'win32' ? 'exe' : '*'] }]
  })
  return selected.canceled ? '' : selected.filePaths[0]
})
handle('launcher:import-existing', async () => {
  const selected = await dialog.showOpenDialog(win, {
    title: 'Импортировать существующую папку Minecraft',
    properties: ['openDirectory']
  })
  if (selected.canceled || !selected.filePaths[0]) return ''
  const directory = selected.filePaths[0]
  const versionsDirectory = path.join(directory, 'versions')
  const stat = await fsp.stat(versionsDirectory).catch(() => null)
  if (!stat?.isDirectory()) throw new Error('В выбранной папке не найдена папка versions')
  return directory
})
handle('mc:verify', async (inst) => {
  const resolved = await resolveInstance(inst)
  const result = await minecraft.verify(resolved.version)
  return result
})
handle('launcher:open-diagnostics', async (inst, kind) => {
  if (!['logs', 'crash-reports'].includes(kind)) throw new Error('Неизвестная папка диагностики')
  const gameDirectory = paths.instanceDir(await resolveInstance(inst))
  const directory = path.join(gameDirectory, kind)
  await fsp.mkdir(directory, { recursive: true })
  const error = await shell.openPath(directory)
  if (error) throw new Error(error)
  return directory
})

// Автообновление
handle('update:info', () => updater.info())
handle('update:check', () => updater.check())
handle('update:install', () => updater.install())

app.whenReady().then(() => {
  return (async () => {
    try {
      await migrateLegacyUserData(
        legacyUserDataDirectory,
        persistentUserDataDirectory,
        path.join(persistentUserDataDirectory, '.migrations', 'user-data-v1'),
        reportSkippedMigrationPath
      )
      const { config, changed } = await prepareProfilePaths(await configStore.read())
      if (changed) await configStore.save(config)
      updater = new Updater()
      updater.on('state', (s) => send('update:state', s))
      for (const c of Object.values(content)) c.on('progress', (p) => send('content:progress', p))
      createWindow()
    } catch (error) {
      dialog.showErrorBox(
        'Не удалось сохранить данные RED LAUNCHER',
        `Лаунчер остановлен, чтобы не открыть пустой профиль и не перезаписать пользовательские данные.\n\n${error.message}`
      )
      app.quit()
    }
  })()
})
app.on('window-all-closed', () => app.quit())

let quittingAfterPresence = false
app.on('before-quit', (event) => {
  if (quittingAfterPresence) return
  const shutdown = presence.shutdown()
  if (!shutdown) return

  event.preventDefault()
  quittingAfterPresence = true
  void shutdown.finally(() => app.exit(0))
})
