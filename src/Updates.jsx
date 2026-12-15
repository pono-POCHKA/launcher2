import { useState } from 'react'
const api = window.launcher
const LABEL = {
  idle: 'Проверка ещё не выполнялась', checking: 'Проверяем…', 'up-to-date': 'Установлена последняя версия',
  downloading: 'Загружаем обновление', downloaded: 'Обновление готово', error: 'Не удалось проверить', unavailable: 'Недоступно'
}

export default function Updates({ update }) {
  const [busy, setBusy] = useState(false)
  const s = update?.state || 'idle'
  const check = async () => { setBusy(true); try { await api.checkUpdate() } finally { setBusy(false) } }
  return (
    <div className="glass p-5 flex items-center justify-between gap-4">
      <div className="text-sm">
        <b>Версия {update?.version}</b>
        <p className="text-zinc-400">
          {LABEL[s]}{s === 'downloading' ? ` ${update.percent}%` : ''}{update?.latest && s !== 'up-to-date' ? `, ${update.latest}` : ''}
        </p>
        {update?.message && <p className="text-zinc-500">{update.message}</p>}
      </div>
      {s === 'downloaded'
        ? <button onClick={api.installUpdate} className="px-4 py-2 rounded-lg bg-red/20 text-neon hover:bg-red/40">Перезапустить и обновить</button>
        : <button onClick={check} disabled={busy || !update?.supported || s === 'downloading'} className="px-4 py-2 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-40">Проверить</button>}
    </div>
  )
}
