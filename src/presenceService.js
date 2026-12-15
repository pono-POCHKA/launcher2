const configuredEndpoint = () => (localStorage.getItem('launcher.presenceEndpoint') || '').trim()

const normalizeStatus = (status) => ['online', 'playing', 'offline'].includes(status) ? status : 'offline'

export function createPresenceService({
  endpoint = configuredEndpoint(),
  intervalMs = 20000,
  onStatuses = () => {},
  onConnectionChange = () => {}
} = {}) {
  let timer = null
  let stopped = false
  let username = ''
  let status = 'offline'
  let detail = ''

  const publish = async (force = false) => {
    if (!endpoint || !username || (stopped && !force)) return false
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, status: normalizeStatus(status), detail })
      })
      if (!response.ok) throw new Error(`Presence request failed: ${response.status}`)
      onConnectionChange(true)
      return true
    } catch {
      onConnectionChange(false)
      return false
    }
  }

  const sync = async (friendNames = []) => {
    if (!endpoint || stopped) return
    try {
      const names = friendNames.filter(Boolean)
      const url = new URL(endpoint, window.location.href)
      names.forEach((name) => url.searchParams.append('friends', name))
      const response = await fetch(url, { headers: { Accept: 'application/json' } })
      if (!response.ok) throw new Error(`Presence sync failed: ${response.status}`)
      const data = await response.json()
      const presence = Array.isArray(data) ? data : data.presence || data.users || []
      onStatuses(presence
        .map((item) => ({
          nick: item.username || item.nick,
          status: normalizeStatus(item.status),
          detail: item.detail || ''
        }))
        .filter((item) => item.nick))
      onConnectionChange(true)
    } catch {
      onConnectionChange(false)
    }
  }

  return {
    start(nextUsername) {
      username = String(nextUsername || '').trim()
      stopped = false
      if (!username) return
      status = 'online'
      publish()
      timer = setInterval(() => publish(), intervalMs)
    },
    update(nextStatus, nextDetail = '') {
      status = normalizeStatus(nextStatus)
      detail = String(nextDetail || '')
      publish()
    },
    setUsername(nextUsername) {
      username = String(nextUsername || '').trim()
      publish()
    },
    sync,
    stop() {
      if (timer) clearInterval(timer)
      timer = null
      status = 'offline'
      publish(true)
      stopped = true
    }
  }
}
