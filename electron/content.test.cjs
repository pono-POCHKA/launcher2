const assert = require('node:assert')
const crypto = require('node:crypto')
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

  let downloads = 0
  const projectVersions = new Map([
    ['alpha', [{
      id: 'alpha-version',
      project_id: 'alpha',
      version_number: '1',
      game_versions: ['1.21.1'],
      loaders: ['fabric'],
      dependencies: [{ dependency_type: 'incompatible', project_id: 'beta' }]
    }]],
    ['beta', [{
      id: 'beta-version',
      project_id: 'beta',
      version_number: '1',
      game_versions: ['1.21.1'],
      loaders: ['fabric'],
      dependencies: []
    }]],
    ['wrong-game', [{
      id: 'wrong-game-version',
      project_id: 'wrong-game',
      version_number: '1',
      game_versions: ['1.20.1'],
      loaders: ['fabric'],
      dependencies: []
    }]],
    ['dependent', [{
      id: 'dependent-version',
      project_id: 'dependent',
      version_number: '1',
      game_versions: ['1.21.1'],
      loaders: ['fabric'],
      dependencies: [{ dependency_type: 'required', project_id: 'wrong-game', version_id: 'wrong-game-version' }]
    }]],
    ['gamma', [{
      id: 'gamma-version',
      project_id: 'gamma',
      version_number: '1',
      game_versions: ['1.21.1'],
      loaders: ['fabric'],
      dependencies: [{ dependency_type: 'required', project_id: 'delta' }]
    }]],
    ['delta', [{
      id: 'delta-version',
      project_id: 'delta',
      version_number: '1',
      game_versions: ['1.21.1'],
      loaders: ['fabric'],
      dependencies: []
    }]],
    ['epsilon', [{
      id: 'epsilon-version',
      project_id: 'epsilon',
      version_number: '1',
      game_versions: ['1.21.1'],
      loaders: ['fabric'],
      dependencies: [{ dependency_type: 'required', project_id: 'delta' }]
    }]]
  ])
  const verifiedModrinth = {
    versionsByHashes: async () => ({}),
    projects: async (ids) => ids.map((id) => ({ id, title: id })),
    project: async (slug) => ({ id: slug, title: slug, projectType: 'mod' }),
    projectVersions: async (id) => projectVersions.get(id) || [],
    getVersion: async (id) => {
      for (const versions of projectVersions.values()) {
        const found = versions.find((version) => version.id === id)
        if (found) return found
      }
      throw new Error(`Unknown version ${id}`)
    }
  }
  const checkedMods = new Content({ paths, modrinth: verifiedModrinth, kind: 'mods' })
  checkedMods._download = async (_instance, version) => {
    downloads++
    const data = Buffer.from(`test-jar-${version.id}`)
    const base = `${version.id}.jar`
    await fs.writeFile(path.join(checkedMods._dir(inst), base), data)
    return {
      base,
      meta: {
        projectId: version.project_id,
        versionId: version.id,
        title: version.name || version.project_id,
        sha1: crypto.createHash('sha1').update(data).digest('hex'),
        size: data.length
      }
    }
  }

  await assert.rejects(checkedMods.installPack(inst, ['alpha', 'beta']), /Конфликт модов/)
  assert.equal(downloads, 0, 'conflicting packs must be rejected before downloading')
  await assert.rejects(checkedMods.installPack(inst, ['wrong-game']), /не совместима/)
  assert.equal(downloads, 0, 'incompatible versions must be rejected before downloading')
  await assert.rejects(checkedMods.installPack(inst, ['dependent']), /не совместима/)
  assert.equal(downloads, 0, 'incompatible required dependencies must be rejected before downloading')
  const quiltMods = new Content({
    paths,
    modrinth: verifiedModrinth,
    kind: 'mods'
  })
  quiltMods._download = checkedMods._download
  await assert.rejects(quiltMods.installPack({ ...inst, loader: 'quilt' }, ['alpha']), /не совместима/)
  assert.equal(downloads, 0, 'Quilt support must be confirmed by compatible version metadata')
  assert.deepEqual(await checkedMods.installPack(inst, ['gamma']), ['gamma', 'delta'])
  assert.equal(downloads, 2, 'required dependencies must be included in the performance pack')
  assert.deepEqual(await checkedMods.installPack(inst, ['gamma']), [], 'pack installation must be idempotent')
  assert.equal(downloads, 2)
  await checkedMods.toggle(inst, 'delta-version.jar', false)
  assert.deepEqual(await checkedMods.installPack(inst, ['epsilon']), ['epsilon'])
  const installed = await checkedMods.list(inst)
  assert.equal(installed.find((item) => item.fileName === 'delta-version.jar').enabled, true,
    'required disabled dependencies must be enabled before installing dependents')
  assert.equal(downloads, 3)

  console.log('content ok')
})()
