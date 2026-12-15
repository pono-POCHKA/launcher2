import { useEffect, useState } from 'react'
import Mods from './Mods.jsx'
import Updates from './Updates.jsx'

const api = window.launcher
const TABS = [
  ['play', 'Играть', 'M7 4v16l13-8z'],
  ['mods', 'Моды', 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9'],
  ['settings', 'Настройки', 'M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4'],
  ['profile', 'Профиль', 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 21c0-4 4-6 8-6s8 2 8 6']
]
// настройки переживают перезапуск
function useStored(key, initial) {
  const [value, setValue] = useState(() => {
    try { return JSON.parse(localStorage.getItem(key)) ?? initial } catch { return initial }
  })
  useEffect(() => { localStorage.setItem(key, JSON.stringify(value)) }, [key, value])
  return [value, setValue]
}

const Icon = ({ d }) => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
)

export default function App() {
  const [tab, setTab] = useState('play')
  const [versions, setVersions] = useState({ list: [], offline: false })
  const [version, setVersion] = useStored('version', '')
  const [ram, setRam] = useStored('ram', 4)
  const [maxRam, setMaxRam] = useState(16)
  const [nick, setNick] = useStored('nick', 'Player')
  const [loader, setLoader] = useStored('loader', 'fabric')
  const [progress, setProgress] = useState(null)
  const [args, setArgs] = useState([])
  const [update, setUpdate] = useState(null)
  const nickOk = /^[A-Za-z0-9_]{3,16}$/.test(nick)

  useEffect(() => {
    api.versions().then((v) => {
      setVersions(v)
      setVersion((cur) => (v.list.includes(cur) ? cur : v.list[0]))
    })
    api.totalRam().then((total) => {
      const max = Math.max(2, total - 2) // оставляем память системе
      setMaxRam(max)
      setRam((cur) => Math.min(cur, max))
    })
  }, [])

  useEffect(() => { api.updateInfo().then(setUpdate); api.onUpdate(setUpdate) }, [])

  useEffect(() => { if (version) api.jvmArgs(ram, version).then(setArgs) }, [ram, version])

  // демо-загрузка: здесь позже будут события от @xmcl/installer
  const running = progress !== null && progress < 100
  useEffect(() => {
    if (!running) return
    const t = setInterval(() => setProgress((p) => Math.min(100, p + 2)), 70)
    return () => clearInterval(t)
  }, [running])

  const ramSlider = (
    <label className="block">
      <span className="flex justify-between text-sm text-zinc-400 mb-2">Память для игры <b className="text-white">{ram} ГБ</b></span>
      <input type="range" min="2" max={maxRam} value={ram} onChange={(e) => setRam(+e.target.value)} />
    </label>
  )

  return (
    <div className="h-screen flex flex-col">
      <header className="drag h-10 flex items-center justify-between pl-4 border-b border-white/5">
        <span className="font-display font-bold tracking-wide">RED <span className="text-neon">LAUNCHER</span></span>
        {update && ['downloading', 'downloaded'].includes(update.state) && (
          <div className="no-drag flex items-center gap-3 text-sm">
            {update.state === 'downloading'
              ? <span className="text-zinc-400">Обновление: {update.percent}%</span>
              : <button disabled={running} onClick={api.installUpdate} className="px-3 py-1 rounded-lg bg-red/20 text-neon hover:bg-red/40 disabled:opacity-40">
                  {running ? `Версия ${update.latest} готова, дождитесь конца загрузки` : `Перезапустить и обновить до ${update.latest}`}
                </button>}
          </div>
        )}
        <div className="no-drag flex h-full">
          <button onClick={api.minimize} aria-label="Свернуть" className="w-12 hover:bg-white/10">—</button>
          <button onClick={api.close} aria-label="Закрыть" className="w-12 hover:bg-red">✕</button>
        </div>
      </header>

      <div className="flex flex-1 min-h-0">
        <nav className="w-24 flex flex-col gap-2 p-3 bg-card border-r border-white/5">
          {TABS.map(([id, label, d]) => (
            <button key={id} onClick={() => setTab(id)} aria-current={tab === id}
              className={`flex flex-col items-center gap-1 py-3 rounded-xl text-xs transition ${tab === id ? 'bg-red/15 text-neon shadow-[0_0_20px_rgb(229_9_20/.35)]' : 'text-zinc-500 hover:text-white hover:bg-white/5'}`}>
              <Icon d={d} />{label}
            </button>
          ))}
        </nav>

        <main className="stage flex-1 overflow-y-auto p-8">
          {tab === 'play' && (
            <div className="min-h-full flex flex-col justify-end gap-6">
              <div>
                <h1 className="font-display text-7xl font-bold">{version || '…'}</h1>
                <p className="text-zinc-400 mt-1">Java Edition, игрок {nick}</p>
              </div>
              <div className="glass p-5 grid grid-cols-[1fr_1fr_auto] gap-6 items-end">
                <label className="flex flex-col gap-2 text-sm text-zinc-400">
                  {versions.offline ? 'Версия (нет связи с Mojang)' : 'Версия игры'}
                  <select value={version} onChange={(e) => setVersion(e.target.value)} disabled={running}>
                    {versions.list.map((v) => <option key={v}>{v}</option>)}
                  </select>
                </label>
                {ramSlider}
                <button className="play font-display font-bold text-2xl px-14 py-4 rounded-xl" disabled={running || !version || !nickOk} onClick={() => setProgress(0)}>
                  {running ? 'ЗАГРУЗКА' : 'ИГРАТЬ'}
                </button>
              </div>
              <div>
                <div className="h-2 rounded-full bg-white/10 overflow-hidden" role="progressbar" aria-valuenow={progress ?? 0}>
                  <div className="h-full bg-neon shadow-[0_0_12px_#FF1E27] transition-all" style={{ width: `${progress ?? 0}%` }} />
                </div>
                <p className="text-sm text-zinc-500 mt-2">
                  {!nickOk ? 'Исправьте ник в профиле' : progress === null ? 'Готов к запуску' : running ? `Демо-загрузка: ${progress}%` : 'Демо завершено. Ядро запуска ещё не подключено.'}
                </p>
              </div>
            </div>
          )}

          {tab === 'mods' && <Mods version={version} loader={loader} setLoader={setLoader} />}

          {tab === 'settings' && (
            <div className="max-w-2xl space-y-4">
              <h2 className="font-display text-3xl font-bold">Настройки</h2>
              <div className="glass p-5">{ramSlider}</div>
              <Updates update={update} />
              <div className="glass p-5">
                <p className="text-sm text-zinc-400 mb-2">JVM-аргументы, подбираются автоматически</p>
                <code className="text-sm text-neon break-all select-text">{args.join(' ')}</code>
              </div>
            </div>
          )}

          {tab === 'profile' && (
            <div className="max-w-md space-y-4">
              <h2 className="font-display text-3xl font-bold">Профиль</h2>
              <label className="glass p-5 flex flex-col gap-2 text-sm text-zinc-400">
                Ник для офлайн-режима
                <input type="text" value={nick} maxLength={16} onChange={(e) => setNick(e.target.value)} />
                {!nickOk && <span className="text-neon">От 3 до 16 символов: латиница, цифры и _</span>}
              </label>
              <button disabled className="w-full glass p-4 text-zinc-500">Вход через Microsoft появится позже</button>
            </div>
          )}
        </main>
      </div>
    </div>
  )
}
