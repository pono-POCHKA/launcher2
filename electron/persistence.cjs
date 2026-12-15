'use strict'

const fs = require('node:fs')
const fsp = fs.promises
const path = require('node:path')

const USER_DATA_ENTRIES = [
  'launcher-config.json',
  'microsoft-accounts.json',
  'instances',
  'minecraft',
  'runtimes',
  'loader-installers',
  'Local Storage',
  'Session Storage'
]

const GAME_DATA_ENTRIES = [
  'options.txt',
  'optionsof.txt',
  'optionsshaders.txt',
  'servers.dat',
  'servers.dat_old',
  'saves',
  'resourcepacks',
  'shaderpacks',
  'screenshots',
  'config',
  'redlauncher',
  'bibil_aClient',
  '.bibil_aClient'
]

async function exists(filePath) {
  try {
    await fsp.lstat(filePath)
    return true
  } catch (error) {
    if (error.code === 'ENOENT') return false
    throw error
  }
}

function isPathWithin(parent, candidate) {
  const relative = path.relative(path.resolve(parent), path.resolve(candidate))
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative))
}

async function copyMissingTree(source, destination, onSkipped = () => {}) {
  const sourceStat = await fsp.lstat(source)
  if (sourceStat.isSymbolicLink()) {
    onSkipped(source)
    return 0
  }

  if (!sourceStat.isDirectory()) {
    await fsp.mkdir(path.dirname(destination), { recursive: true })
    try {
      await fsp.copyFile(source, destination, fs.constants.COPYFILE_EXCL)
      return 1
    } catch (error) {
      if (error.code === 'EEXIST') return 0
      throw error
    }
  }

  if (await exists(destination)) {
    const destinationStat = await fsp.lstat(destination)
    if (!destinationStat.isDirectory() || destinationStat.isSymbolicLink()) {
      throw new Error(`Не удалось безопасно перенести пользовательские данные: ${destination}`)
    }
  } else {
    await fsp.mkdir(destination, { recursive: true })
  }

  let copied = 0
  for (const entry of await fsp.readdir(source, { withFileTypes: true })) {
    const sourcePath = path.join(source, entry.name)
    const destinationPath = path.join(destination, entry.name)
    if (entry.isSymbolicLink()) {
      onSkipped(sourcePath)
      continue
    }
    copied += await copyMissingTree(sourcePath, destinationPath, onSkipped)
  }
  return copied
}

async function copySelectedEntries(source, destination, entries, onSkipped = () => {}) {
  let copied = 0
  for (const name of entries) {
    const sourcePath = path.join(source, name)
    if (await exists(sourcePath)) {
      copied += await copyMissingTree(sourcePath, path.join(destination, name), onSkipped)
    }
  }
  return copied
}

async function writeMigrationMarker(markerPath) {
  await fsp.mkdir(path.dirname(markerPath), { recursive: true })
  try {
    await fsp.writeFile(markerPath, new Date().toISOString(), { encoding: 'utf8', flag: 'wx' })
  } catch (error) {
    if (error.code !== 'EEXIST') throw error
  }
}

async function migrateLegacyUserData(source, destination, markerPath, onSkipped) {
  if (path.resolve(source) === path.resolve(destination)) return false
  if (await exists(markerPath) || !(await exists(source))) return false
  await fsp.mkdir(destination, { recursive: true })
  await copySelectedEntries(source, destination, USER_DATA_ENTRIES, onSkipped)
  await writeMigrationMarker(markerPath)
  return true
}

async function migrateGameData(source, destination, onSkipped) {
  if (path.resolve(source) === path.resolve(destination)) return 0
  await fsp.mkdir(destination, { recursive: true })
  return copySelectedEntries(source, destination, GAME_DATA_ENTRIES, onSkipped)
}

async function migrateLegacyDefaultGameData(instancesDirectory, destination, markerPath, profile, onSkipped) {
  if (await exists(markerPath)) return false
  await fsp.mkdir(instancesDirectory, { recursive: true })
  await fsp.mkdir(destination, { recursive: true })

  const current = path.join(instancesDirectory, `${profile.version}-${profile.loader}`)
  const candidates = (await fsp.readdir(instancesDirectory, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory()
      && /^(.+)-(vanilla|fabric|forge|neoforge|quilt)$/.test(entry.name)
      && /^[\w.+-]{1,64}$/.test(entry.name.replace(/-(vanilla|fabric|forge|neoforge|quilt)$/, '')))
    .map((entry) => path.join(instancesDirectory, entry.name))
    .sort((left, right) => {
      return Number(right === current) - Number(left === current) || left.localeCompare(right)
    })

  for (const source of candidates) {
    if (path.resolve(source) !== path.resolve(destination)) {
      await migrateGameData(source, destination, onSkipped)
    }
  }
  await writeMigrationMarker(markerPath)
  return true
}

module.exports = {
  GAME_DATA_ENTRIES,
  copyMissingTree,
  isPathWithin,
  migrateGameData,
  migrateLegacyDefaultGameData,
  migrateLegacyUserData
}
