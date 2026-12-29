'use strict'

const fs = require('node:fs/promises')
const path = require('node:path')
const crypto = require('node:crypto')

function parseJsonText(raw, label = 'JSON') {
  const text = String(raw ?? '')
    .replace(/^\uFEFF/, '')
    .replace(/^\0+/, '')
    .trim()
  if (!text) throw new Error(`${label} пуст`)
  try {
    return JSON.parse(text)
  } catch (error) {
    const preview = text.slice(0, 80).replace(/[\r\n\t\0]/g, ' ')
    throw new SyntaxError(`Некорректный ${label}: ${preview || 'пустой ответ'}`)
  }
}

async function readJsonFile(filePath, fallback, { label = 'JSON-файл', backup = true } = {}) {
  let raw
  try {
    raw = await fs.readFile(filePath, 'utf8')
  } catch (error) {
    if (error.code === 'ENOENT') return fallback
    throw error
  }

  try {
    return parseJsonText(raw, label)
  } catch (error) {
    if (backup) {
      await fs.mkdir(path.dirname(filePath), { recursive: true }).catch(() => {})
      const backupPath = `${filePath}.corrupt-${process.pid}-${crypto.randomBytes(4).toString('hex')}.bak`
      await fs.copyFile(filePath, backupPath).catch(() => {})
    }
    return fallback
  }
}

module.exports = { parseJsonText, readJsonFile }
