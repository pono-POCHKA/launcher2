const DEFAULT_TTL_MS = 40_000
const FUTURE_CLOCK_SKEW_MS = 5 * 60_000

const configuredEndpoint = () => {
  try {
    return (localStorage.getItem('launcher.presenceEndpoint') || '').trim()
  } catch {
    return ''
  }
}

function timestampOf(item) {
  const raw = item.lastSeen ?? item.last_seen ?? item.updatedAt ?? item.updated_at
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw < 1e12 ? raw * 1000 : raw
  if (typeof raw === 'string') {
    const timestamp = Date.parse(raw)
    return Number.isFinite(timestamp) ? timestamp : null
  }
  return null
}

export function isAllowedPresenceEndpoint(endpoint) {
  try {
    const url = new URL(endpoint)
    const isLocal = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    return url.protocol === 'https:' || (url.protocol === 'http:' && isLocal)
  } catch {
    return false
  }
}

export function normalizePresenceSnapshot(data, friendNames, now = Date.now(), ttlMs = DEFAULT_TTL_MS) {
  const responseItems = Array.isArray(data) ? data : data?.presence || data?.users || []
  const items = Array.isArray(responseItems) ? responseItems : []
  const byNick = new Map()
  for (const item of items) {
    const nick = String(item?.username || item?.nick || '').trim()
    if (!nick) continue
    const requestedStatus = ['online', 'playing', 'offline'].includes(item.status) ? item.status : 'offline'
    const observedAt = timestampOf(item)
    const isFresh = Number.isFinite(observedAt)
      && now - observedAt <= ttlMs
      && observedAt - now <= FUTURE_CLOCK_SKEW_MS
    const lastSeen = Number.isFinite(observedAt) ? Math.min(observedAt, now) : null
    byNick.set(nick.toLowerCase(), {
      nick,
      status: requestedStatus !== 'offline' && isFresh ? requestedStatus : 'offline',
      detail: String(item.detail || ''),
      lastSeen: lastSeen ?? null
    })
  }

  return friendNames.map((nick) => byNick.get(String(nick).toLowerCase()) || {
    nick,
    status: 'offline',
    detail: '',
    lastSeen: null
  })
}

export function createPresenceService({
  endpoint = configuredEndpoint(),
  intervalMs = 20_000,
  ttlMs = DEFAULT_TTL_MS,
  fetchImpl = globalThis.fetch,
  requestImpl = null,
  now = Date.now,
  setIntervalImpl = setInterval,
  clearIntervalImpl = clearInterval,
  setTimeoutImpl = setTimeout,
  clearTimeoutImpl = clearTimeout,
  onStatuses = () => {},
  onConnectionChange = () => {}
} = {}) {
  let pollTimer = null
  let expiryTimer = null
  let stopped = true
  let syncInFlight = false
  let syncQueued = false
  let friendNames = []
  let statuses = new Map()

  const snapshot = () => friendNames.map((nick) => statuses.get(nick.toLowerCase()) || {
    nick,
    status: 'offline',
    detail: '',
    lastSeen: null
  })

  const notify = () => onStatuses(snapshot())

  const scheduleExpiry = () => {
    if (expiryTimer) clearTimeoutImpl(expiryTimer)
    expiryTimer = null
    const deadlines = [...statuses.values()]
      .filter((item) => item.status !== 'offline' && Number.isFinite(item.lastSeen))
      .map((item) => item.lastSeen + ttlMs)
    if (!deadlines.length || stopped) return
    const nextDeadline = Math.min(...deadlines)
    expiryTimer = setTimeoutImpl(() => {
      expiryTimer = null
      const currentTime = now()
      for (const [key, item] of statuses) {
        if (item.status !== 'offline' && (!Number.isFinite(item.lastSeen) || currentTime - item.lastSeen > ttlMs)) {
          statuses.set(key, { ...item, status: 'offline' })
        }
      }
      notify()
      scheduleExpiry()
    }, Math.max(0, nextDeadline - now() + 1))
  }

  const sync = async (names = friendNames) => {
    friendNames = [...new Map(names.filter(Boolean).map((nick) => [String(nick).toLowerCase(), String(nick)])).values()]
    if (stopped) return false
    if (!endpoint) {
      statuses = new Map()
      notify()
      onConnectionChange(false)
      return false
    }
    if (!isAllowedPresenceEndpoint(endpoint)) {
      onConnectionChange(false)
      return false
    }
    if (syncInFlight) {
      syncQueued = true
      return false
    }
    syncInFlight = true
    try {
      let data
      if (requestImpl) {
        data = await requestImpl(friendNames)
      } else {
        const url = new URL(endpoint)
        friendNames.forEach((name) => url.searchParams.append('friends', name))
        const response = await fetchImpl(url, {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(5000)
        })
        if (!response.ok) throw new Error(`Presence sync failed: ${response.status}`)
        data = await response.json()
      }
      if (stopped) return false
      const fresh = normalizePresenceSnapshot(data, friendNames, now(), ttlMs)
      statuses = new Map(fresh.map((item) => [item.nick.toLowerCase(), item]))
      notify()
      onConnectionChange(true)
      scheduleExpiry()
      return true
    } catch {
      if (!stopped) onConnectionChange(false)
      scheduleExpiry()
      return false
    } finally {
      syncInFlight = false
      if (syncQueued && !stopped) {
        syncQueued = false
        void sync(friendNames)
      }
    }
  }

  return {
    start(names = []) {
      stopped = false
      if (pollTimer) clearIntervalImpl(pollTimer)
      pollTimer = setIntervalImpl(() => { void sync(friendNames) }, intervalMs)
      void sync(names)
    },
    sync,
    stop() {
      stopped = true
      if (pollTimer) clearIntervalImpl(pollTimer)
      if (expiryTimer) clearTimeoutImpl(expiryTimer)
      pollTimer = null
      expiryTimer = null
      syncQueued = false
    }
  }
}
