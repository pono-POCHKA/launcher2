import { useCallback, useEffect, useState } from 'react'
const api = window.launcher
const LOADERS = ['vanilla', 'fabric', 'forge', 'neoforge', 'quilt']
const clean = (e) => String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
const Btn = (p) => <button {...p} className={`px-3 py-1.5 rounded-lg text-sm bg-white/10 hover:bg-white/20 disabled:opacity-40 ${p.className || ''}`} />

export default function Mods({ version, loader, setLoader, profileId, gameDirectory, onProfileImported }) {
  const [kind, setKind] = useState('mods')
  const [view, setView] = useState('installed')
  const [items, setItems] = useState([])
  const [hits, setHits] = useState([])
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(null)
  const [msg, setMsg] = useState('')
  const [prog, setProg] = useState(null)
  const inst = { version, loader, profileId, gameDirectory }

  const refresh = useCallback(() => {
    if (version) api.content(kind, 'list', inst).then(setItems).catch((e) => setMsg(clean(e)))
  }, [kind, version, loader])
  useEffect(refresh, [refresh])
  useEffect(() => {
    const removeContentListener = api.onProgress((p) => setProg(p.total ? `${p.name}: ${Math.round((p.done / p.total) * 100)}%` : p.name))
    const removePackListener = api.onModpackProgress((p) => setProg(p.message || `${p.name || p.phase}: ${p.completed || 0}/${p.total || '?'}`))
    return () => {
      removeContentListener?.()
      removePackListener?.()
    }
  }, [])

  // fn возвращает текст для сообщения об успехе
  const run = async (key, fn) => {
    setBusy(key); setMsg('')
    try { setMsg(await fn()) } catch (e) { setMsg(clean(e)) }
    setBusy(null); setProg(null); refresh()
  }
  const search = (e) => {
    e.preventDefault()
    run('search', async () => {
      const projectType = kind === 'mods' ? 'mod' : kind === 'shaders' ? 'shader' : 'resourcepack'
      const r = await api.search({ query, gameVersion: version, loader, projectType })
      setHits(r.hits)
      return r.hits.length ? '' : 'Ничего не найдено для этой версии'
    })
  }
  const preset = (id) => run('preset', async () => {
    const added = await api.preset(inst, id)
    return added.length ? `Пак установлен, новых модов: ${added.length}` : 'Все моды пака уже установлены'
  })
  const have = new Set(items.map((i) => i.projectId))
  const importModpack = () => run('modpack', async () => {
    const result = await api.importModpack()
    if (result.canceled) return ''
    onProfileImported?.(result.config, result.profile)
    return `Профиль «${result.profile.name}» создан, импортировано файлов: ${result.result.installedFiles}`
  })
  const importLocalJar = () => run('local-import', async () => {
    const result = await api.importLocalMod(inst)
    return result.canceled ? '' : `Импортирован локальный JAR: ${result.title}. Зависимости и диапазон версий из его метаданных автоматически не проверяются.`
  })

  return (
    <div className="max-w-3xl space-y-3">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h2 className="font-display text-3xl font-bold">{kind === 'mods' ? 'Моды' : kind === 'shaders' ? 'Шейдеры' : 'Ресурспаки'}</h2>
        <div className="flex gap-2 items-center">
          <label className="text-xs text-zinc-500">Загрузчик
            <select value={loader} onChange={(e) => setLoader(e.target.value)} aria-label="Загрузчик">
            {LOADERS.map((l) => <option key={l}>{l}</option>)}
            </select>
          </label>
          <Btn onClick={() => api.openFolder(inst, kind).catch((e) => setMsg(clean(e)))}>Открыть папку</Btn>
        </div>
      </div>
      <p className="text-zinc-500 text-sm">Папка игры: {version}-{loader}</p>

      <div className="flex gap-2 flex-wrap">
        {[['mods', 'Моды'], ['resourcepacks', 'Ресурспаки'], ['shaders', 'Шейдеры']].map(([k, t]) => (
          <Btn key={k} onClick={() => { setKind(k); setHits([]) }} className={kind === k ? '!bg-red/30 text-neon' : ''}>{t}</Btn>
        ))}
        <span className="w-px bg-white/10" />
        {[['installed', 'Установлено'], ['search', 'Поиск']].map(([v, t]) => (
          <Btn key={v} onClick={() => setView(v)} className={view === v ? '!bg-red/30 text-neon' : ''}>{t}</Btn>
        ))}
      </div>

      {kind === 'mods' && version === '26.4' && (
        <p className="glass p-3 text-sm text-amber-300">В 26.4 по умолчанию Vulkan. Для шейдеров Iris выберите в настройках графики «Prefer OpenGL».</p>
      )}
      {msg && <p className="glass p-3 text-sm">{msg}</p>}
      {busy && <p className="text-sm text-zinc-400">Работаем… {prog}</p>}

      {view === 'installed' && (
        <>
          {kind === 'mods' && (
            <div className="flex gap-2 flex-wrap">
              <Btn disabled={!!busy} onClick={() => preset('performance')}>Performance Pack · 8 модов</Btn>
              <Btn disabled={!!busy} onClick={() => preset('shaders')}>Оптимизация + шейдеры (Iris)</Btn>
              <Btn disabled={!!busy || loader === 'vanilla'} onClick={importLocalJar}>Импортировать JAR</Btn>
              <Btn disabled={!!busy} onClick={importModpack}>Импортировать .mrpack</Btn>
            </div>
          )}
          {!items.length && <p className="text-zinc-500">Пока пусто. Откройте «Поиск» или поставьте готовую сборку.</p>}
          {items.map((it) => (
            <div key={it.fileName} className="glass p-3 flex items-center gap-3">
              {it.icon ? <img src={it.icon} alt="" className="w-10 h-10 rounded-lg" /> : <div className="w-10 h-10 rounded-lg bg-white/10" />}
              <div className="flex-1 min-w-0">
                <b className="block truncate">{it.title}</b>
                <p className="text-xs text-zinc-500 truncate">{it.fileName}{it.versionNumber ? `, ${it.versionNumber}` : ''}</p>
              </div>
              <button role="switch" aria-checked={it.enabled} aria-label={it.title} disabled={!!busy}
                onClick={() => run(it.fileName, async () => { await api.content(kind, 'toggle', inst, it.fileName, !it.enabled); return '' })}
                className={`w-12 h-6 rounded-full p-1 transition ${it.enabled ? 'bg-neon shadow-[0_0_12px_#FF1E27]' : 'bg-white/10'}`}>
                <span className={`block w-4 h-4 rounded-full bg-white transition ${it.enabled ? 'translate-x-6' : ''}`} />
              </button>
              <Btn disabled={!!busy} onClick={() => run(it.fileName, async () => { await api.content(kind, 'remove', inst, it.fileName); return 'Удалено' })}>Удалить</Btn>
            </div>
          ))}
          {items.some((i) => i.projectId) && (
            <Btn disabled={!!busy} onClick={() => run('upd', async () => {
              const list = await api.content(kind, 'checkUpdates', inst)
              for (const u of list) await api.content(kind, 'update', inst, u.fileName)
              return list.length ? `Обновлено: ${list.length}` : 'Всё актуально'
            })}>Обновить всё</Btn>
          )}
        </>
      )}

      {view === 'search' && (
        <>
          <form onSubmit={search} className="flex gap-2">
            <input type="text" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Название" className="flex-1" />
            <Btn type="submit" disabled={!!busy}>Найти</Btn>
          </form>
          {hits.map((h) => (
            <div key={h.id} className="glass p-3 flex items-center gap-3">
              {h.iconUrl ? <img src={h.iconUrl} alt="" className="w-10 h-10 rounded-lg" /> : <div className="w-10 h-10 rounded-lg bg-white/10" />}
              <div className="flex-1 min-w-0">
                <b className="block truncate">{h.title}</b>
                <p className="text-xs text-zinc-500 truncate">{h.description}</p>
              </div>
              <Btn disabled={!!busy || have.has(h.id)}
                onClick={() => run(h.id, async () => { await api.content(kind, 'install', inst, h.id); return `Установлено: ${h.title}` })}>
                {have.has(h.id) ? 'Установлено' : 'Установить'}
              </Btn>
            </div>
          ))}
        </>
      )}
    </div>
  )
}
