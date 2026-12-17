'use strict'

const { EventEmitter } = require('node:events')
const { spawn } = require('node:child_process')
const path = require('node:path')
const fs = require('node:fs/promises')
const fsNative = require('node:fs')
const crypto = require('node:crypto')
const { Readable, Transform } = require('node:stream')
const { pipeline } = require('node:stream/promises')
const { promisify } = require('node:util')
const { Client, Authenticator } = require('minecraft-launcher-core')
const yauzl = require('yauzl')
const { downloadFile, getJson, hashFile } = require('./http.cjs')

const VERSION_MANIFEST_URL = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json'
const ADOPTIUM_API = 'https://api.adoptium.net/v3/assets/latest'
const execFile = promisify(require('node:child_process').execFile)
const LOADER_INSTALLER_DIR = 'loader-installers'

function parseJvmArgs(value) {
  const input = String(value || '')
  if (input.length > 8192 || /[\r\n\0]/.test(input)) throw new Error('JVM Arguments слишком длинные или содержат недопустимые символы')
  const args = []
  let token = ''
  let quote = ''
  let escaped = false
  for (const char of input) {
    if (escaped) {
      token += char
      escaped = false
    } else if (char === '\\' && quote !== "'") {
      escaped = true
    } else if (quote) {
      if (char === quote) quote = ''
      else token += char
    } else if (char === '"' || char === "'") {
      quote = char
    } else if (/\s/.test(char)) {
      if (token) args.push(token), token = ''
    } else {
      token += char
    }
  }
  if (escaped || quote) throw new Error('Незакрытая кавычка или escape в JVM Arguments')
  if (token) args.push(token)
  return args
}

function parseMavenVersions(xml) {
  return [...String(xml).matchAll(/<version>([^<]+)<\/version>/g)].map((match) => match[1].trim())
}

function isProcessRunning(child) {
  return Boolean(child && child.exitCode === null && child.signalCode === null)
}

function watchMinecraftProcess(child, version, onState, onExit = () => {}) {
  let processFinished = false
  const finish = (state) => {
    if (processFinished) return
    processFinished = true
    onExit()
    onState({ status: 'online', ...state })
  }
  const finishFromExit = (code, signal) => {
    finish({
      exitCode: code,
      signal,
      error: code === 0
        ? ''
        : code !== null
          ? `Minecraft завершился с кодом ${code}`
          : `Minecraft завершился по сигналу ${signal || 'неизвестно'}`
    })
  }

  child.once('error', (error) => finish({ error: error.message }))
  child.once('exit', finishFromExit)
  child.once('close', finishFromExit)

  if (isProcessRunning(child)) onState({ status: 'playing', version })
  else finishFromExit(child.exitCode, child.signalCode)
}

function extractRuntimeZip(archivePath, destination) {
  return new Promise((resolve, reject) => {
    const root = path.resolve(destination)
    const rootPrefix = `${root}${path.sep}`
    let settled = false
    const fail = (error, zip) => {
      if (settled) return
      settled = true
      zip?.close()
      reject(error)
    }

    yauzl.open(archivePath, { lazyEntries: true, autoClose: false }, (openError, zip) => {
      if (openError) return fail(openError)
      zip.on('error', (error) => fail(error, zip))
      zip.on('end', () => {
        if (settled) return
        settled = true
        resolve()
      })
      zip.on('entry', (entry) => {
        void (async () => {
          const target = path.resolve(root, entry.fileName.replace(/[\\/]/g, path.sep))
          if (target !== root && !target.startsWith(rootPrefix)) throw new Error('Java Runtime archive contains an invalid path')
          const fileType = (entry.externalFileAttributes >>> 16) & 0xf000
          if (fileType === 0xa000) {
            zip.readEntry()
            return
          }
          if (entry.fileName.endsWith('/') || fileType === 0x4000) {
            await fs.mkdir(target, { recursive: true })
            zip.readEntry()
            return
          }

          await fs.mkdir(path.dirname(target), { recursive: true })
          await new Promise((streamResolve, streamReject) => {
            zip.openReadStream(entry, (streamError, stream) => {
              if (streamError) return streamReject(streamError)
              pipeline(stream, fsNative.createWriteStream(target)).then(streamResolve, streamReject)
            })
          })
          zip.readEntry()
        })().catch((error) => fail(error, zip))
      })
      zip.readEntry()
    })
  })
}

class MinecraftLauncher extends EventEmitter {
  constructor({ userDataPath, getGameDirectory }) {
    super()
    this.userDataPath = userDataPath
    this.getGameDirectory = getGameDirectory
    this.process = null
    this.launching = false
    this.progress = 0
  }

  _reportProgress(percent, message) {
    this.progress = Math.max(this.progress, Math.min(100, percent))
    this.emit('progress', { percent: this.progress, message })
  }

  async _versionJavaMajor(version) {
    const manifestResponse = await fetch(VERSION_MANIFEST_URL, { signal: AbortSignal.timeout(15000) })
    if (!manifestResponse.ok) throw new Error(`Не удалось получить список версий Minecraft: HTTP ${manifestResponse.status}`)
    const manifest = await manifestResponse.json()
    const entry = manifest.versions.find((item) => item.id === version)
    if (!entry) throw new Error(`Версия Minecraft ${version} не найдена в официальном манифесте`)

    const versionResponse = await fetch(entry.url, { signal: AbortSignal.timeout(15000) })
    if (!versionResponse.ok) throw new Error(`Не удалось получить настройки версии ${version}: HTTP ${versionResponse.status}`)
    const metadata = await versionResponse.json()
    return metadata.javaVersion?.majorVersion || null
  }

  async _findJavaExecutable(root, depth = 0) {
    if (depth > 5) return null
    const javaName = process.platform === 'win32' ? 'java.exe' : 'java'
    const bin = path.join(root, 'bin', javaName)
    try {
      await fs.access(bin)
      return bin
    } catch {}

    let entries
    try {
      entries = await fs.readdir(root, { withFileTypes: true })
    } catch {
      return null
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      const found = await this._findJavaExecutable(path.join(root, entry.name), depth + 1)
      if (found) return found
    }
    return null
  }

  async _ensureJava(version, manualPath = '') {
    this._reportProgress(0, 'Проверка Java Runtime')
    const major = await this._versionJavaMajor(version)
    if (manualPath) {
      const javaPath = path.resolve(manualPath)
      const expectedName = process.platform === 'win32' ? 'java.exe' : 'java'
      if (path.basename(javaPath).toLowerCase() !== expectedName.toLowerCase()) {
        throw new Error(`Выберите исполняемый файл ${expectedName}`)
      }
      await fs.access(javaPath)
      let output = ''
      try {
        const result = await execFile(javaPath, ['-version'], { timeout: 10000, windowsHide: true })
        output = `${result.stdout || ''}\n${result.stderr || ''}`
      } catch (error) {
        output = `${error.stdout || ''}\n${error.stderr || ''}`
        if (!output) throw new Error(`Не удалось запустить выбранную Java: ${error.message}`)
      }
      const found = output.match(/version\s+"?(\d+)/i)
        if (!found || Number(found[1]) !== major) {
        throw new Error(`Для Minecraft ${version} требуется Java ${major}; выбранный runtime имеет другую версию`)
      }
      this._reportProgress(20, `Используется выбранная Java ${major}`)
      return javaPath
    }
    if (!major) {
      this._reportProgress(20, 'У версии нет встроенного Java Runtime, проверяем Java в системе')
      return 'java'
    }

    const runtimeRoot = path.join(this.userDataPath, 'runtimes', `java-${major}`)
    const installPath = path.join(runtimeRoot, 'installation')
    const installedJava = await this._findJavaExecutable(installPath)
    if (installedJava) {
      this._reportProgress(20, 'Java Runtime уже установлен')
      return installedJava
    }

    const platform = { win32: 'windows', darwin: 'mac', linux: 'linux' }[process.platform]
    const architecture = { x64: 'x64', arm64: 'aarch64', ia32: 'x86' }[process.arch]
    if (!platform || !architecture) throw new Error(`Java Runtime не поддерживается на ${process.platform}/${process.arch}`)
    const apiUrl = `${ADOPTIUM_API}/${major}/hotspot?architecture=${architecture}&image_type=jre&os=${platform}&vendor=eclipse`
    const metadataResponse = await fetch(apiUrl, { signal: AbortSignal.timeout(20000) })
    if (!metadataResponse.ok) throw new Error(`Не удалось найти Java ${major}: HTTP ${metadataResponse.status}`)
    const packages = await metadataResponse.json()
    const javaPackage = packages[0]?.binary?.package
    if (!javaPackage?.link || !javaPackage.checksum) throw new Error(`Java ${major} Runtime недоступна для ${platform}/${architecture}`)

    await fs.mkdir(runtimeRoot, { recursive: true })
    const archivePath = path.join(runtimeRoot, `java-${major}.zip`)
    const response = await fetch(javaPackage.link, { signal: AbortSignal.timeout(600000) })
    if (!response.ok || !response.body) throw new Error(`Не удалось загрузить Java ${major}: HTTP ${response.status}`)
    const total = Number(response.headers.get('content-length')) || Number(javaPackage.size) || 0
    let downloaded = 0
    const hash = crypto.createHash('sha256')
    const meter = new Transform({
      transform: (chunk, encoding, callback) => {
        downloaded += chunk.length
        hash.update(chunk)
        const fraction = total > 0 ? Math.min(1, downloaded / total) : 0
        this._reportProgress(
          Math.round(fraction * 15),
          `Загрузка Java ${major}: ${Math.round(fraction * 100)}%`
        )
        callback(null, chunk)
      }
    })
    await pipeline(Readable.fromWeb(response.body), meter, fsNative.createWriteStream(archivePath))
    if (hash.digest('hex').toLowerCase() !== javaPackage.checksum.toLowerCase()) {
      await fs.unlink(archivePath).catch(() => {})
      throw new Error(`Контрольная сумма Java ${major} не совпадает`)
    }

    this._reportProgress(16, `Распаковка Java ${major}`)
    await fs.mkdir(installPath, { recursive: true })
    await extractRuntimeZip(archivePath, installPath)
    await fs.unlink(archivePath)
    const javaPath = await this._findJavaExecutable(installPath)
    if (!javaPath) throw new Error(`В архиве Java ${major} не найден исполняемый файл`)
    this._reportProgress(20, 'Java Runtime готова')
    return javaPath
  }

  async _ensureBaseVersion(version) {
    this._reportProgress(21, `Проверка файлов Minecraft ${version}`)
    const manifestResponse = await fetch(VERSION_MANIFEST_URL, { signal: AbortSignal.timeout(15000) })
    if (!manifestResponse.ok) throw new Error(`Не удалось получить манифест Minecraft: HTTP ${manifestResponse.status}`)
    const manifest = await manifestResponse.json()
    const entry = manifest.versions.find((item) => item.id === version)
    if (!entry?.url) throw new Error(`Версия Minecraft ${version} не найдена в официальном манифесте`)
    const versionResponse = await fetch(entry.url, { signal: AbortSignal.timeout(15000) })
    if (!versionResponse.ok) throw new Error(`Не удалось получить метаданные Minecraft: HTTP ${versionResponse.status}`)
    const metadata = await versionResponse.json()
    if (!metadata.downloads?.client?.url || !metadata.downloads.client.sha1) {
      throw new Error(`В манифесте отсутствует проверяемый клиентский JAR для ${version}`)
    }
    const root = path.join(this.userDataPath, 'minecraft')
    const versionDirectory = path.join(root, 'versions', version)
    const versionJson = path.join(versionDirectory, `${version}.json`)
    const clientJar = path.join(versionDirectory, `${version}.jar`)
    await fs.mkdir(versionDirectory, { recursive: true })
    await fs.writeFile(`${versionJson}.tmp`, JSON.stringify(metadata))
    await fs.rename(`${versionJson}.tmp`, versionJson)
    let validJar = false
    try {
      validJar = await hashFile(clientJar, 'sha1') === metadata.downloads.client.sha1.toLowerCase()
    } catch {}
    if (!validJar) {
      await fs.rm(clientJar, { force: true })
      const size = Number(metadata.downloads.client.size)
      this._reportProgress(22, `Проверка и загрузка клиента Minecraft ${version}`)
      await downloadFile(metadata.downloads.client.url, clientJar, {
        sha1: metadata.downloads.client.sha1,
        maxBytes: Number.isSafeInteger(size) ? size : undefined,
        onProgress: (done, total) => {
          const fraction = total > 0 ? Math.min(1, done / total) : 0
          this._reportProgress(22 + Math.round(fraction * 4), `Клиент Minecraft: ${Math.round(fraction * 100)}%`)
        }
      })
    }
    return { root, versionJson, clientJar, metadata, repaired: !validJar }
  }

  async _latestLoaderVersion(loader, version, requestedVersion) {
    if (requestedVersion) {
      if (loader === 'forge' && requestedVersion.startsWith(`${version}-`)) {
        return requestedVersion.slice(version.length + 1)
      }
      return requestedVersion
    }
    if (loader === 'fabric') {
      const versions = await getJson(`https://meta.fabricmc.net/v2/versions/loader/${encodeURIComponent(version)}`)
      const stable = versions.find((item) => item.loader?.stable) || versions[0]
      if (!stable?.loader?.version) throw new Error(`Для Fabric нет версий на Minecraft ${version}`)
      return stable.loader.version
    }
    if (loader === 'forge') {
      const response = await fetch('https://maven.minecraftforge.net/net/minecraftforge/forge/maven-metadata.xml', { signal: AbortSignal.timeout(20000) })
      if (!response.ok) throw new Error(`Не удалось получить версии Forge: HTTP ${response.status}`)
      const xml = await response.text()
      const prefix = `${version}-`
      const versions = parseMavenVersions(xml).filter((item) => item.startsWith(prefix))
      if (!versions.length) throw new Error(`Forge не поддерживает Minecraft ${version}`)
      return versions[versions.length - 1].slice(prefix.length)
    }
    if (loader === 'neoforge') {
      const response = await fetch('https://maven.neoforged.net/releases/net/neoforged/neoforge/maven-metadata.xml', { signal: AbortSignal.timeout(20000) })
      if (!response.ok) throw new Error(`Не удалось получить версии NeoForge: HTTP ${response.status}`)
      const target = version.split('.').slice(1).join('.')
      const versions = parseMavenVersions(await response.text()).filter((item) => item.startsWith(`${target}.`))
      if (!versions.length) throw new Error(`NeoForge не поддерживает Minecraft ${version}`)
      return versions[versions.length - 1]
    }
    throw new Error('Установка Quilt пока отключена: совместимость официального установщика не подтверждена')
  }

  async _downloadInstaller(url, name, javaPath, args, checksumUrl) {
    const response = await fetch(checksumUrl, { signal: AbortSignal.timeout(20000) })
    if (!response.ok) throw new Error(`Не удалось получить контрольную сумму установщика: HTTP ${response.status}`)
    const checksum = (await response.text()).trim().split(/\s+/)[0].toLowerCase()
    if (!/^[a-f0-9]{40,128}$/.test(checksum)) throw new Error('Официальный установщик вернул некорректную контрольную сумму')
    const installerDirectory = path.join(this.userDataPath, LOADER_INSTALLER_DIR)
    await fs.mkdir(installerDirectory, { recursive: true })
    const installerPath = path.join(installerDirectory, name)
    let valid = false
    try {
      const algorithm = checksum.length === 40 ? 'sha1' : 'sha512'
      valid = await hashFile(installerPath, algorithm) === checksum
    } catch {}
    if (!valid) {
      await fs.rm(installerPath, { force: true })
      await downloadFile(url, installerPath, {
        sha1: checksum.length === 40 ? checksum : undefined,
        sha512: checksum.length === 128 ? checksum : undefined,
        maxBytes: 512 * 1024 * 1024,
        onProgress: (done, total) => {
          const fraction = total > 0 ? Math.min(1, done / total) : 0
          this._reportProgress(25 + Math.round(fraction * 4), `Загрузка установщика загрузчика: ${Math.round(fraction * 100)}%`)
        }
      })
    }
    this._reportProgress(30, 'Установка загрузчика')
    await new Promise((resolve, reject) => {
      const child = spawn(javaPath, ['-jar', installerPath, ...args], { cwd: this.userDataPath, windowsHide: true })
      let output = ''
      const timer = setTimeout(() => {
        child.kill()
        reject(new Error('Установка загрузчика превысила лимит 20 минут'))
      }, 20 * 60 * 1000)
      const capture = (chunk) => { output = `${output}${chunk}`.slice(-12000) }
      child.stdout?.on('data', capture)
      child.stderr?.on('data', capture)
      child.once('error', (error) => { clearTimeout(timer); reject(error) })
      child.once('close', (code) => {
        clearTimeout(timer)
        if (code === 0) resolve()
        else reject(new Error(`Официальный установщик загрузчика завершился с кодом ${code}: ${output.slice(-1200)}`))
      })
    })
  }

  async _findLoaderProfile(version, loader, loaderVersion, previousVersions) {
    const versionsRoot = path.join(this.userDataPath, 'minecraft', 'versions')
    const entries = await fs.readdir(versionsRoot, { withFileTypes: true })
    const candidates = []
    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      const id = entry.name
      if (!id.toLowerCase().includes(loader)) continue
      if (loaderVersion && !id.includes(loaderVersion)) continue
      try {
        const profilePath = path.join(versionsRoot, id, `${id}.json`)
        const data = JSON.parse(await fs.readFile(profilePath, 'utf8'))
        if (data.inheritsFrom !== version) continue
        const libraries = JSON.stringify(data.libraries || []).toLowerCase()
        const marker = loader === 'neoforge' ? 'neoforged' : loader === 'forge' ? 'minecraftforge' : loader
        if (!libraries.includes(marker) && !String(data.mainClass || '').toLowerCase().includes(loader)) continue
        candidates.push({ id, fresh: !previousVersions.has(id) })
      } catch {}
    }
    candidates.sort((a, b) => Number(b.fresh) - Number(a.fresh) || b.id.localeCompare(a.id))
    return candidates[0]?.id || null
  }

  async _ensureLoader(version, loader, requestedVersion, javaPath) {
    if (loader === 'vanilla') return { custom: '', loaderVersion: '' }
    if (loader === 'quilt') {
      throw new Error('Quilt запуск отключён: для этой сборки нет подтверждённого установщика и launch-профиля')
    }
    const loaderVersion = await this._latestLoaderVersion(loader, version, requestedVersion)
    const root = path.join(this.userDataPath, 'minecraft')
    const versionsRoot = path.join(root, 'versions')
    await fs.mkdir(versionsRoot, { recursive: true })
    const existing = await this._findLoaderProfile(version, loader, loaderVersion, new Set())
    if (existing) return { custom: existing, loaderVersion }
    const previousVersions = new Set((await fs.readdir(versionsRoot, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name))

    if (loader === 'fabric') {
      const profile = await getJson(
        `https://meta.fabricmc.net/v2/versions/loader/${encodeURIComponent(version)}/${encodeURIComponent(loaderVersion)}/profile/json`
      )
      if (profile.inheritsFrom !== version || !profile.id.startsWith(`fabric-loader-${loaderVersion}-`)) {
        throw new Error('Fabric Meta вернул профиль, не соответствующий выбранной версии')
      }
      const directory = path.join(versionsRoot, profile.id)
      await fs.mkdir(directory, { recursive: true })
      await fs.writeFile(path.join(directory, `${profile.id}.json.tmp`), JSON.stringify(profile))
      await fs.rename(path.join(directory, `${profile.id}.json.tmp`), path.join(directory, `${profile.id}.json`))
      return { custom: profile.id, loaderVersion }
    }

    let installerUrl, artifactName
    if (loader === 'forge') {
      const forgeVersion = `${version}-${loaderVersion}`
      artifactName = `forge-${forgeVersion}-installer.jar`
      installerUrl = `https://maven.minecraftforge.net/net/minecraftforge/forge/${forgeVersion}/${artifactName}`
    } else {
      artifactName = `neoforge-${loaderVersion}-installer.jar`
      installerUrl = `https://maven.neoforged.net/releases/net/neoforged/neoforge/${loaderVersion}/${artifactName}`
    }
    await this._downloadInstaller(
      installerUrl,
      artifactName,
      javaPath,
      ['--installClient', root],
      `${installerUrl}.sha1`
    )
    const profileId = await this._findLoaderProfile(version, loader, loaderVersion, previousVersions)
    if (!profileId) throw new Error(`Установщик ${loader} не создал совместимый профиль запуска`)
    return { custom: profileId, loaderVersion }
  }

  async verify(version) {
    if (typeof version !== 'string' || !/^[\w.+-]{1,64}$/.test(version)) throw new Error('Некорректная версия Minecraft')
    const result = await this._ensureBaseVersion(version)
    return {
      version,
      repaired: result.repaired,
      status: result.repaired ? 'Клиентский JAR восстановлен по SHA-1 из официального манифеста' : 'Клиентский JAR соответствует официальному SHA-1'
    }
  }

  async launch({ version, nick, ram, loader = 'fabric', profileId = '', loaderVersion = '', javaPath: manualJavaPath = '', jvmArgs = '', gameDirectory = '', authorization = null }) {
    if (this.launching || isProcessRunning(this.process)) {
      throw new Error('Minecraft уже запускается или работает')
    }
    if (typeof version !== 'string' || !/^[\w.+-]{1,64}$/.test(version)) throw new Error('Некорректная версия Minecraft')
    if (typeof nick !== 'string' || !/^[A-Za-z0-9_]{3,16}$/.test(nick)) throw new Error('Некорректный никнейм')
    if (!['vanilla', 'fabric', 'forge', 'neoforge', 'quilt'].includes(loader)) throw new Error('Неизвестный загрузчик')
    const memoryGb = Number(ram)
    if (!Number.isInteger(memoryGb) || memoryGb < 2 || memoryGb > 128) throw new Error('Некорректный объём памяти')
    if (manualJavaPath && !path.isAbsolute(manualJavaPath)) throw new Error('Путь к Java должен быть абсолютным')
    const customArgs = parseJvmArgs(jvmArgs)

    this.launching = true
    this.progress = 0
    let lastDebug = ''
    try {
      const javaPath = await this._ensureJava(version, manualJavaPath)
      const base = await this._ensureBaseVersion(version)
      const profile = { version, loader, profileId, gameDirectory }
      const resolvedGameDirectory = this.getGameDirectory(profile)
      await fs.mkdir(resolvedGameDirectory, { recursive: true })
      const installedLoader = await this._ensureLoader(version, loader, loaderVersion, javaPath)
      const client = new Client()
      client.on('debug', (message) => { lastDebug = String(message) })
      client.on('progress', ({ type, task, total }) => {
        const isAssets = String(type).includes('assets')
        const base = isAssets ? 55 : 20
        const span = isAssets ? 40 : 35
        const fraction = total > 0 ? Math.min(1, task / total) : 0
        this._reportProgress(
          Math.round(base + fraction * span),
          isAssets
            ? `Загрузка ресурсов Minecraft (${task}/${total})`
            : `Загрузка библиотек Minecraft (${task}/${total})`
        )
      })
      client.on('download-status', ({ type, current, total }) => {
        const isAssets = String(type).includes('asset')
        const base = isAssets ? 55 : 20
        const span = isAssets ? 40 : 35
        const fraction = total > 0 ? Math.min(1, current / total) : 0
        this._reportProgress(
          Math.round(base + fraction * span),
          isAssets ? 'Загрузка ресурсов Minecraft' : 'Загрузка файлов Minecraft'
        )
      })

      this._reportProgress(20, 'Подготовка Minecraft и библиотек')
      const child = await client.launch({
        authorization: authorization || await Authenticator.getAuth(nick),
        root: base.root,
        version: { number: version, type: 'release', ...(installedLoader.custom ? { custom: installedLoader.custom } : {}) },
        memory: { max: `${memoryGb}G`, min: `${Math.min(2, memoryGb)}G` },
        javaPath,
        customArgs,
        overrides: {
          gameDirectory: resolvedGameDirectory,
          versionJson: base.versionJson,
          minecraftJar: base.clientJar
        }
      })
      if (!child || !child.pid) {
        throw new Error(lastDebug || 'Не удалось запустить Minecraft. Проверьте Java Runtime и подключение к интернету.')
      }

      this.process = child
      watchMinecraftProcess(child, version, (state) => {
        if (state.status === 'playing') this._reportProgress(100, `Minecraft ${version} запущен`)
        this.emit('state', state)
      }, () => {
        if (this.process === child) this.process = null
      })
      return { started: true, pid: child.pid, loaderVersion: installedLoader.loaderVersion, clientJarRepaired: base.repaired }
    } finally {
      this.launching = false
    }
  }

  stop() {
    if (isProcessRunning(this.process) && !this.process.killed) {
      this.process.kill()
    }
  }
}

module.exports = { MinecraftLauncher, isProcessRunning, parseJvmArgs, parseMavenVersions, watchMinecraftProcess }
