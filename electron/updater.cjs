'use strict'
// Автообновление из GitHub Releases (адрес берётся из build.publish в package.json)
const EventEmitter = require('node:events')
const { app } = require('electron')
const { updaterErrorMessage } = require('./updater-error.cjs')
let autoUpdater = null
try { autoUpdater = require('electron-updater').autoUpdater } catch { /* пакет не установлен */ }

class Updater extends EventEmitter {
  constructor() {
    super()
    this.state = { state: 'idle', version: app.getVersion(), latest: null, percent: 0, message: '', supported: this.supported() }
    if (!this.state.supported) {
      this.state.state = 'unavailable'
      this.state.message = 'Автообновление работает только в установленной версии (после npm run dist)'
      return
    }
    autoUpdater.autoDownload = true
    autoUpdater.autoInstallOnAppQuit = true // если не нажали кнопку, обновим при закрытии
    autoUpdater.allowPrerelease = false
    autoUpdater.allowDowngrade = false
    const set = (p) => { this.state = { ...this.state, ...p }; this.emit('state', this.state) }
    autoUpdater.on('checking-for-update', () => set({ state: 'checking', message: '' }))
    autoUpdater.on('update-available', (i) => set({ state: 'downloading', latest: i.version, percent: 0 }))
    autoUpdater.on('update-not-available', () => set({ state: 'up-to-date', message: '' }))
    autoUpdater.on('download-progress', (p) => set({ state: 'downloading', percent: Math.round(p.percent) }))
    autoUpdater.on('update-downloaded', (i) => set({ state: 'downloaded', latest: i.version, percent: 100 }))
    autoUpdater.on('error', (e) => set({ state: 'error', message: updaterErrorMessage(e) }))
  }

  supported() {
    return !!autoUpdater && app.isPackaged && process.platform === 'win32' && !process.env.PORTABLE_EXECUTABLE_DIR
  }

  info() { return this.state }

  async check() {
    if (this.state.supported && this.state.state !== 'downloading' && this.state.state !== 'downloaded') {
      try {
        await autoUpdater.checkForUpdates()
      } catch (error) {
        this.state = { ...this.state, state: 'error', message: updaterErrorMessage(error) }
        this.emit('state', this.state)
      }
    }
    return this.state
  }

  /** Проверка при запуске и каждые 4 часа */
  start() {
    this.check()
    setInterval(() => this.check(), 4 * 3600 * 1000)
  }

  install() {
    if (this.state.state !== 'downloaded') throw new Error('Обновление ещё не загружено')
    autoUpdater.quitAndInstall(false, true)
  }
}

module.exports = { Updater }
