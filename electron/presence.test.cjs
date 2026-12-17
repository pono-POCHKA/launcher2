'use strict'

const assert = require('node:assert/strict')
const { OFFLINE_TTL_MS, PresencePublisher, normalizePresenceEndpoint } = require('./presence.cjs')

async function main() {
  assert.equal(normalizePresenceEndpoint('https://presence.example/api'), 'https://presence.example/api')
  assert.equal(normalizePresenceEndpoint('http://localhost:3000/presence'), 'http://localhost:3000/presence')
  assert.throws(() => normalizePresenceEndpoint('http://presence.example/api'), /HTTPS/)
  assert.throws(() => normalizePresenceEndpoint('https://user:pass@presence.example/api'), /HTTPS/)

  const requests = []
  let cleared = false
  const publisher = new PresencePublisher({
    fetchImpl: async (endpoint, options) => {
      const request = {
        endpoint: String(endpoint),
        method: options.method,
        payload: options.body ? JSON.parse(options.body) : null
      }
      requests.push(request)
      return options.method === 'GET'
        ? { ok: true, json: async () => ({ presence: [] }) }
        : { ok: true }
    },
    setIntervalImpl: () => ({ unref() {} }),
    clearIntervalImpl: () => { cleared = true },
    now: () => Date.parse('2026-12-15T20:00:00.000Z')
  })

  await publisher.configure({ endpoint: 'https://presence.example/api', username: 'Player' })
  await publisher.setStatus('playing', 'Minecraft 1.21.11')
  assert.equal(requests[0].payload.status, 'online')
  assert.equal(requests[1].payload.status, 'playing')
  assert.equal(requests[1].payload.detail, 'Minecraft 1.21.11')
  assert.equal(requests[1].payload.ttlMs, OFFLINE_TTL_MS)
  assert.equal(requests[1].payload.lastSeen, '2026-12-15T20:00:00.000Z')

  await publisher.sync(['Friend', 'bad nick'])
  const requestedUrl = new URL(requests[2].endpoint)
  assert.deepEqual(requestedUrl.searchParams.getAll('friends'), ['Friend'])

  await publisher.shutdown()
  assert.equal(requests[3].payload.status, 'offline')
  assert.equal(cleared, true)
  console.log('presence publisher lifecycle ok')
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
