'use strict'

const assert = require('node:assert/strict')
const { packLoader, relativePath } = require('./mrpack.cjs')

assert.deepEqual(
  packLoader({ dependencies: { minecraft: '1.21.1', 'fabric-loader': '0.16.0' } }),
  { loader: 'fabric', loaderVersion: '0.16.0' }
)
assert.deepEqual(
  packLoader({ dependencies: { minecraft: '1.21.1', neoforge: '21.1.1' } }),
  { loader: 'neoforge', loaderVersion: '21.1.1' }
)
assert.throws(
  () => packLoader({ dependencies: { 'fabric-loader': '0.16.0', forge: '1.0' } }),
  /несколько загрузчиков/
)
assert.equal(relativePath('mods/example.jar'), 'mods/example.jar')
assert.throws(() => relativePath('../outside.jar'), /выход за пределы/)
assert.throws(() => relativePath('mods\\outside.jar'), /небезопасный путь/)
assert.throws(() => relativePath('C:/outside.jar'), /небезопасный путь/)

console.log('Modrinth pack validation ok')
