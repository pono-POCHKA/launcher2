import { useEffect, useState } from 'react'

const api = window.launcher
const PRESETS = ['PvP Preset', 'Survival Preset', 'SkyBlock Preset', 'Performance Preset', 'Custom Preset']
const LOADERS = ['vanilla', 'fabric', 'forge', 'neoforge', 'quilt']
const clean = (error) => String(error?.message || error).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
const makeId = () => `profile-${Date.now().toString(36)}`
const formatBytes = (bytes) => {
  if (!bytes) return '0 Б'
  if (bytes < 1024) return `${bytes} Б`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} КБ`
  return `${(bytes / 1024 / 1024).toFixed(1)} МБ`
}

export default function Profiles({ config, version, loader, ram, javaPath, jvmArgs, onChange, onApply, onImportConfig }) {
  const [name, setName] = useState('')
  const [server, setServer] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const active = config.profiles.find((profile) => profile.id === config.activeProfileId)
  const [importModalOpen, setImportModalOpen] = useState(false)
  const [importSource, setImportSource] = useState(null)
  const [importSelections, setImportSelections] = useState({
    mods: true,
    config: true,
    options: true,
    servers: true,
    resourcepacks: true,
    shaderpacks: true
  })
  const [targetProfileId, setTargetProfileId] = useState(config.activeProfileId)
  const [conflictMode, setConflictMode] = useState('skip')
  const [importProgress, setImportProgress] = useState(null)
  const [importReport, setImportReport] = useState(null)
  const [importBusy, setImportBusy] = useState(false)

  useEffect(() => {
    const remove = api.onImportProgress?.((progress) => setImportProgress(progress))
    return () => remove?.()
  }, [])

  useEffect(() => {
    if (importModalOpen && !config.profiles.some((profile) => profile.id === targetProfileId)) {
      setTargetProfileId(config.activeProfileId)
    }
  }, [config, importModalOpen, targetProfileId])

  const commit = async (next) => {
    setBusy(true)
    setMessage('')
    try {
      await onChange(next)
      setMessage('Профиль сохранён')
    } catch (error) {
      setMessage(clean(error))
    } finally {
      setBusy(false)
    }
  }
  const apply = (profile) => {
    const next = { ...config, activeProfileId: profile.id }
    void commit(next)
    onApply(profile)
  }
  const create = (source = active, directory = '') => {
    if (config.profiles.length >= 100) {
      setMessage('Достигнут лимит в 100 профилей')
      return
    }
    const cleanName = name.trim() || (directory ? 'Импортированная установка' : 'Новый профиль')
    const profile = {
      id: makeId(),
      name: cleanName.slice(0, 48),
      version: source?.version || version,
      loader: source?.loader || loader,
      loaderVersion: '',
      ram: source?.ram || ram,
      javaPath: source?.javaPath || javaPath,
      jvmArgs: source?.jvmArgs || jvmArgs,
      gameDirectory: directory
    }
    const next = { ...config, activeProfileId: profile.id, profiles: [...config.profiles, profile] }
    setName('')
    void commit(next)
    onApply(profile)
  }
  const duplicate = (profile) => {
    const copy = { ...profile, id: makeId(), name: `${profile.name} — копия`.slice(0, 48), gameDirectory: '' }
    commit({ ...config, activeProfileId: copy.id, profiles: [...config.profiles, copy] })
    onApply(copy)
  }
  const remove = (profile) => {
    if (config.profiles.length <= 1) return
    const profiles = config.profiles.filter((item) => item.id !== profile.id)
    const activeProfileId = profile.id === config.activeProfileId ? profiles[0].id : config.activeProfileId
    void commit({ ...config, profiles, activeProfileId })
    if (profile.id === config.activeProfileId) onApply(profiles[0])
  }
  const selectPreset = (preset) => {
    if (!active) return
    void commit({ ...config, presets: { ...config.presets, [active.id]: preset } })
  }
  const saveVersionSettings = () => {
    const key = active?.version || version
    void commit({
      ...config,
      versionConfigs: {
        ...config.versionConfigs,
        [key]: { ram: active?.ram || ram, javaPath: active?.javaPath || javaPath, jvmArgs: active?.jvmArgs || jvmArgs, loader: active?.loader || loader, preset: config.presets[active?.id] || 'Custom Preset' }
      }
    })
  }
  const saveServerSettings = () => {
    const host = server.trim().toLowerCase()
    if (!host) return
    if (host.length > 255 || /[\s/\\]/.test(host)) {
      setMessage('Укажите адрес сервера без протокола и пути')
      return
    }
    void commit({
      ...config,
      serverConfigs: {
        ...config.serverConfigs,
        [host]: {
          preset: config.presets[active?.id] || 'Custom Preset',
          ram: active?.ram || ram,
          loader: active?.loader || loader,
          javaPath: active?.javaPath || javaPath,
          jvmArgs: active?.jvmArgs || jvmArgs
        }
      }
    })
  }
  const importConfig = async () => {
    setBusy(true)
    try {
      const result = await api.importLauncherConfig()
      if (!result.canceled) await onImportConfig(result.config)
    } catch (error) {
      setMessage(clean(error))
    } finally {
      setBusy(false)
    }
  }
  const exportConfig = async () => {
    setBusy(true)
    try {
      const result = await api.exportLauncherConfig()
      if (!result.canceled) setMessage(`Конфигурация сохранена: ${result.path}`)
    } catch (error) {
      setMessage(clean(error))
    } finally {
      setBusy(false)
    }
  }
  const openImportModal = () => {
    setImportSource(null)
    setImportProgress(null)
    setImportReport(null)
    setTargetProfileId(config.activeProfileId)
    setImportModalOpen(true)
  }
  const scanImportSource = async () => {
    setImportBusy(true)
    setImportReport(null)
    setImportProgress(null)
    try {
      const result = await api.scanImportClient()
      if (!result.canceled) setImportSource(result)
    } catch (error) {
      setMessage(clean(error))
    } finally {
      setImportBusy(false)
    }
  }
  const runImport = async () => {
    if (!importSource || !targetProfileId) return
    setImportBusy(true)
    setImportReport(null)
    setImportProgress({ current: 0, total: 0, percent: 0 })
    try {
      const result = await api.importClientFiles({
        source: importSource.source,
        profileId: targetProfileId,
        selections: importSelections,
        conflictMode
      })
      setImportReport(result)
      setImportProgress({ current: result.total, total: result.total, percent: 100 })
    } catch (error) {
      setImportReport({ fatal: clean(error), total: 0, errors: 1, copied: 0, replaced: 0, skipped: 0, mods: 0, configs: 0, resourcepacks: 0, shaderpacks: 0, details: [] })
    } finally {
      setImportBusy(false)
    }
  }
  const importExisting = async () => {
    setBusy(true)
    try {
      const directory = await api.importExistingInstallation()
      if (directory) create(active, directory)
    } catch (error) {
      setMessage(clean(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="max-w-3xl space-y-4">
      <div>
        <p className="section-eyebrow">Версия, загрузчик и настройки профиля</p>
        <h2 className="font-display text-3xl font-bold">Профили</h2>
      </div>
      {message && <p className="glass p-3 text-sm text-zinc-300">{message}</p>}
      <section className="glass p-4 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h3 className="font-semibold">Игровые профили</h3>
          <div className="flex gap-2">
            <button type="button" className="px-3 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-sm" disabled={busy || importBusy} onClick={openImportModal}>Импорт из другого клиента</button>
            <button type="button" className="px-3 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-sm" disabled={busy} onClick={importExisting}>Импортировать установку</button>
            <button type="button" className="px-3 py-2 rounded-lg bg-red/20 text-neon hover:bg-red/30 text-sm" disabled={busy} onClick={() => create()}>Создать</button>
          </div>
        </div>
        <div className="grid gap-2">
          {config.profiles.map((profile) => (
            <div key={profile.id} className={`rounded-xl border p-3 flex flex-wrap items-center gap-3 ${profile.id === config.activeProfileId ? 'border-red/50 bg-red/10' : 'border-white/10 bg-black/10'}`}>
              <button type="button" onClick={() => apply(profile)} className="min-w-0 flex-1 text-left">
                <b className="block truncate">{profile.name}</b>
                <span className="text-xs text-zinc-400">{profile.version} · {profile.loader}{profile.loaderVersion ? ` ${profile.loaderVersion}` : ''}</span>
                {profile.gameDirectory && <span className="block text-xs text-zinc-500 truncate">{profile.gameDirectory}</span>}
              </button>
              <button type="button" className="px-2 py-1 rounded bg-white/10 text-xs" disabled={busy} onClick={() => duplicate(profile)}>Копировать</button>
              <button type="button" className="px-2 py-1 rounded bg-white/10 text-xs text-red-300 disabled:opacity-40" disabled={busy || config.profiles.length <= 1} onClick={() => remove(profile)}>Удалить</button>
            </div>
          ))}
        </div>
        <div className="flex gap-2">
          <input value={name} onChange={(event) => setName(event.target.value)} maxLength={48} placeholder="Имя нового профиля" className="flex-1" />
          <button type="button" className="px-3 rounded-lg bg-white/10 hover:bg-white/20 text-sm" disabled={busy} onClick={() => create()}>Создать профиль</button>
        </div>
        <label className="block text-sm text-zinc-400">
          Пресет профиля
          <select className="block w-full mt-2" value={config.presets[active?.id] || 'Custom Preset'} onChange={(event) => selectPreset(event.target.value)} disabled={!active || busy}>
            {PRESETS.map((preset) => <option key={preset}>{preset}</option>)}
          </select>
        </label>
      </section>

      <section className="glass p-4 space-y-3">
        <h3 className="font-semibold">Конфигурации</h3>
        <p className="text-sm text-zinc-400">Автосохранение в файл настроек. JSON включает профили и параметры по версии/адресу сервера; импорт не запускает Java и удаляет внешние пути из импортированных профилей.</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="px-3 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-sm" disabled={busy} onClick={saveVersionSettings}>Сохранить параметры версии {active?.version || version}</button>
          <button type="button" className="px-3 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-sm" disabled={busy} onClick={importConfig}>Импорт JSON</button>
          <button type="button" className="px-3 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-sm" disabled={busy} onClick={exportConfig}>Экспорт JSON</button>
        </div>
        <div className="flex flex-wrap gap-2">
          <input value={server} onChange={(event) => setServer(event.target.value)} maxLength={255} placeholder="server.example.net" className="flex-1 min-w-48" />
          <button type="button" className="px-3 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-sm" disabled={busy || !server.trim()} onClick={saveServerSettings}>Сохранить пресет сервера</button>
        </div>
        {Object.keys(config.serverConfigs || {}).length > 0 && (
          <p className="text-xs text-zinc-500">Сохранённые адреса: {Object.keys(config.serverConfigs).join(', ')}</p>
        )}
        {Object.keys(config.versionConfigs || {}).length > 0 && (
          <p className="text-xs text-zinc-500">Версионные настройки: {Object.keys(config.versionConfigs).join(', ')}</p>
        )}
      </section>
      {importModalOpen && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget && !importBusy) setImportModalOpen(false)
        }}>
          <section className="modal-card import-client-modal" role="dialog" aria-modal="true">
            <div className="modal-title-row">
              <div>
                <p className="section-eyebrow">Безопасный перенос данных</p>
                <h2 className="section-title">Импорт из другого клиента</h2>
              </div>
              <button type="button" className="modal-close" disabled={importBusy} onClick={() => setImportModalOpen(false)} aria-label="Закрыть">×</button>
            </div>

            <button type="button" className="import-source-button" disabled={importBusy} onClick={scanImportSource}>
              <span>{importSource ? 'Выбрать другую папку' : 'Выбрать папку'}</span>
              {importSource && <small title={importSource.source}>{importSource.source}</small>}
            </button>

            {importSource && (
              <div className="import-preview">
                {[
                  ['mods', 'Моды', 'mods'],
                  ['config', 'Конфиги', 'config'],
                  ['options', 'options.txt / optionsof.txt', 'options'],
                  ['servers', 'Список серверов servers.dat', 'servers'],
                  ['resourcepacks', 'Ресурс-паки', 'resourcepacks'],
                  ['shaderpacks', 'Шейдер-паки', 'shaderpacks']
                ].map(([category, label, key]) => (
                  <label className="import-option" key={category}>
                    <input
                      type="checkbox"
                      checked={Boolean(importSelections[key])}
                      disabled={importBusy}
                      onChange={(event) => setImportSelections((current) => ({ ...current, [key]: event.target.checked }))}
                    />
                    <span>
                      <b>{label}</b>
                      <small>{importSource.categories[category]?.count || 0} · {formatBytes(importSource.categories[category]?.size || 0)}</small>
                    </span>
                  </label>
                ))}

                {importSource.loaderHints.length > 0 && (
                  <p className="import-warning">Обнаружены признаки модов: {importSource.loaderHints.join(', ')}. Совместимость проверяется по имени загрузчика и может потребовать ручной проверки версии Minecraft.</p>
                )}

                <label className="modal-label">
                  Целевой профиль
                  <select value={targetProfileId} disabled={importBusy} onChange={(event) => setTargetProfileId(event.target.value)}>
                    {config.profiles.map((profile) => (
                      <option key={profile.id} value={profile.id}>{profile.name} · {profile.version} · {profile.loader}</option>
                    ))}
                  </select>
                </label>

                <label className="modal-label">
                  Если файл уже существует
                  <select value={conflictMode} disabled={importBusy} onChange={(event) => setConflictMode(event.target.value)}>
                    <option value="skip">Пропускать существующие</option>
                    <option value="backup">Перезаписать с резервной копией</option>
                  </select>
                </label>
              </div>
            )}

            {importProgress && (
              <div className="import-progress">
                <div className="flex justify-between text-xs text-zinc-400">
                  <span>Перенос файлов</span>
                  <span>{importProgress.current}/{importProgress.total || '…'}</span>
                </div>
                <div className="import-progress-track"><i style={{ width: `${importProgress.percent || 0}%` }} /></div>
              </div>
            )}

            {importReport && (
              <div className={`import-report ${importReport.errors ? 'has-errors' : ''}`}>
                {importReport.fatal
                  ? <b>{importReport.fatal}</b>
                  : <><b>Импорт завершён</b><span>Моды: {importReport.mods} · Конфиги: {importReport.configs} · Ресурс-паки: {importReport.resourcepacks} · Шейдеры: {importReport.shaderpacks}</span><span>Скопировано: {importReport.copied} · Заменено: {importReport.replaced} · Пропущено: {importReport.skipped} · Ошибок: {importReport.errors}</span></>}
                {importReport.details?.length > 0 && <small>{importReport.details.slice(0, 3).map((item) => `${item.file}: ${item.error}`).join(' | ')}</small>}
              </div>
            )}

            <button type="button" className="modal-submit" disabled={importBusy || !importSource || !targetProfileId} onClick={runImport}>
              {importBusy ? 'Импортирование…' : 'Импортировать'}
            </button>
          </section>
        </div>
      )}
    </div>
  )
}
