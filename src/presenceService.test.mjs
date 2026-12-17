import assert from 'node:assert/strict'
import { createPresenceService, normalizePresenceSnapshot } from './presenceService.mjs'

const now = Date.parse('2026-12-15T20:00:00.000Z')
const statuses = normalizePresenceSnapshot({
  presence: [
    { username: 'Fresh', status: 'online', lastSeen: now - 20_000 },
    { username: 'Playing', status: 'playing', detail: 'Minecraft 1.21.11', lastSeen: now - 1000 },
    { username: 'Stale', status: 'playing', lastSeen: now - 40_001 },
    { username: 'MissingTime', status: 'online' }
  ]
}, ['Fresh', 'Playing', 'Stale', 'MissingTime', 'Unknown'], now)

assert.deepEqual(statuses.map((item) => item.status), ['online', 'playing', 'offline', 'offline', 'offline'])
assert.equal(statuses[1].detail, 'Minecraft 1.21.11')

let result
let connected
let currentTime = now
let expireStatuses
const service = createPresenceService({
  endpoint: 'https://presence.example/api',
  now: () => currentTime,
  fetchImpl: async (url) => {
    assert.deepEqual(url.searchParams.getAll('friends'), ['Fresh', 'Stale'])
    return {
      ok: true,
      json: async () => ({ presence: [
        { username: 'Fresh', status: 'online', lastSeen: now - 1_000 },
        { username: 'Stale', status: 'playing', lastSeen: now - 41_000 }
      ] })
    }
  },
  setTimeoutImpl: (callback) => {
    expireStatuses = callback
    return 1
  },
  clearTimeoutImpl: () => {},
  onStatuses: (value) => { result = value },
  onConnectionChange: (value) => { connected = value }
})

service.start(['Fresh', 'Stale'])
await new Promise((resolve) => setImmediate(resolve))
assert.deepEqual(result.map((item) => item.status), ['online', 'offline'])
assert.equal(connected, true)
currentTime = now + 39_002
expireStatuses()
assert.deepEqual(result.map((item) => item.status), ['offline', 'offline'])
service.stop()
console.log('presence snapshot expiry and polling ok')
