'use strict'

const fs = require('node:fs/promises')
const path = require('node:path')
const crypto = require('node:crypto')
const { readJsonFile } = require('./json-safe.cjs')

const LOADERS = new Set(['vanilla', 'fabric', 'forge', 'neoforge', 'quilt'])
const PRESETS = new Set(['PvP Preset', 'Survival Preset', 'SkyBlock Preset', 'Performance Preset', 'Custom Preset'])
const VERSION_PATTERN = /^[\w.+-]{1,64}$/

function defaultConfig() {
  return {
    schemaVersion: 1,
    activeProfileId: 'default',
    profiles: [{
      id: 'default',
      name: 'Основной профиль',
      version: '1.21.1',
      loader: 'fabric',
      ram: 4,
      javaPath: '',
      jvmArgs: '',
      gameDirectory: ''
    }],
    settings: { autoRam: true },
    versionConfigs: {},
    serverConfigs: {},
    presets: { default: 'Custom Preset' }
  }
}

function cleanProfile(value, { allowPaths = true } = {}) {
  if (!value || typeof value !== 'object') throw new Error('Профиль имеет неверный формат')
  const id = String(value.id || '')
  const name = String(value.name || '').trim()
  const version = String(value.version || '')
  const loader = String(value.loader || '')
  const loaderVersion = String(value.loaderVersion || '').slice(0, 128)
  const ram = Number(value.ram)
  if (!/^[a-z0-9-]{1,48}$/.test(id)) throw new Error('Некорректный ID профиля')
  if (!name || name.length > 48) throw new Error('Имя профиля должно содержать от 1 до 48 символов')
  if (!VERSION_PATTERN.test(version)) throw new Error('Некорректная версия Minecraft в профиле')
  if (!LOADERS.has(loader)) throw new Error('Неизвестный загрузчик в профиле')
  if (!Number.isInteger(ram) || ram < 2 || ram > 128) throw new Error('Некорректный объём RAM в профиле')
  const javaPath = allowPaths ? String(value.javaPath || '').slice(0, 2048) : ''
  const gameDirectory = allowPaths ? String(value.gameDirectory || '').slice(0, 2048) : ''
  const jvmArgs = String(value.jvmArgs || '').slice(0, 8192)
  if (loaderVersion && !/^[\w.+-]{1,128}$/.test(loaderVersion)) throw new Error('Некорректная версия загрузчика')
  return { id, name, version, loader, loaderVersion, ram, javaPath, jvmArgs, gameDirectory }
}

function cleanKeyedConfigs(value, limit, normalize, { allowPaths = true } = {}) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const entries = Object.entries(value).slice(0, limit)
  return Object.fromEntries(entries.map(([key, data]) => [normalize(key), cleanSettings(data, { allowPaths })]))
}

function cleanSettings(value, { allowPaths = true } = {}) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const output = {}
  if (Number.isInteger(Number(value.ram)) && Number(value.ram) >= 2 && Number(value.ram) <= 128) output.ram = Number(value.ram)
  if (allowPaths && typeof value.javaPath === 'string') output.javaPath = value.javaPath.slice(0, 2048)
  if (typeof value.jvmArgs === 'string') output.jvmArgs = value.jvmArgs.slice(0, 8192)
  if (typeof value.loader === 'string' && LOADERS.has(value.loader)) output.loader = value.loader
  if (typeof value.preset === 'string' && PRESETS.has(value.preset)) output.preset = value.preset
  return output
}

function normalizeConfig(value, { imported = false } = {}) {
  if (!value || typeof value !== 'object' || value.schemaVersion !== 1) {
    throw new Error('Неподдерживаемый формат конфигурации')
  }
  if (!Array.isArray(value.profiles) || value.profiles.length < 1 || value.profiles.length > 100) {
    throw new Error('Конфигурация должна содержать от 1 до 100 профилей')
  }
  const profiles = value.profiles.map((profile) => cleanProfile(profile, { allowPaths: !imported }))
  if (new Set(profiles.map((profile) => profile.id)).size !== profiles.length) {
    throw new Error('В конфигурации повторяются ID профилей')
  }
  const activeProfileId = String(value.activeProfileId || '')
  if (!profiles.some((profile) => profile.id === activeProfileId)) {
    throw new Error('Активный профиль отсутствует в конфигурации')
  }
  const versionConfigs = cleanKeyedConfigs(value.versionConfigs, 100, (key) => {
    if (!VERSION_PATTERN.test(key)) throw new Error('Некорректная версия в настройках конфигурации')
    return key
  }, { allowPaths: !imported })
  const serverConfigs = cleanKeyedConfigs(value.serverConfigs, 200, (key) => {
    const host = String(key).trim().toLowerCase()
    if (!host || host.length > 255 || /[\s/\\]/.test(host)) throw new Error('Некорректный адрес сервера в конфигурации')
    return host
  }, { allowPaths: !imported })
  const presetSource = value.presets && typeof value.presets === 'object' ? value.presets : {}
  const presets = {}
  for (const [key, preset] of Object.entries(presetSource).slice(0, 100)) {
    const profileId = String(key)
    if (!profiles.some((profile) => profile.id === profileId) || !PRESETS.has(preset)) continue
    presets[profileId] = preset
  }
  const settings = value.settings && typeof value.settings === 'object' && !Array.isArray(value.settings)
    ? { autoRam: value.settings.autoRam !== false }
    : { autoRam: true }
  return { schemaVersion: 1, activeProfileId, profiles, settings, versionConfigs, serverConfigs, presets }
}

class LauncherConfigStore {
  constructor(filePath) {
    this.filePath = filePath
    this.pending = Promise.resolve()
  }

  async read() {
    const stored = await readJsonFile(this.filePath, null, { label: 'конфигурация лаунчера' })
    if (!stored) return defaultConfig()
    try {
      return normalizeConfig(stored)
    } catch (error) {
      await this._backupCorruptFile()
      return defaultConfig()
    }
  }

  async _backupCorruptFile() {
    try {
      await fs.copyFile(this.filePath, `${this.filePath}.corrupt-${process.pid}-${crypto.randomBytes(4).toString('hex')}.bak`)
    } catch {}
  }

  save(value) {
    const config = normalizeConfig(value)
    const next = this.pending.catch(() => {}).then(async () => {
      await fs.mkdir(path.dirname(this.filePath), { recursive: true })
      const temporary = `${this.filePath}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`
      try {
        await fs.writeFile(temporary, JSON.stringify(config, null, 2), { encoding: 'utf8', flag: 'wx' })
        await fs.rename(temporary, this.filePath)
      } catch (error) {
        await fs.rm(temporary, { force: true }).catch(() => {})
        throw error
      }
      return config
    })
    this.pending = next
    return next
  }

  async importFile(filePath) {
    const stat = await fs.stat(filePath)
    if (stat.size <= 0 || stat.size > 2 * 1024 * 1024) throw new Error('JSON-конфигурация должна быть размером до 2 MiB')
    const imported = normalizeConfig(JSON.parse(await fs.readFile(filePath, 'utf8')), { imported: true })
    return this.save(imported)
  }

  async exportFile(filePath) {
    const config = await this.read()
    const absolute = path.resolve(filePath)
    const temporary = `${absolute}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`
    try {
      await fs.writeFile(temporary, JSON.stringify(config, null, 2), { encoding: 'utf8', flag: 'wx' })
      await fs.rename(temporary, absolute)
    } catch (error) {
      await fs.rm(temporary, { force: true }).catch(() => {})
      throw error
    }
    return filePath
  }
}

module.exports = { LauncherConfigStore, defaultConfig, normalizeConfig, cleanProfile }
