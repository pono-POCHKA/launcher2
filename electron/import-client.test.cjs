'use strict'

const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { scanClient, importFromClient } = require('./import-client.cjs')

async function main() {
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'red-launcher-import-'))
  const source = path.join(temporary, 'source')
  const target = path.join(temporary, 'target')
  await fs.mkdir(path.join(source, 'mods'), { recursive: true })
  await fs.mkdir(path.join(source, 'config'), { recursive: true })
  await fs.mkdir(path.join(source, 'resourcepacks'), { recursive: true })
  await fs.mkdir(path.join(source, 'shaderpacks'), { recursive: true })
  await fs.mkdir(target, { recursive: true })

  await fs.writeFile(path.join(source, 'mods', 'fabric-example.jar'), 'jar')
  await fs.writeFile(path.join(source, 'config', 'example.cfg'), 'source')
  await fs.writeFile(path.join(source, 'options.txt'), 'gamma:1')
  await fs.writeFile(path.join(source, 'servers.dat'), 'servers')
  await fs.writeFile(path.join(source, 'resourcepacks', 'pack.zip'), 'pack')
  await fs.writeFile(path.join(source, 'shaderpacks', 'shader.zip'), 'shader')
  await fs.mkdir(path.join(source, 'config', 'redlauncher'), { recursive: true })
  await fs.writeFile(path.join(source, 'config', 'redlauncher', 'protected.json'), 'do-not-copy')

  const preview = await scanClient(path.join(temporary, 'source'))
  assert.equal(preview.source, source)
  assert.equal(preview.categories.mods.count, 1)
  assert.equal(preview.categories.resourcepacks.count, 1)
  assert.equal(preview.categories.shaderpacks.count, 1)
  assert.equal(preview.categories.options.count, 1)
  assert.equal(preview.categories.servers.count, 1)
  assert.deepEqual(preview.loaderHints, ['fabric'])

  await fs.mkdir(path.join(target, 'config'), { recursive: true })
  await fs.writeFile(path.join(target, 'config', 'example.cfg'), 'target')

  const skipped = await importFromClient({
    root: source,
    targetDirectory: target,
    selections: { mods: true, config: true, options: true, servers: true, resourcepacks: true, shaderpacks: true },
    conflictMode: 'skip'
  })
  assert.equal(skipped.mods, 1)
  assert.equal(skipped.configs, 2)
  assert.equal(skipped.resourcepacks, 1)
  assert.equal(skipped.shaderpacks, 1)
  assert.equal(skipped.skipped, 1)
  assert.equal(await fs.readFile(path.join(target, 'config', 'example.cfg'), 'utf8'), 'target')
  await fs.access(path.join(target, 'config', 'redlauncher')).catch((error) => assert.equal(error.code, 'ENOENT'))

  const replaced = await importFromClient({
    root: source,
    targetDirectory: target,
    selections: { config: true },
    conflictMode: 'backup'
  })
  assert.equal(replaced.replaced, 1)
  assert.equal(await fs.readFile(path.join(target, 'config', 'example.cfg'), 'utf8'), 'source')
  const backupFiles = await fs.readdir(path.join(target, '.redlauncher-import-backups'), { recursive: true })
  assert.equal(backupFiles.some((name) => name.endsWith('example.cfg')), true)

  await fs.rm(temporary, { recursive: true, force: true })
  console.log('external client import scan and copy ok')
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
