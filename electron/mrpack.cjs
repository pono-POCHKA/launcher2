'use strict'

const fsp = require('node:fs/promises')
const path = require('node:path')
const yauzl = require('yauzl')
const { pipeline } = require('node:stream/promises')
const { createWriteStream } = require('node:fs')
const { downloadFile } = require('./http.cjs')

const MAX_PACK_BYTES = 100 * 1024 * 1024
const MAX_FILE_BYTES = 512 * 1024 * 1024
const MAX_TOTAL_BYTES = 2 * 1024 * 1024 * 1024
const MAX_FILES = 4000
const MAX_MANIFEST_BYTES = 2 * 1024 * 1024

function openZip(filePath) {
  return new Promise((resolve, reject) => {
    yauzl.open(filePath, { lazyEntries: true, autoClose: true, validateEntrySizes: true, strictFileNames: true }, (error, zip) => {
      if (error) reject(error)
      else resolve(zip)
    })
  })
}

function relativePath(value) {
  const raw = String(value || '')
  if (!raw || raw.includes('\0') || raw.includes('\\') || raw.startsWith('/') || /^[a-zA-Z]:/.test(raw)) {
    throw new Error('В Modrinth pack обнаружен небезопасный путь')
  }
  const normalized = path.posix.normalize(raw)
  if (normalized === '.' || normalized === '..' || normalized.startsWith('../')) {
    throw new Error('В Modrinth pack обнаружен выход за пределы папки')
  }
  return normalized
}

function targetPath(root, relative) {
  const base = path.resolve(root)
  const output = path.resolve(base, ...relative.split('/'))
  if (output !== base && !output.startsWith(`${base}${path.sep}`)) {
    throw new Error('Путь Modrinth pack выходит за пределы профиля')
  }
  return output
}

function readEntry(zip, entry, maximum) {
  return new Promise((resolve, reject) => {
    zip.openReadStream(entry, (error, stream) => {
      if (error) return reject(error)
      const chunks = []
      let size = 0
      stream.on('data', (chunk) => {
        size += chunk.length
        if (size > maximum) {
          stream.destroy(new Error('Файл Modrinth pack превышает допустимый размер'))
          return
        }
        chunks.push(chunk)
      })
      stream.once('error', reject)
      stream.once('end', () => resolve(Buffer.concat(chunks, size)))
    })
  })
}

async function inspectPack(filePath) {
  const stats = await fsp.stat(filePath)
  if (!stats.isFile() || stats.size > MAX_PACK_BYTES) throw new Error('Файл .mrpack должен быть меньше 100 MiB')
  const zip = await openZip(filePath)
  return new Promise((resolve, reject) => {
    let entries = 0
    let manifest = null
    const fail = (error) => { zip.close(); reject(error) }
    zip.on('error', fail)
    zip.on('entry', (entry) => {
      entries++
      if (entries > MAX_FILES) return fail(new Error('В архиве слишком много файлов'))
      if (entry.fileName === 'modrinth.index.json') {
        readEntry(zip, entry, MAX_MANIFEST_BYTES).then((buffer) => {
          try {
            manifest = JSON.parse(buffer.toString('utf8').replace(/^\uFEFF/, '').replace(/^\0+/, '').trim())
            zip.readEntry()
          } catch (error) {
            fail(new Error(`Некорректный modrinth.index.json: ${error.message}`))
          }
        }, fail)
      } else {
        zip.readEntry()
      }
    })
    zip.on('end', () => {
      if (!manifest || manifest.formatVersion !== 1 || manifest.game !== 'minecraft') {
        return reject(new Error('Архив не является поддерживаемым Modrinth Modpack'))
      }
      if (!manifest.dependencies?.minecraft || !Array.isArray(manifest.files)) {
        return reject(new Error('В Modrinth pack отсутствуют версии Minecraft или список файлов'))
      }
      const version = String(manifest.dependencies.minecraft)
      if (!/^[\w.+-]{1,64}$/.test(version)) return reject(new Error('Некорректная версия Minecraft в Modrinth pack'))
      for (const file of manifest.files) {
        relativePath(file.path)
        if (!Array.isArray(file.downloads) || !file.hashes || (!file.hashes.sha1 && !file.hashes.sha512)) {
          return reject(new Error(`В Modrinth pack нет проверяемой загрузки для ${file.path}`))
        }
      }
      resolve(manifest)
    })
    zip.readEntry()
  })
}

function packLoader(manifest) {
  const dependencies = manifest.dependencies || {}
  const mapping = [
    ['fabric-loader', 'fabric'],
    ['forge', 'forge'],
    ['neoforge', 'neoforge'],
    ['quilt-loader', 'quilt']
  ].filter(([key]) => dependencies[key])
  if (mapping.length > 1) throw new Error('Modrinth pack требует несколько загрузчиков одновременно')
  return mapping.length
    ? { loader: mapping[0][1], loaderVersion: String(dependencies[mapping[0][0]]) }
    : { loader: 'vanilla', loaderVersion: '' }
}

async function extractOverrides(filePath, gameDirectory, sourcePrefix, remainingBytes, onProgress) {
  const zip = await openZip(filePath)
  let total = 0
  let count = 0
  await new Promise((resolve, reject) => {
    const fail = (error) => { zip.close(); reject(error) }
    zip.on('error', fail)
    zip.on('entry', (entry) => {
      if (!entry.fileName.startsWith(`${sourcePrefix}/`)) {
        zip.readEntry()
        return
      }
      const remainder = entry.fileName.slice(sourcePrefix.length + 1)
      if (!remainder) {
        zip.readEntry()
        return
      }
      try {
        const relative = relativePath(remainder.replace(/\/$/, ''))
        const mode = (entry.externalFileAttributes >>> 16) & 0xf000
        if (mode === 0xa000) {
          return fail(new Error('Символические ссылки запрещены в Modrinth pack'))
        }
        count++
        if (count > MAX_FILES) return fail(new Error('В Modrinth pack слишком много файлов'))
        const output = targetPath(gameDirectory, relative)
        if (entry.fileName.endsWith('/') || mode === 0x4000) {
          fsp.mkdir(output, { recursive: true }).then(() => zip.readEntry(), fail)
          return
        }
        if (entry.uncompressedSize > MAX_FILE_BYTES || total + entry.uncompressedSize > remainingBytes) {
          return fail(new Error('Файлы overrides превышают лимит импорта 2 GiB'))
        }
        total += entry.uncompressedSize
        fsp.mkdir(path.dirname(output), { recursive: true }).then(async () => {
          try {
            await fsp.lstat(output)
            zip.readEntry()
            return
          } catch (error) {
            if (error.code !== 'ENOENT') return fail(error)
          }
          zip.openReadStream(entry, (error, stream) => {
            if (error) return fail(error)
            pipeline(stream, createWriteStream(output, { flags: 'wx' })).then(() => {
              onProgress?.({ phase: 'overrides', completed: count, total: MAX_FILES })
              zip.readEntry()
            }, (streamError) => {
              if (streamError.code === 'EEXIST') {
                zip.readEntry()
              } else {
                fail(streamError)
              }
            })
          })
        }, fail)
      } catch (error) {
        fail(error)
      }
    })
    zip.on('end', resolve)
    zip.readEntry()
  })
  return total
}

async function installMrpack(filePath, profile, gameDirectory, onProgress) {
  const manifest = await inspectPack(filePath)
  const loader = packLoader(manifest)
  if (profile.version !== manifest.dependencies.minecraft || profile.loader !== loader.loader) {
    throw new Error('Версия или загрузчик профиля не совпадает с Modrinth pack')
  }
  await fsp.mkdir(gameDirectory, { recursive: true })
  let totalBytes = await extractOverrides(filePath, gameDirectory, 'overrides', MAX_TOTAL_BYTES, onProgress)
  totalBytes += await extractOverrides(filePath, gameDirectory, 'client-overrides', MAX_TOTAL_BYTES - totalBytes, onProgress)

  const files = manifest.files.filter((file) => file.env?.client !== 'unsupported' && file.env?.client !== 'optional')
  for (const file of files) {
    const declaredSize = Number(file.fileSize)
    if (!Number.isSafeInteger(declaredSize) || declaredSize < 0 || declaredSize > MAX_FILE_BYTES) {
      throw new Error(`Некорректный размер файла в Modrinth pack: ${file.path}`)
    }
    totalBytes += declaredSize
    if (totalBytes > MAX_TOTAL_BYTES) throw new Error('Modrinth pack превышает лимит импорта 2 GiB')
  }
  let completed = 0
  for (const file of files) {
    const destination = targetPath(gameDirectory, relativePath(file.path))
    const downloadUrl = file.downloads.find((value) => {
      try { return new URL(value).protocol === 'https:' } catch { return false }
    })
    if (!downloadUrl) throw new Error(`Нет HTTPS-ссылки для файла ${file.path}`)
    const installed = await downloadFile(downloadUrl, destination, {
      sha1: file.hashes.sha1,
      sha512: file.hashes.sha512,
      maxBytes: file.fileSize,
      expectedBytes: file.fileSize,
      overwrite: false,
      onProgress: (done, size) => onProgress?.({
        phase: 'downloads',
        name: path.basename(destination),
        completed,
        total: files.length,
        done,
        size
      })
    })
    if (installed) completed++
  }
  const loaderInfo = packLoader(manifest)
  return {
    name: String(manifest.name || path.basename(filePath, path.extname(filePath))).slice(0, 48),
    version: manifest.dependencies.minecraft,
    loader: loaderInfo.loader,
    loaderVersion: loaderInfo.loaderVersion,
    installedFiles: files.length
  }
}

module.exports = { inspectPack, packLoader, installMrpack, relativePath }
