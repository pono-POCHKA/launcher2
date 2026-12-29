'use strict'

const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { downloadFile, getJson } = require('./http.cjs')

async function main() {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'red-launcher-download-'))
  const originalFetch = global.fetch
  try {
    global.fetch = async () => new Response('downloaded config', {
      status: 200,
      headers: { 'content-length': '17' }
    })

    const existing = path.join(directory, 'options.txt')
    await fs.writeFile(existing, 'user settings')
    assert.equal(await downloadFile('https://example.test/options.txt', existing, { overwrite: false }), false)
    assert.equal(await fs.readFile(existing, 'utf8'), 'user settings')

    const downloaded = path.join(directory, 'new-file.dat')
    assert.equal(await downloadFile('https://example.test/new-file.dat', downloaded, {
      overwrite: false,
      expectedBytes: 17
    }), true)
    assert.equal(await fs.readFile(downloaded, 'utf8'), 'downloaded config')

    const invalid = path.join(directory, 'bad-size.dat')
    await assert.rejects(
      downloadFile('https://example.test/bad-size.dat', invalid, { expectedBytes: 5, overwrite: false }),
      /Размер файла не совпадает/
    )
    await assert.rejects(fs.access(invalid), { code: 'ENOENT' })

    global.fetch = async () => new Response('\0\0not-json', {
      status: 200,
      headers: { 'content-type': 'text/html' }
    })
    await assert.rejects(
      getJson('https://example.test/bad-json'),
      /вернул некорректный JSON/
    )
  } finally {
    global.fetch = originalFetch
    await fs.rm(directory, { recursive: true, force: true })
  }
  console.log('non-destructive downloads ok')
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
