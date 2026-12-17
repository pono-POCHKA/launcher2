'use strict'

const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { isProcessRunning, MinecraftLauncher, watchMinecraftProcess } = require('./minecraft.cjs')

async function main() {
  const launcher = new MinecraftLauncher({
    userDataPath: 'C:\\red-launcher-test',
    getGameDirectory: () => 'C:\\red-launcher-test\\game'
  })

  await assert.rejects(
    launcher.launch({ version: '../invalid', nick: 'Player', ram: 4 }),
    /Некорректная версия/
  )
  await assert.rejects(
    launcher.launch({ version: '1.21.1', nick: 'bad nick', ram: 4 }),
    /Некорректный никнейм/
  )
  await assert.rejects(
    launcher.launch({ version: '1.21.1', nick: 'Player', ram: 1 }),
    /Некорректный объём памяти/
  )
  assert.equal(isProcessRunning({ exitCode: null, signalCode: null, killed: true }), true)
  assert.equal(isProcessRunning({ exitCode: 0, signalCode: null, killed: false }), false)
  assert.equal(isProcessRunning({ exitCode: null, signalCode: 'SIGTERM', killed: true }), false)

  const child = new EventEmitter()
  Object.assign(child, { exitCode: null, signalCode: null, killed: false })
  const states = []
  let cleared = false
  watchMinecraftProcess(child, '1.21.11', (state) => states.push(state), () => { cleared = true })
  child.exitCode = null
  child.signalCode = 'SIGKILL'
  child.emit('exit', null, 'SIGKILL')
  child.emit('close', null, 'SIGKILL')
  assert.deepEqual(states.map((state) => state.status), ['playing', 'online'])
  assert.equal(states[1].signal, 'SIGKILL')
  assert.equal(cleared, true)
  console.log('minecraft launch validation ok')
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
