'use strict'
// Минимальный читатель ZIP: нужен, чтобы убедиться, что в архиве есть pack.mcmeta
const fsp = require('node:fs/promises')
const zlib = require('node:zlib')
const EOCD = 0x06054b50, CENTRAL = 0x02014b50, LOCAL = 0x04034b50

async function readZipEntry(file, wanted) {
  const buf = await fsp.readFile(file)
  if (buf.length < 4 || buf.readUInt32LE(0) !== LOCAL) throw new Error('Это не ZIP-архив')
  let eocd = -1
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === EOCD) { eocd = i; break }
  }
  if (eocd < 0) throw new Error('Повреждён ZIP-архив')
  let off = buf.readUInt32LE(eocd + 16)
  for (let i = 0, n = buf.readUInt16LE(eocd + 10); i < n; i++) {
    if (off + 46 > buf.length || buf.readUInt32LE(off) !== CENTRAL) break
    const method = buf.readUInt16LE(off + 10), size = buf.readUInt32LE(off + 20)
    const nl = buf.readUInt16LE(off + 28), el = buf.readUInt16LE(off + 30), cl = buf.readUInt16LE(off + 32)
    const lo = buf.readUInt32LE(off + 42)
    if (buf.toString('utf8', off + 46, off + 46 + nl) === wanted) {
      const start = lo + 30 + buf.readUInt16LE(lo + 26) + buf.readUInt16LE(lo + 28)
      const data = buf.subarray(start, start + size)
      if (method === 0) return data.toString('utf8')
      if (method === 8) return zlib.inflateRawSync(data).toString('utf8')
      throw new Error(`Неподдерживаемое сжатие ZIP (${method})`)
    }
    off += 46 + nl + el + cl
  }
  return null
}
module.exports = { readZipEntry }
