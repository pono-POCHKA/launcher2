const assert = require('node:assert')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { Content } = require('./content.cjs')

;(async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'rl-'))
  const inst = { version: '1.21.1', loader: 'fabric' }
  const paths = { instanceDir: (i) => path.join(root, `${i.version}-${i.loader}`) }
  const modrinth = { versionsByHashes: async () => ({}), projects: async () => [] }
  const mods = new Content({ paths, modrinth, kind: 'mods' })

  assert.equal(mods._name('a.jar.disabled'), 'a.jar')
  assert.throws(() => mods._name('a.exe'))
  assert.throws(() => mods._ctx({ version: '1.21.1', loader: 'vanilla' }))

  const dir = path.join(paths.instanceDir(inst), 'mods')
  await fs.mkdir(dir, { recursive: true })
  await fs.writeFile(path.join(dir, 'a.jar'), 'x')
  await fs.writeFile(path.join(dir, 'b.jar.disabled'), 'y')
  let rows = await mods.list(inst)
  assert.deepEqual(rows.map((r) => [r.fileName, r.enabled]), [['a.jar', true], ['b.jar', false]])

  await mods.toggle(inst, 'a.jar', false)
  await mods.toggle(inst, 'b.jar', true)
  rows = await mods.list(inst)
  assert.deepEqual(rows.map((r) => [r.fileName, r.enabled]), [['a.jar', false], ['b.jar', true]])
  await mods.remove(inst, 'a.jar')
  assert.equal((await mods.list(inst)).length, 1)
  console.log('content ok')
})()
