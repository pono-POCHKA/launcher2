'use strict'

function updaterErrorMessage(error) {
  const message = String(error?.message || error || 'Неизвестная ошибка обновления')
  if (/latest\.yml/i.test(message) && /\b404\b/.test(message)) {
    return 'В релизе отсутствуют файлы автообновления (latest.yml).'
  }

  const summary = message.split(/\r?\n/, 1)[0].trim()
  return summary.length > 200 ? `${summary.slice(0, 197)}...` : summary
}

module.exports = { updaterErrorMessage }
