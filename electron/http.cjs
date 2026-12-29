'use strict'
const fs = require('node:fs')
const fsp = fs.promises
const path = require('node:path')
const crypto = require('node:crypto')
const { Readable, Transform } = require('node:stream')
const { pipeline } = require('node:stream/promises')

// Modrinth требует уникальный User-Agent с контактом: замените ссылку на свою
const USER_AGENT = `red-launcher/${require('../package.json').version} (+https://github.com/pono-POCHKA/launcher2)`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

class HttpError extends Error {
  constructor(status, url, body) {
    super(`HTTP ${status} (${new URL(url).host})${body ? `: ${String(body).slice(0, 200)}` : ''}`)
    this.status = status
  }
}

/** fetch с таймаутом и повторами (сеть, 429, 5xx) */
async function request(url, { retries = 2, timeout = 30000, ...init } = {}) {
  let lastErr
  for (let i = 0; i <= retries; i++) {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), timeout)
    try {
      const res = await fetch(url, { ...init, headers: { 'User-Agent': USER_AGENT, ...init.headers }, signal: ctrl.signal })
      if ((res.status === 429 || res.status >= 500) && i < retries) {
        await sleep(Math.max((Number(res.headers.get('retry-after')) || 0) * 1000, 800 * (i + 1)))
        continue
      }
      return res
    } catch (e) {
      lastErr = e
      if (i < retries) await sleep(600 * (i + 1))
    } finally {
      clearTimeout(timer)
    }
  }
  throw new Error(`Нет соединения с ${new URL(url).host}: ${lastErr?.message}`)
}

async function getJson(url, init = {}) {
  const res = await request(url, init)
  if (!res.ok) throw new HttpError(res.status, url, await res.text().catch(() => ''))
  const raw = await res.text()
  const text = raw.replace(/^\uFEFF/, '').replace(/^\0+/, '').trim()
  if (!text) throw new Error(`Сервис ${new URL(url).host} вернул пустой ответ`)
  try {
    return JSON.parse(text)
  } catch (error) {
    const preview = text.slice(0, 160).replace(/[\r\n\t\0]/g, ' ')
    throw new Error(`Сервис ${new URL(url).host} вернул некорректный JSON: ${preview || 'пустой ответ'}`)
  }
}

const postJson = (url, body) =>
  getJson(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

async function hashFile(file, algo) {
  const h = crypto.createHash(algo)
  for await (const chunk of fs.createReadStream(file)) h.update(chunk)
  return h.digest('hex')
}

/** Скачивает в .part, сверяет хэш и только потом переименовывает */
async function downloadFile(url, dest, {
  sha1, sha512, maxBytes, expectedBytes, allowedHosts, overwrite = true, onProgress
} = {}) {
  await fsp.mkdir(path.dirname(dest), { recursive: true })
  if (!overwrite) {
    try {
      await fsp.lstat(dest)
      return false
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
  }
  const tmp = dest + '.part'
  const res = await request(url, { timeout: 60000 })
  if (!res.ok) throw new HttpError(res.status, url)
  const finalUrl = new URL(res.url || url)
  if (finalUrl.protocol !== 'https:' || (allowedHosts && !allowedHosts.includes(finalUrl.hostname.toLowerCase()))) {
    throw new Error('Файл перенаправлен на недоверенный адрес')
  }
  const total = Number(res.headers.get('content-length')) || 0
  if (Number.isFinite(maxBytes) && maxBytes >= 0 && total > maxBytes) {
    throw new Error('Загружаемый файл превышает размер из manifest')
  }
  let done = 0
  const counter = new Transform({
    transform(chunk, _e, cb) {
      done += chunk.length
      if (Number.isFinite(maxBytes) && maxBytes >= 0 && done > maxBytes) {
        cb(new Error('Загружаемый файл превышает размер из manifest'))
        return
      }
      onProgress?.(done, total)
      cb(null, chunk)
    }
  })
  try {
    await pipeline(Readable.fromWeb(res.body), counter, fs.createWriteStream(tmp))
    for (const [algo, want] of [['sha1', sha1], ['sha512', sha512]]) {
      if (want && (await hashFile(tmp, algo)).toLowerCase() !== want.toLowerCase()) {
        throw new Error(`Контрольная сумма ${algo} не совпала, файл повреждён`)
      }
    }
    if (Number.isSafeInteger(expectedBytes) && (await fsp.stat(tmp)).size !== expectedBytes) {
      throw new Error('Размер файла не совпадает с manifest')
    }
    if (overwrite) {
      await fsp.rename(tmp, dest)
    } else {
      try {
        await fsp.link(tmp, dest)
      } catch (error) {
        if (error.code === 'EEXIST') {
          await fsp.rm(tmp, { force: true })
          return false
        }
        throw error
      }
      await fsp.rm(tmp, { force: true })
    }
    return true
  } catch (e) {
    await fsp.rm(tmp, { force: true })
    throw e
  }
}

module.exports = { request, getJson, postJson, downloadFile, hashFile, HttpError }
