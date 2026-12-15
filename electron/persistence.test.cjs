'use strict'

const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const {
  isPathWithin,
  migrateGameData,
  migrateLegacyDefaultGameData,
  migrateLegacyUserData
} = require('./persistence.cjs')

async function write(root, relative, value) {
  const file = path.join(root, relative)
  await fs.mkdir(path.dirname(file), { recursive: true })
  await fs.writeFile(file, value)
  return file
}

async function main() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'red-launcher-persistence-'))
  try {
    const oldData = path.join(root, 'old-user-data')
    const newData = path.join(root, 'persistent-data')
    const marker = path.join(newData, '.migrations', 'user-data-v1')
    const oldGame = path.join(oldData, 'instances', '1.21.1-fabric')
    const launcherConfig = await write(oldData, 'launcher-config.json', 'old settings')
    const oldOptions = await write(oldGame, 'options.txt', 'old video settings')
    const oldServers = await write(oldGame, 'servers.dat', 'saved servers')
    await write(oldGame, 'config/bibil_aClient/hud.json', 'saved HUD')
    await write(oldGame, 'mods/example.jar', 'mod binary')

    await migrateLegacyUserData(oldData, newData, marker)
    assert.equal(await fs.readFile(path.join(newData, 'launcher-config.json'), 'utf8'), 'old settings')
    assert.equal(await fs.readFile(launcherConfig, 'utf8'), 'old settings', 'migration must copy, not move')

    const stableGame = path.join(newData, 'instances', 'profiles', 'default')
    const existingOptions = await write(stableGame, 'options.txt', 'newer user settings')
    const gameMarker = path.join(newData, '.migrations', 'default-game-data-v1')
    await migrateLegacyDefaultGameData(
      path.join(newData, 'instances'),
      stableGame,
      gameMarker,
      { version: '1.21.1', loader: 'fabric' }
    )
    assert.equal(await fs.readFile(existingOptions, 'utf8'), 'newer user settings')
    assert.equal(await fs.readFile(path.join(stableGame, 'servers.dat'), 'utf8'), 'saved servers')
    assert.equal(await fs.readFile(path.join(stableGame, 'config/bibil_aClient/hud.json'), 'utf8'), 'saved HUD')
    await assert.rejects(fs.access(path.join(stableGame, 'mods/example.jar')), { code: 'ENOENT' })
    assert.equal(await fs.readFile(oldOptions, 'utf8'), 'old video settings')

    await write(oldData, 'launcher-config.json', 'must not replace')
    await migrateLegacyUserData(oldData, newData, marker)
    assert.equal(await fs.readFile(path.join(newData, 'launcher-config.json'), 'utf8'), 'old settings')

    assert.equal(isPathWithin(root, path.join(root, 'child')), true)
    assert.equal(isPathWithin(root, path.dirname(root)), false)

    const externalGame = path.join(root, 'external-game')
    await write(externalGame, 'options.txt', 'first')
    await write(externalGame, 'servers.dat', 'server list')
    await write(externalGame, 'config/mod/settings.json', 'mod config')
    await write(externalGame, 'mods/mod.jar', 'do not migrate')
    const destination = path.join(root, 'migrated-game')
    await write(destination, 'options.txt', 'preserve existing')
    await migrateGameData(externalGame, destination)
    assert.equal(await fs.readFile(path.join(destination, 'options.txt'), 'utf8'), 'preserve existing')
    assert.equal(await fs.readFile(path.join(destination, 'servers.dat'), 'utf8'), 'server list')
    assert.equal(await fs.readFile(path.join(destination, 'config/mod/settings.json'), 'utf8'), 'mod config')
    await assert.rejects(fs.access(path.join(destination, 'mods/mod.jar')), { code: 'ENOENT' })
  } finally {
    await fs.rm(root, { recursive: true, force: true })
  }
  console.log('persistent user data migration ok')
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
