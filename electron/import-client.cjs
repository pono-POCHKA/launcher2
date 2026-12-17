'use strict'

const fs = require('node:fs/promises')
const fsNative = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')

const OPTION_FILES = new Set(['options.txt', 'optionsof.txt', 'servers.dat'])
const PROTECTED_RELATIVE = [
  path.join('config', 'bibil_aClient'),
  path.join('config', 'redlauncher'),
  'launcher-profile.json',
  'presets',
  'accounts.json'
]

function isProtectedRelative(relativePath) {
  const normalized = relativePath.split(path.sep).join('/')
  if (normalized.startsWith('config/bibil_aClient/') || normalized === 'config/bibil_aClient') return true
  if (normalized.startsWith('config/redlauncher/') || normalized === 'config/redlauncher') return true
  return PROTECTED_RELATIVE.some((item) => normalized === item.split(path.sep).join('/'))
}

async function pathInfo(filePath) {
  const stat = await fs.stat(filePath).catch(() => null)
  return stat
}

async function walkFiles(directory, relativeRoot = '') {
  const result = []
  const entries = await fs.readdir(directory, { withFileTypes: true }).catch((error) => {
    if (error.code === 'ENOENT' || error.code === 'EACCES') return []
    throw error
  })
  for (const entry of entries) {
    if (entry.isSymbolicLink()) continue
    const absolute = path.join(directory, entry.name)
    const relative = relativeRoot ? path.join(relativeRoot, entry.name) : entry.name
    if (entry.isDirectory()) {
      result.push(...await walkFiles(absolute, relative))
    } else if (entry.isFile()) {
      const stat = await fs.stat(absolute).catch(() => null)
      if (stat) result.push({ absolute, relative, size: stat.size })
    }
  }
  return result
}

async function findGameDirectory(root) {
  const absoluteRoot = path.resolve(root)
  const rootStat = await fs.stat(absoluteRoot).catch(() => null)
  if (!rootStat?.isDirectory()) throw new Error('Выбранный путь не является папкой')

  const directMarkers = ['mods', 'config', 'resourcepacks', 'shaderpacks', 'options.txt', 'servers.dat']
  if (directMarkers.some((name) => fsNative.existsSync(path.join(absoluteRoot, name)))) return absoluteRoot

  for (const candidateName of ['minecraft', '.minecraft', 'instances']) {
    const candidate = path.join(absoluteRoot, candidateName)
    if (fsNative.existsSync(candidate)) {
      if (candidateName === 'instances') {
        const entries = await fs.readdir(candidate, { withFileTypes: true }).catch(() => [])
        for (const entry of entries) {
          if (!entry.isDirectory()) continue
          const instance = path.join(candidate, entry.name)
          if (directMarkers.some((name) => fsNative.existsSync(path.join(instance, name)))) return instance
        }
      } else if (directMarkers.some((name) => fsNative.existsSync(path.join(candidate, name)))) {
        return candidate
      }
    }
  }

  const queue = [{ absolute: absoluteRoot, depth: 0 }]
  while (queue.length) {
    const current = queue.shift()
    if (current.depth >= 3) continue
    const entries = await fs.readdir(current.absolute, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.isSymbolicLink() || ['node_modules', 'release', 'dist', '.git'].includes(entry.name)) continue
      const candidate = path.join(current.absolute, entry.name)
      if (directMarkers.some((name) => fsNative.existsSync(path.join(candidate, name)))) return candidate
      queue.push({ absolute: candidate, depth: current.depth + 1 })
    }
  }
  return absoluteRoot
}

async function categoryFiles(source, category) {
  if (category === 'mods') {
    return (await walkFiles(path.join(source, 'mods')).catch(() => []))
      .filter((file) => file.relative.toLowerCase().endsWith('.jar'))
  }
  if (category === 'config') {
    const files = await walkFiles(path.join(source, 'config')).catch(() => [])
    return files.filter((file) => !isProtectedRelative(path.join('config', file.relative)))
  }
  if (category === 'resourcepacks') return walkFiles(path.join(source, 'resourcepacks')).catch(() => [])
  if (category === 'shaderpacks') return walkFiles(path.join(source, 'shaderpacks')).catch(() => [])
  if (category === 'options') {
    const files = []
    for (const name of ['options.txt', 'optionsof.txt']) {
      const absolute = path.join(source, name)
      const stat = await pathInfo(absolute)
      if (stat?.isFile()) files.push({ absolute, relative: name, size: stat.size })
    }
    return files
  }
  if (category === 'servers') {
    const absolute = path.join(source, 'servers.dat')
    const stat = await pathInfo(absolute)
    return stat?.isFile() ? [{ absolute, relative: 'servers.dat', size: stat.size }] : []
  }
  return []
}

async function scanClient(root) {
  if (typeof root !== 'string' || !root.trim()) throw new Error('Папка для импорта не указана')
  const source = await findGameDirectory(root)
  const categories = {}
  for (const category of ['mods', 'config', 'options', 'servers', 'resourcepacks', 'shaderpacks']) {
    const files = await categoryFiles(source, category)
    categories[category] = {
      count: files.length,
      size: files.reduce((total, file) => total + file.size, 0),
      files
    }
  }

  const modNames = categories.mods.files.map((file) => path.basename(file.relative).toLowerCase())
  const loaderHints = []
  for (const hint of ['fabric', 'forge', 'neoforge', 'quilt']) {
    if (modNames.some((name) => name.includes(hint))) loaderHints.push(hint)
  }
  return {
    source,
    categorySummary: {
      mods: { count: categories.mods.count, size: categories.mods.size },
      configs: { count: categories.config.count + categories.options.count + categories.servers.count, size: categories.config.size + categories.options.size + categories.servers.size },
      resourcepacks: { count: categories.resourcepacks.count, size: categories.resourcepacks.size },
      shaderpacks: { count: categories.shaderpacks.count, size: categories.shaderpacks.size }
    },
    categories: Object.fromEntries(Object.entries(categories).map(([key, value]) => [key, { count: value.count, size: value.size }])),
    loaderHints
  }
}

function uniqueDestination(source) {
  return path.join(source, '.redlauncher-import-backups', `import-${new Date().toISOString().replace(/[:.]/g, '-')}-${crypto.randomBytes(3).toString('hex')}`)
}

async function copyImportFile(sourceFile, targetFile, conflictMode, backupRoot, targetDirectory) {
  if (path.resolve(sourceFile) === path.resolve(targetFile)) return { action: 'skipped' }
  let destinationStat = await fs.lstat(targetFile).catch((error) => error.code === 'ENOENT' ? null : null)
  if (destinationStat?.isSymbolicLink()) throw new Error(`Символическая ссылка в месте назначения защищена: ${targetFile}`)
  if (destinationStat?.isDirectory()) throw new Error(`В месте назначения это папка: ${targetFile}`)
  if (destinationStat) {
    if (conflictMode === 'skip') return { action: 'skipped' }
    if (conflictMode === 'backup') {
      const relative = path.relative(targetDirectory, targetFile)
      const backupFile = path.join(backupRoot, relative)
      await fs.mkdir(path.dirname(backupFile), { recursive: true })
      await fs.copyFile(targetFile, backupFile)
    }
  }

  await fs.mkdir(path.dirname(targetFile), { recursive: true })
  await fs.copyFile(sourceFile, targetFile)
  return { action: destinationStat ? 'replaced' : 'copied' }
}

async function importFromClient({ root, targetDirectory, selections = {}, conflictMode = 'skip', onProgress = () => {} }) {
  if (!root || !path.isAbsolute(root)) throw new Error('Некорректная исходная папка')
  if (!targetDirectory || !path.isAbsolute(targetDirectory)) throw new Error('Некорректная папка профиля')
  const source = await findGameDirectory(root)
  await fs.mkdir(targetDirectory, { recursive: true })

  const selectedCategories = []
  if (selections.mods) selectedCategories.push(['mods', 'mods'])
  if (selections.config) selectedCategories.push(['config', 'config'])
  if (selections.options) selectedCategories.push(['options', ''])
  if (selections.servers) selectedCategories.push(['servers', ''])
  if (selections.resourcepacks) selectedCategories.push(['resourcepacks', 'resourcepacks'])
  if (selections.shaderpacks) selectedCategories.push(['shaderpacks', 'shaderpacks'])

  const jobs = []
  for (const [category, targetSubdirectory] of selectedCategories) {
    const files = await categoryFiles(source, category)
    for (const file of files) {
      if (category === 'mods') jobs.push({ file, category: 'mods', target: path.join(targetDirectory, 'mods', path.basename(file.relative)) })
      else if (category === 'config') jobs.push({ file, category: 'configs', target: path.join(targetDirectory, 'config', file.relative) })
      else if (category === 'options') jobs.push({ file, category: 'configs', target: path.join(targetDirectory, file.relative) })
      else if (category === 'servers') jobs.push({ file, category: 'configs', target: path.join(targetDirectory, file.relative) })
      else jobs.push({ file, category: category === 'resourcepacks' ? 'resourcepacks' : 'shaderpacks', target: path.join(targetDirectory, targetSubdirectory, file.relative) })
    }
  }

  const report = {
    total: jobs.length,
    copied: 0,
    replaced: 0,
    skipped: 0,
    errors: 0,
    mods: 0,
    configs: 0,
    resourcepacks: 0,
    shaderpacks: 0,
    details: []
  }
  const backupRoot = uniqueDestination(targetDirectory)
  let backupCreated = false

  for (let index = 0; index < jobs.length; index++) {
    const job = jobs[index]
    try {
      const targetRelative = path.relative(targetDirectory, job.target)
      if (job.category === 'configs' && isProtectedRelative(targetRelative)) {
        report.skipped++
      } else {
        const result = await copyImportFile(job.file.absolute, job.target, conflictMode, backupRoot, targetDirectory)
        if (result.action === 'skipped') report.skipped++
        else {
          report[result.action === 'replaced' ? 'replaced' : 'copied']++
          if (result.action === 'replaced') backupCreated = true
          report[job.category]++
        }
      }
    } catch (error) {
      report.errors++
      report.details.push({ file: job.file.relative, error: error.code === 'EBUSY' ? 'Файл открыт или занят другим процессом' : (error.message || 'Ошибка доступа') })
    }
    onProgress({ current: index + 1, total: jobs.length, percent: jobs.length ? Math.round(((index + 1) / jobs.length) * 100) : 100 })
  }

  if (!backupCreated) await fs.rm(backupRoot, { recursive: true, force: true }).catch(() => {})
  return report
}

module.exports = { scanClient, importFromClient, findGameDirectory, categoryFiles }
