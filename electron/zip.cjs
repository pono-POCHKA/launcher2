'use strict'

const yauzl = require('yauzl')

const MAX_ENTRY_BYTES = 2 * 1024 * 1024

function readZipEntry(file, wanted) {
  return new Promise((resolve, reject) => {
    yauzl.open(file, { lazyEntries: true, autoClose: true, validateEntrySizes: true, strictFileNames: true }, (openError, zip) => {
      if (openError) return reject(openError)
      let settled = false
      const finish = (error, value) => {
        if (settled) return
        settled = true
        if (error) {
          zip.close()
          reject(error)
        } else {
          zip.close()
          resolve(value)
        }
      }
      zip.on('error', (error) => finish(error))
      zip.on('end', () => finish(null, null))
      zip.on('entry', (entry) => {
        if (entry.fileName !== wanted) {
          zip.readEntry()
          return
        }
        if (entry.uncompressedSize > MAX_ENTRY_BYTES) {
          finish(new Error('ZIP entry is too large to inspect'))
          return
        }
        zip.openReadStream(entry, (streamError, stream) => {
          if (streamError) return finish(streamError)
          const chunks = []
          let size = 0
          stream.on('data', (chunk) => {
            size += chunk.length
            if (size > MAX_ENTRY_BYTES) {
              stream.destroy(new Error('ZIP entry is too large to inspect'))
              return
            }
            chunks.push(chunk)
          })
          stream.once('error', (error) => finish(error))
          stream.once('end', () => finish(null, Buffer.concat(chunks, size).toString('utf8')))
        })
      })
      zip.readEntry()
    })
  })
}

module.exports = { readZipEntry }
