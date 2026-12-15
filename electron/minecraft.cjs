'use strict'

const { EventEmitter } = require('node:events')
const path = require('node:path')
const fs = require('node:fs/promises')
const fsNative = require('node:fs')
const crypto = require('node:crypto')
const { Readable, Transform } = require('node:stream')
const { pipeline } = require('node:stream/promises')
const { Client, Authenticator } = require('minecraft-launcher-core')
const yauzl = require('yauzl')

const VERSION_MANIFEST_URL = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json'
const ADOPTIUM_API = 'https://api.adoptium.net/v3/assets/latest'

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

  async _ensureJava(version) {
    this._reportProgress(0, 'Проверка Java Runtime')
    const major = await this._versionJavaMajor(version)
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

  async launch({ version, nick, ram, loader = 'fabric' }) {
    if (this.launching || (this.process && !this.process.killed)) {
      throw new Error('Minecraft уже запускается или работает')
    }
    if (typeof version !== 'string' || !/^[\w.+-]{1,64}$/.test(version)) throw new Error('Некорректная версия Minecraft')
    if (typeof nick !== 'string' || !/^[A-Za-z0-9_]{3,16}$/.test(nick)) throw new Error('Некорректный никнейм')
    const memoryGb = Number(ram)
    if (!Number.isInteger(memoryGb) || memoryGb < 2 || memoryGb > 128) throw new Error('Некорректный объём памяти')

    this.launching = true
    this.progress = 0
    let lastDebug = ''
    try {
      const javaPath = await this._ensureJava(version)
      const gameDirectory = this.getGameDirectory(version, loader)
      await fs.mkdir(gameDirectory, { recursive: true })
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
        authorization: await Authenticator.getAuth(nick),
        root: path.join(this.userDataPath, 'minecraft'),
        version: { number: version, type: 'release' },
        memory: { max: `${memoryGb}G`, min: `${Math.min(2, memoryGb)}G` },
        javaPath,
        overrides: { gameDirectory }
      })
      if (!child || !child.pid) {
        throw new Error(lastDebug || 'Не удалось запустить Minecraft. Проверьте Java Runtime и подключение к интернету.')
      }

      this.process = child
      this._reportProgress(100, `Minecraft ${version} запущен`)
      this.emit('state', { status: 'playing', version })
      child.once('error', (error) => {
        this.process = null
        this.emit('state', { status: 'online', error: error.message })
      })
      child.once('close', (code) => {
        this.process = null
        this.emit('state', {
          status: 'online',
          exitCode: code,
          error: code === 0 ? '' : `Minecraft завершился с кодом ${code}`
        })
      })
      return { started: true, pid: child.pid }
    } finally {
      this.launching = false
    }
  }

  stop() {
    if (this.process && !this.process.killed) this.process.kill()
  }
}

module.exports = { MinecraftLauncher }
