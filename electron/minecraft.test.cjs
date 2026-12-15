'use strict'

const assert = require('node:assert/strict')
const { MinecraftLauncher } = require('./minecraft.cjs')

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
  console.log('minecraft launch validation ok')
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
