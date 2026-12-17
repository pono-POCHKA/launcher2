'use strict'

const { EventEmitter } = require('node:events')

const HEARTBEAT_INTERVAL_MS = 18_000
const OFFLINE_TTL_MS = 40_000

function normalizePresenceEndpoint(value) {
  const endpoint = String(value || '').trim()
  if (!endpoint) return ''

  let url
  try {
    url = new URL(endpoint)
  } catch {
    throw new Error('Укажите корректный URL сервера статусов')
  }

  const isLocal = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && isLocal)) || url.username || url.password || url.hash) {
    throw new Error('Сервер статусов должен использовать HTTPS (HTTP допустим только для localhost)')
  }
  return url.toString()
}

class PresencePublisher extends EventEmitter {
  constructor({
    fetchImpl = globalThis.fetch,
    intervalMs = HEARTBEAT_INTERVAL_MS,
    requestTimeoutMs = 2500,
    now = Date.now,
    setIntervalImpl = setInterval,
    clearIntervalImpl = clearInterval
  } = {}) {
    super()
    this.fetchImpl = fetchImpl
    this.intervalMs = intervalMs
    this.requestTimeoutMs = requestTimeoutMs
    this.now = now
    this.setIntervalImpl = setIntervalImpl
    this.clearIntervalImpl = clearIntervalImpl
    this.endpoint = ''
    this.username = ''
    this.status = 'online'
    this.detail = ''
    this.timer = null
    this.pending = Promise.resolve()
  }

  async configure({ endpoint = '', username = '' } = {}) {
    const nextEndpoint = normalizePresenceEndpoint(endpoint)
    const nextUsername = String(username || '').trim()
    if (nextUsername && !/^[A-Za-z0-9_]{3,16}$/.test(nextUsername)) {
      throw new Error('Некорректный никнейм для статуса')
    }

    const identityChanged = this.endpoint && this.username
      && (this.endpoint !== nextEndpoint || this.username !== nextUsername)
    if (identityChanged) {
      await this._send(this.endpoint, {
        username: this.username,
        status: 'offline',
        detail: '',
        lastSeen: new Date(this.now()).toISOString(),
        ttlMs: OFFLINE_TTL_MS
      })
    }

    this.endpoint = nextEndpoint
    this.username = nextUsername
    if (!this.endpoint || !this.username) {
      this._clearTimer()
      this.emit('connection', false)
      return false
    }

    if (this.status === 'offline') this.status = 'online'
    if (!this.timer) {
      this.timer = this.setIntervalImpl(() => { void this.publish() }, this.intervalMs)
      this.timer?.unref?.()
    }
    return this.publish()
  }

  async setStatus(status, detail = '') {
    if (!['online', 'playing'].includes(status)) throw new Error('Некорректный статус presence')
    this.status = status
    this.detail = String(detail || '').slice(0, 120)
    return this.publish()
  }

  async sync(friendNames = []) {
    if (!this.endpoint) return { presence: [] }
    const url = new URL(this.endpoint)
    const names = Array.isArray(friendNames)
      ? friendNames.filter((name) => /^[A-Za-z0-9_]{3,16}$/.test(String(name)))
      : []
    names.forEach((name) => url.searchParams.append('friends', String(name)))

    try {
      const response = await this.fetchImpl(url, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(5000)
      })
      if (!response.ok) throw new Error(`Presence sync failed: ${response.status}`)
      const data = await response.json()
      this.emit('connection', true)
      return data
    } catch (error) {
      this.emit('connection', false)
      throw error
    }
  }

  async publish(status = this.status, username = this.username, endpoint = this.endpoint, detail = this.detail) {
    if (!endpoint || !username) return false
    return this._send(endpoint, {
      username,
      status,
      detail,
      lastSeen: new Date(this.now()).toISOString(),
      ttlMs: OFFLINE_TTL_MS
    })
  }

  async _send(endpoint, payload) {
    const request = this.pending.catch(() => false).then(async () => {
      try {
        const response = await this.fetchImpl(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(this.requestTimeoutMs)
        })
        if (!response.ok) throw new Error(`Presence request failed: ${response.status}`)
        this.emit('connection', true)
        return true
      } catch {
        this.emit('connection', false)
        return false
      }
    })
    this.pending = request
    return request
  }

  _clearTimer() {
    if (this.timer) this.clearIntervalImpl(this.timer)
    this.timer = null
  }

  shutdown() {
    this._clearTimer()
    if (!this.endpoint || !this.username) return null
    this.status = 'offline'
    this.detail = ''
    return this.publish('offline', this.username, this.endpoint, '')
  }
}

module.exports = {
  HEARTBEAT_INTERVAL_MS,
  OFFLINE_TTL_MS,
  PresencePublisher,
  normalizePresenceEndpoint
}
