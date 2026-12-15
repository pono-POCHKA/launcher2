'use strict'
const assert = require('node:assert/strict')
const { updaterErrorMessage } = require('./updater-error.cjs')

const releaseError = new Error(
  'Cannot find latest.yml in the latest release artifacts: HttpError: 404\n' +
  'Headers: { "content-type": "text/plain" }\n at createHttpError (electron-updater)'
)
assert.equal(
  updaterErrorMessage(releaseError),
  'В релизе отсутствуют файлы автообновления (latest.yml).'
)
assert.equal(updaterErrorMessage(new Error('Network unavailable\n at request')), 'Network unavailable')
assert.equal(updaterErrorMessage(new Error('x'.repeat(250))).length, 200)
console.log('updater error formatting ok')
