'use strict'

const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { LauncherConfigStore, defaultConfig } = require('./launcher-config.cjs')

async function main() {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'red-launcher-config-'))
  try {
    const filePath = path.join(directory, 'launcher-config.json')
    const store = new LauncherConfigStore(filePath)
    const defaults = await store.read()
    assert.equal(defaults.activeProfileId, 'default')

    const config = defaultConfig()
    config.versionConfigs['1.21.1'] = {
      ram: 6, loader: 'fabric', preset: 'PvP Preset', javaPath: 'C:\\Java\\bin\\java.exe'
    }
    config.serverConfigs['play.example.net'] = {
      preset: 'SkyBlock Preset', ram: 8, javaPath: 'C:\\Java\\bin\\java.exe'
    }
    config.presets.default = 'Performance Preset'
    config.profiles[0].javaPath = 'C:\\Java\\bin\\java.exe'
    await store.save(config)
    const saved = await store.read()
    assert.equal(saved.versionConfigs['1.21.1'].ram, 6)
    assert.equal(saved.serverConfigs['play.example.net'].preset, 'SkyBlock Preset')
    assert.equal(saved.presets.default, 'Performance Preset')

    const importedPath = path.join(directory, 'import.json')
    await fs.writeFile(importedPath, JSON.stringify(saved), 'utf8')
    const imported = await store.importFile(importedPath)
    assert.equal(imported.profiles[0].javaPath, '')
    assert.equal(imported.profiles[0].gameDirectory, '')
    assert.equal('javaPath' in imported.versionConfigs['1.21.1'], false)
    assert.equal('javaPath' in imported.serverConfigs['play.example.net'], false)
    assert.equal(imported.presets.default, 'Performance Preset')

    const corruptPath = path.join(directory, 'corrupt.json')
    await fs.writeFile(corruptPath, '\0\0Unexpected token ??', 'utf8')
    const corruptStore = new LauncherConfigStore(corruptPath)
    const recovered = await corruptStore.read()
    assert.equal(recovered.activeProfileId, 'default')
    const backups = (await fs.readdir(directory)).filter((name) => name.startsWith('corrupt.json.corrupt-'))
    assert.equal(backups.length, 1)

    assert.throws(() => store.save({ ...saved, activeProfileId: 'missing' }), /Активный профиль отсутствует/)
  } finally {
    await fs.rm(directory, { recursive: true, force: true })
  }
  console.log('launcher config persistence ok')
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
