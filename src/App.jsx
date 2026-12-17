import { useEffect, useRef, useState } from 'react'
import Mods from './Mods.jsx'
import Profiles from './Profiles.jsx'
import Updates from './Updates.jsx'
import { createPresenceService, isAllowedPresenceEndpoint } from './presenceService.mjs'
import brandMark from './assets/brand-mark.svg'
import heroWorld from './assets/voxel-hero.svg'
import newsUpdate from './assets/news-update.svg'
import avatarBuilder from './assets/avatar-builder.svg'
import avatarWanderer from './assets/avatar-wanderer.svg'
import avatarSentinel from './assets/avatar-sentinel.svg'

const api = window.launcher
const TABS = [
  ['play', 'Играть', 'M7 4v16l13-8z'],
  ['mods', 'Моды', 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9'],
  ['profiles', 'Профили', 'M4 5h16v14H4zM8 9h8M8 13h5'],
  ['performance', 'FPS', 'M4 19V5m0 14h16M8 15l3-4 3 2 5-7'],
  ['settings', 'Настройки', 'M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4'],
  ['profile', 'Профиль', 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 21c0-4 4-6 8-6s8 2 8 6']
]
// настройки переживают перезапуск
function useStored(key, initial, normalize = (value) => value) {
  const [value, setValue] = useState(() => {
    try { return normalize(JSON.parse(localStorage.getItem(key)) ?? initial) } catch { return normalize(initial) }
  })
  useEffect(() => { localStorage.setItem(key, JSON.stringify(value)) }, [key, value])
  return [value, setValue]
}

const normalizeFriends = (value) => Array.isArray(value)
  ? value.filter((friend) => friend && typeof friend.id === 'string' && typeof friend.nick === 'string')
    .map((friend) => ({ ...friend, status: 'offline', detail: '', lastSeen: null }))
  : []

const startMicrosoftLogin = async () => {
  setAuthBusy(true)
  setAuthStatus('')
  try {
    const flow = await api.microsoftLogin(microsoftClientId)
    setDeviceLogin(flow)
    setAuthStatus('Подтвердите вход в Microsoft в открывшемся окне')
  } catch (error) {
    setAuthStatus(String(error?.message || error))
  } finally {
    setAuthBusy(false)
  }
}
const cancelMicrosoftLogin = async () => {
  try {
    await api.cancelMicrosoftLogin()
    setDeviceLogin(null)
    setAuthStatus('Вход отменён')
  } catch (error) {
    setAuthStatus(String(error?.message || error))
  }
}

const Icon = ({ d }) => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
)

const friendAvatarPool = [avatarBuilder, avatarWanderer, avatarSentinel]
const defaultFriendAvatars = {
  'friend-steve': avatarBuilder,
  'friend-alex': avatarWanderer,
  'friend-minecrafter': avatarSentinel
}
const friendAvatarFor = (friend) => {
  if (defaultFriendAvatars[friend.id]) return defaultFriendAvatars[friend.id]
  const hash = Array.from(friend.nick.toLowerCase()).reduce((value, char) => (value * 31 + char.charCodeAt(0)) >>> 0, 7)
  return friendAvatarPool[hash % friendAvatarPool.length]
}

export default function App() {
  const [tab, setTab] = useState('play')
  const [versions, setVersions] = useState({ list: [], offline: false })
  const [version, setVersion] = useStored('version', '')
  const [ram, setRam] = useStored('ram', 4)
  const [maxRam, setMaxRam] = useState(16)
  const [nick, setNick] = useStored('nick', 'Player')
  const [accounts, setAccounts] = useStored('launcher.accounts', [{ id: 'default-player', nick: 'Player' }])
  const [activeAccountId, setActiveAccountId] = useStored('launcher.activeAccount', 'default-player')
  const [microsoftClientId, setMicrosoftClientId] = useStored('launcher.microsoftClientId', '')
  const [presenceEndpoint, setPresenceEndpoint] = useStored('launcher.presenceEndpoint', '')
  const [presenceEndpointDraft, setPresenceEndpointDraft] = useState(presenceEndpoint)
  const [presenceError, setPresenceError] = useState('')
  const [presenceConnected, setPresenceConnected] = useState(false)
  const [authStatus, setAuthStatus] = useState('')
  const [deviceLogin, setDeviceLogin] = useState(null)
  const [authBusy, setAuthBusy] = useState(false)
  const [friends, setFriends] = useStored('launcher.friends', [
    { id: 'friend-steve', nick: 'Steve', status: 'offline' },
    { id: 'friend-alex', nick: 'Alex', status: 'offline' },
    { id: 'friend-minecrafter', nick: 'MineCrafter', status: 'offline' }
  ], normalizeFriends)
  const [accountMenuOpen, setAccountMenuOpen] = useState(false)
  const [accountModalOpen, setAccountModalOpen] = useState(false)
  const [accountName, setAccountName] = useState('')
  const [friendModalOpen, setFriendModalOpen] = useState(false)
  const [friendName, setFriendName] = useState('')
  const [loader, setLoader] = useStored('loader', 'fabric')
  const [launcherConfig, setLauncherConfig] = useState(null)
  const [configError, setConfigError] = useState('')
  const [javaPath, setJavaPath] = useStored('launcher.javaPath', '')
  const [customJvmArgs, setCustomJvmArgs] = useStored('launcher.jvmArgs', '')
  const [gameDirectory, setGameDirectory] = useStored('launcher.gameDirectory', '')
  const [verifyStatus, setVerifyStatus] = useState('')
  const [progress, setProgress] = useState(null)
  const [launchStatus, setLaunchStatus] = useState('')
  const [launchState, setLaunchState] = useState('idle')
  const [args, setArgs] = useState([])
  const [hardwareInfo, setHardwareInfo] = useState(null)
  const [hardwareError, setHardwareError] = useState('')
  const [hardwareLoading, setHardwareLoading] = useState(false)
  const [update, setUpdate] = useState(null)
  const configWritesRef = useRef(Promise.resolve())
  const configWriteRevisionRef = useRef(0)
  const appliedVersionConfigRef = useRef('')
  const nickOk = /^[A-Za-z0-9_]{3,16}$/.test(nick)
  const activeAccount = accounts.find((account) => account.id === activeAccountId) || accounts[0]
  const activeNick = activeAccount?.nick || nick
  const activeProfile = launcherConfig?.profiles?.find((profile) => profile.id === launcherConfig.activeProfileId)
  const onlineFriends = friends.filter((friend) => friend.status === 'online' || friend.status === 'playing').length
  const friendNamesKey = friends.map((friend) => friend.nick).join('\u0000')
  const presenceRef = useRef(null)
  const friendNamesRef = useRef([])
  friendNamesRef.current = friendNamesKey ? friendNamesKey.split('\u0000') : []
  const busy = launchState !== 'idle'

  const persistConfig = async (next) => {
    setLauncherConfig(next)
    setConfigError('')
    const revision = ++configWriteRevisionRef.current
    try {
      const write = configWritesRef.current.catch(() => {}).then(() => api.saveLauncherConfig(next))
      configWritesRef.current = write
      const saved = await write
      if (revision === configWriteRevisionRef.current) setLauncherConfig(saved)
      return saved
    } catch (error) {
      if (revision === configWriteRevisionRef.current) setConfigError(String(error?.message || error))
      throw error
    }
  }
  const updateActiveProfile = (patch) => {
    if (!launcherConfig || !activeProfile) return
    const next = {
      ...launcherConfig,
      profiles: launcherConfig.profiles.map((profile) =>
        profile.id === activeProfile.id ? { ...profile, ...patch } : profile
      )
    }
    setLauncherConfig(next)
    setConfigError('')
    const revision = ++configWriteRevisionRef.current
    const write = configWritesRef.current.catch(() => {}).then(() => api.saveLauncherConfig(next))
    configWritesRef.current = write
    write.then((saved) => {
      if (revision !== configWriteRevisionRef.current) return
      setLauncherConfig(saved)
      if (Object.hasOwn(patch, 'gameDirectory')) {
        const savedProfile = saved.profiles.find((profile) => profile.id === activeProfile.id)
        if (savedProfile) setGameDirectory(savedProfile.gameDirectory || '')
      }
    }).catch((error) => {
      if (revision === configWriteRevisionRef.current) setConfigError(String(error?.message || error))
    })
  }
  const changeVersion = (value) => {
    setVersion(value)
    updateActiveProfile({ version: value, loaderVersion: '' })
  }
  const changeLoader = (value) => {
    setLoader(value)
    updateActiveProfile({ loader: value, loaderVersion: '' })
  }
  const changeRam = (value) => {
    setRam(value)
    updateActiveProfile({ ram: value })
  }
  const changeJavaPath = (value) => {
    setJavaPath(value)
    updateActiveProfile({ javaPath: value })
  }
  const changeJvmArgs = (value) => {
    setCustomJvmArgs(value)
    updateActiveProfile({ jvmArgs: value })
  }
  const changeGameDirectory = (value) => {
    setGameDirectory(value)
    updateActiveProfile({ gameDirectory: value })
  }
  const chooseJava = async () => {
    try {
      const selected = await api.chooseJavaPath()
      if (selected) changeJavaPath(selected)
    } catch (error) {
      setConfigError(String(error?.message || error))
    }
  }
  const chooseGameDirectory = async () => {
    try {
      const selected = await api.chooseGameDirectory()
      if (selected) changeGameDirectory(selected)
    } catch (error) {
      setConfigError(String(error?.message || error))
    }
  }
  const openDiagnostics = async (kind) => {
    try {
      await api.openDiagnostics({ version, loader, profileId: activeProfile?.id }, kind)
    } catch (error) {
      setConfigError(String(error?.message || error))
    }
  }
  const verifyClientJar = async () => {
    setVerifyStatus('Проверяем SHA-1 клиентского JAR…')
    try {
      const result = await api.verifyMinecraftFiles({ version, loader, profileId: activeProfile?.id })
      setVerifyStatus(result.status)
    } catch (error) {
      setVerifyStatus(String(error?.message || error))
    }
  }
  const importConfig = async (config) => {
    await persistConfig(config)
    const profile = config.profiles.find((item) => item.id === config.activeProfileId)
    if (profile) applyProfile(profile)
  }
  const onProfileImported = (config, profile) => {
    setLauncherConfig(config)
    applyProfile(profile)
  }
  const applyProfile = (profile) => {
    setVersion(profile.version)
    setLoader(profile.loader)
    setRam(profile.ram)
    setJavaPath(profile.javaPath || '')
    setCustomJvmArgs(profile.jvmArgs || '')
    setGameDirectory(profile.gameDirectory || '')
    setNick(activeAccount?.nick || nick)
  }

  useEffect(() => {
    let active = true
    api.getLauncherConfig().then((config) => {
      if (!active) return
      setLauncherConfig(config)
      const profile = config.profiles.find((item) => item.id === config.activeProfileId)
      if (profile) applyProfile(profile)
    }).catch((error) => {
      if (active) setConfigError(String(error?.message || error))
    })
    return () => { active = false }
  }, [])

  useEffect(() => {
    let active = true
    api.microsoftAccounts().then((remoteAccounts) => {
      if (!active) return
      setAccounts((current) => [
        ...current.filter((account) => account.type !== 'microsoft'),
        ...remoteAccounts.map((account) => ({
          id: account.id,
          microsoftId: account.id,
          nick: account.name,
          type: 'microsoft',
          uuid: account.uuid,
          skins: account.skins,
          capes: account.capes
        }))
      ])
    }).catch((error) => {
      if (active) setAuthStatus(String(error?.message || error))
    })
    const removeAuthListener = api.onMicrosoftAuth((state) => {
      if (state.state === 'error') {
        setAuthStatus(state.message)
        setDeviceLogin(null)
        return
      }
      if (state.account) {
        const account = {
          id: state.account.id,
          microsoftId: state.account.id,
          nick: state.account.name,
          type: 'microsoft',
          uuid: state.account.uuid,
          skins: state.account.skins,
          capes: state.account.capes
        }
        setAccounts((current) => [
          ...current.filter((item) => item.id !== account.id && item.type !== 'microsoft'),
          ...current.filter((item) => item.id !== account.id && item.type === 'microsoft'),
          account
        ])
        setActiveAccountId(account.id)
        setNick(account.nick)
        setDeviceLogin(null)
        setAuthStatus(state.state === 'signed-in' ? 'Microsoft-аккаунт подключён' : 'Токен Minecraft обновлён')
      } else if (state.state === 'waiting') {
        setAuthStatus(state.message)
      }
    })
    return () => {
      active = false
      removeAuthListener?.()
    }
  }, [])

  useEffect(() => {
    if (!accounts.length) {
      setAccounts([{ id: 'default-player', nick: 'Player' }])
      setActiveAccountId('default-player')
      setNick('Player')
      return
    }
    if (!accounts.some((account) => account.id === activeAccountId)) {
      setActiveAccountId(accounts[0].id)
      setNick(accounts[0].nick)
    }
  }, [accounts, activeAccountId])

  useEffect(() => {
    const closeMenu = () => setAccountMenuOpen(false)
    window.addEventListener('resize', closeMenu)
    return () => window.removeEventListener('resize', closeMenu)
  }, [])

  useEffect(() => {
    if (!activeNick) return
    setFriends((current) => {
      const next = current.map((friend) => ({ ...friend, status: 'offline', detail: '', lastSeen: null }))
      const unchanged = current.every((friend, index) =>
        friend.status === next[index].status && friend.detail === next[index].detail && friend.lastSeen === next[index].lastSeen
      )
      return unchanged ? current : next
    })
    const service = createPresenceService({
      endpoint: presenceEndpoint,
      requestImpl: (friendNames) => api.syncPresence(friendNames),
      onStatuses: (presence) => {
        const byNick = new Map(presence.map((item) => [item.nick.toLowerCase(), item]))
        setFriends((current) => current.map((friend) => {
          const remote = byNick.get(friend.nick.toLowerCase())
          if (!remote || (
            friend.status === remote.status
            && friend.detail === remote.detail
            && friend.lastSeen === remote.lastSeen
          )) return friend
          return { ...friend, status: remote.status, detail: remote.detail, lastSeen: remote.lastSeen }
        }))
      },
      onConnectionChange: setPresenceConnected
    })
    presenceRef.current = service
    let active = true
    const removePresenceConnection = api.onPresenceConnection?.(setPresenceConnected)
    api.configurePresence({ endpoint: presenceEndpoint, username: activeNick })
      .then(() => {
        if (active) service.start(friendNamesRef.current)
      })
      .catch(() => setPresenceConnected(false))
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') void service.sync(friendNamesRef.current)
    }
    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => {
      active = false
      removePresenceConnection?.()
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      service.stop()
      if (presenceRef.current === service) presenceRef.current = null
    }
  }, [activeNick, presenceEndpoint])

  useEffect(() => {
    if (!presenceRef.current) return
    const friendNames = friendNamesKey ? friendNamesKey.split('\u0000') : []
    void presenceRef.current.sync(friendNames)
  }, [friendNamesKey])

  useEffect(() => {
    const removeProgressListener = api.onLaunchProgress?.((state) => {
      setProgress(state.percent)
      setLaunchStatus(state.message)
    })
    const removeGameStateListener = api.onGameState?.((state) => {
      const playing = state.status === 'playing'
      setLaunchState(playing ? 'playing' : 'idle')
      setProgress(playing ? 100 : null)
      setLaunchStatus(playing ? `Minecraft ${state.version} запущен` : (state.error || 'Готов к запуску'))
    })
    return () => {
      removeProgressListener?.()
      removeGameStateListener?.()
    }
  }, [])

  useEffect(() => {
    api.versions().then((v) => {
      setVersions(v)
      setVersion((current) => v.list.includes(current) ? current : (current || v.list[0] || ''))
    })
    api.totalRam().then((total) => {
      const max = Math.max(2, total - 2) // оставляем память системе
      setMaxRam(max)
      if (ram > max) changeRam(max)
    })
  }, [])

  useEffect(() => {
    if (!activeProfile || !versions.list.length || versions.list.includes(version)) return
    changeVersion(versions.list[0])
  }, [activeProfile?.id, versions.list, version])

  useEffect(() => {
    if (!activeProfile || !launcherConfig || !version) return
    const key = `${activeProfile.id}:${version}`
    if (appliedVersionConfigRef.current === key) return
    appliedVersionConfigRef.current = key
    const saved = launcherConfig.versionConfigs?.[version]
    if (!saved) return

    const loaderValue = saved.loader || activeProfile.loader
    const profilePatch = {
      ram: saved.ram ?? activeProfile.ram,
      javaPath: saved.javaPath ?? activeProfile.javaPath,
      jvmArgs: saved.jvmArgs ?? activeProfile.jvmArgs,
      loader: loaderValue,
      loaderVersion: loaderValue === activeProfile.loader ? activeProfile.loaderVersion : ''
    }
    const next = {
      ...launcherConfig,
      profiles: launcherConfig.profiles.map((profile) =>
        profile.id === activeProfile.id ? { ...profile, ...profilePatch } : profile
      ),
      presets: saved.preset
        ? { ...launcherConfig.presets, [activeProfile.id]: saved.preset }
        : launcherConfig.presets
    }
    setRam(profilePatch.ram)
    setJavaPath(profilePatch.javaPath || '')
    setCustomJvmArgs(profilePatch.jvmArgs || '')
    setLoader(profilePatch.loader)
    void persistConfig(next).catch(() => {})
  }, [activeProfile?.id, version])

  useEffect(() => { api.updateInfo().then(setUpdate); api.onUpdate(setUpdate) }, [])

  useEffect(() => { if (version) api.jvmArgs(ram, version).then(setArgs) }, [ram, version])

  useEffect(() => {
    if (tab !== 'performance') return
    let active = true
    const loadHardwareInfo = async () => {
      setHardwareLoading(true)
      try {
        const info = await api.hardwareInfo()
        if (active) {
          setHardwareInfo(info)
          setHardwareError('')
        }
      } catch (error) {
        if (active) setHardwareError(String(error?.message || error))
      } finally {
        if (active) setHardwareLoading(false)
      }
    }
    loadHardwareInfo()
    const timer = setInterval(loadHardwareInfo, 30000)
    return () => {
      active = false
      clearInterval(timer)
    }
  }, [tab])

  const launchGame = async () => {
    if (busy || !version || !nickOk || !activeProfile) return
    setLaunchState('launching')
    setProgress(0)
    setLaunchStatus('Подготовка Java Runtime')
    try {
      await configWritesRef.current
      await api.launchMinecraft({
        version,
        nick: activeNick,
        ram,
        loader,
        profileId: activeProfile.id,
        accountId: activeAccount?.type === 'microsoft' ? activeAccount.id : ''
      })
    } catch (error) {
      setLaunchState('idle')
      setProgress(null)
      setLaunchStatus(String(error?.message || error).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))
    }
  }

  const ramSlider = (
    <label className="block">
      <span className="flex justify-between text-sm text-zinc-400 mb-2">Память для игры <b className="text-white">{ram} ГБ</b></span>
      <input type="range" min="2" max={maxRam} value={ram} disabled={busy} onChange={(e) => changeRam(+e.target.value)} />
    </label>
  )

  const switchAccount = (account) => {
    setActiveAccountId(account.id)
    setNick(account.nick)
    setAccountMenuOpen(false)
  }

  const updateActiveNick = (nextNick) => {
    setNick(nextNick)
    setAccounts((current) => current.map((account) =>
      account.id === activeAccountId ? { ...account, nick: nextNick } : account
    ))
  }

  const addAccount = (event) => {
    event.preventDefault()
    const nextNick = accountName.trim()
    if (!/^[A-Za-z0-9_]{3,16}$/.test(nextNick)) return
    if (accounts.some((account) => account.nick.toLowerCase() === nextNick.toLowerCase())) return
    const account = { id: `account-${Date.now()}`, nick: nextNick }
    setAccounts((current) => [...current, account])
    setActiveAccountId(account.id)
    setNick(nextNick)
    setAccountName('')
    setAccountModalOpen(false)
  }

  const deleteAccount = (accountId) => {
    const removed = accounts.find((account) => account.id === accountId)
    if (removed?.type === 'microsoft') {
      api.removeMicrosoftAccount(accountId).catch((error) => setAuthStatus(String(error?.message || error)))
    }
    const nextAccounts = accounts.filter((account) => account.id !== accountId)
    setAccounts(nextAccounts)
    if (accountId === activeAccountId) {
      const next = nextAccounts[0] || { id: 'default-player', nick: 'Player' }
      setAccounts(nextAccounts.length ? nextAccounts : [next])
      setActiveAccountId(next.id)
      setNick(next.nick)
    }
  }

  const addFriend = (event) => {
    event.preventDefault()
    const nextName = friendName.trim()
    if (!nextName) return
    setFriends((current) => [
      ...current,
      { id: `friend-${Date.now()}`, nick: nextName.slice(0, 16), status: 'offline', detail: '', lastSeen: null }
    ])
    setFriendName('')
    setFriendModalOpen(false)
  }

  const savePresenceEndpoint = () => {
    const endpoint = presenceEndpointDraft.trim()
    if (endpoint && !isAllowedPresenceEndpoint(endpoint)) {
      setPresenceError('Используйте HTTPS URL; HTTP разрешён только для localhost')
      return
    }
    setPresenceError('')
    setPresenceEndpoint(endpoint)
  }

  const removeFriend = (friendId) => setFriends((current) => current.filter((friend) => friend.id !== friendId))

  return (
    <div className="h-screen flex flex-col">
      <header className="drag h-10 flex items-center justify-between pl-4 border-b border-white/5">
        <span className="brand-lockup">
          <img src={brandMark} alt="" />
          <span className="font-display font-bold tracking-wide">RED <span className="text-neon">LAUNCHER</span></span>
        </span>
        {update && ['downloading', 'downloaded'].includes(update.state) && (
          <div className="no-drag flex items-center gap-3 text-sm">
            {update.state === 'downloading'
              ? <span className="text-zinc-400">Обновление: {update.percent}%</span>
              : <button disabled={busy} onClick={api.installUpdate} className="px-3 py-1 rounded-lg bg-red/20 text-neon hover:bg-red/40 disabled:opacity-40">
                  {busy ? `Версия ${update.latest} готова, дождитесь завершения игры` : `Перезапустить и обновить до ${update.latest}`}
                </button>}
          </div>
        )}
        <div className="no-drag flex h-full items-center">
          <div className="account-picker relative mr-2">
            <button
              type="button"
              className="account-trigger"
              onClick={() => setAccountMenuOpen((open) => !open)}
              aria-haspopup="menu"
              aria-expanded={accountMenuOpen}
            >
              <span className="account-avatar">
                {activeNick ? <img src={`https://mc-heads.net/avatar/${encodeURIComponent(activeNick)}/32`} alt="" onError={(e) => { e.currentTarget.style.display = 'none' }} /> : null}
                <b>{activeNick.slice(0, 1).toUpperCase()}</b>
              </span>
              <span className="account-name">{activeNick}</span>
              <span className={`account-chevron ${accountMenuOpen ? 'open' : ''}`}>⌄</span>
            </button>
            {accountMenuOpen && (
              <div className="account-menu" role="menu">
                <p className="account-menu-title">Аккаунты</p>
                {accounts.map((account) => (
                  <div key={account.id} className={`account-row ${account.id === activeAccountId ? 'active' : ''}`}>
                    <button type="button" className="account-select" onClick={() => switchAccount(account)} role="menuitem">
                      <span className="account-avatar small">
                        <img src={`https://mc-heads.net/avatar/${encodeURIComponent(account.nick)}/32`} alt="" onError={(e) => { e.currentTarget.style.display = 'none' }} />
                        <b>{account.nick.slice(0, 1).toUpperCase()}</b>
                      </span>
                      <span>{account.nick}</span>
                      {account.id === activeAccountId && <span className="account-check">✓</span>}
                    </button>
                    <button type="button" className="account-delete" onClick={() => deleteAccount(account.id)} aria-label={`Удалить ${account.nick}`} title="Удалить аккаунт">×</button>
                  </div>
                ))}
                <button type="button" className="add-account" onClick={() => { setAccountMenuOpen(false); setAccountModalOpen(true) }}>
                  <span>＋</span> Добавить аккаунт
                </button>
              </div>
            )}
          </div>
          <button onClick={api.minimize} aria-label="Свернуть" className="w-12 h-full hover:bg-white/10">—</button>
          <button onClick={api.close} aria-label="Закрыть" className="w-12 h-full hover:bg-red">✕</button>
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
            <div className="home-page min-h-full flex flex-col justify-end gap-6">
              <div className="home-world" aria-hidden="true">
                <img src={heroWorld} alt="" />
              </div>
              <div>
                <h1 className="font-display text-7xl font-bold">{version || '…'}</h1>
                <p className="text-zinc-400 mt-1">Java Edition, игрок {activeNick}</p>
              </div>
              <div className="glass p-5 grid grid-cols-[1fr_1fr_auto] gap-6 items-end">
                <label className="flex flex-col gap-2 text-sm text-zinc-400">
                  {versions.offline ? 'Версия (нет связи с Mojang)' : 'Версия игры'}
                  <select value={version} onChange={(e) => changeVersion(e.target.value)} disabled={busy}>
                    {versions.list.map((v) => <option key={v}>{v}</option>)}
                  </select>
                </label>
                {ramSlider}
                <button className="play font-display font-bold text-2xl px-14 py-4 rounded-xl" disabled={busy || !version || !nickOk} onClick={launchGame}>
                  {launchState === 'launching' ? 'ЗАГРУЗКА' : launchState === 'playing' ? 'ИГРАЕТ' : 'ИГРАТЬ'}
                </button>
              </div>
              <div>
                <div className="h-2 rounded-full bg-white/10 overflow-hidden" role="progressbar" aria-valuenow={progress ?? 0}>
                  <div className="h-full bg-neon shadow-[0_0_12px_#FF1E27] transition-all" style={{ width: `${progress ?? 0}%` }} />
                </div>
                <p className="text-sm text-zinc-500 mt-2">
                  {!nickOk ? 'Исправьте ник в профиле' : launchStatus || 'Готов к запуску'}
                </p>
              </div>
              <div className="home-bottom-grid">
                <section className="glass news-card">
                  <div className="news-accent" />
                  <img className="news-illustration" src={newsUpdate} alt="" aria-hidden="true" />
                  <div className="news-copy">
                    <p className="section-eyebrow">Новости лаунчера</p>
                    <h2 className="section-title">Что нового</h2>
                    <p className="text-sm text-zinc-400 mt-2">Обновлены версии Minecraft и улучшена работа модов.</p>
                  </div>
                  <span className="news-date">Сегодня</span>
                </section>

                <section className="glass friends-card">
                  <div className="friends-header">
                    <div className="flex items-center gap-2">
                      <span className="friends-icon">
                        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2M9 11a4 4 0 100-8 4 4 0 000 8zM22 21v-2a4 4 0 00-3-3.87M16 3.13a4 4 0 010 7.75" />
                        </svg>
                      </span>
                      <h2 className="section-title compact">Друзья</h2>
                    </div>
                    <div className="friends-header-actions">
                      <span className="online-count"><i />{onlineFriends} онлайн</span>
                      <button type="button" className="friend-add" onClick={() => setFriendModalOpen(true)} aria-label="Добавить друга" title="Добавить друга">＋</button>
                    </div>
                  </div>
                  <div className="friends-list">
                    {friends.map((friend) => {
                      const statusText = friend.status === 'playing' ? 'Играет' : friend.status === 'online' ? 'В сети' : 'Не в сети'
                      return (
                        <div key={friend.id} className="friend-row">
                          <span className={`friend-avatar ${friend.status}`}>
                            <img src={friendAvatarFor(friend)} alt="" onError={(e) => { e.currentTarget.style.display = 'none' }} />
                            <b className="friend-fallback">{friend.nick.slice(0, 1).toUpperCase()}</b>
                            <i className={`status-dot ${friend.status}`} />
                          </span>
                          <span className="friend-name" title={friend.nick}>{friend.nick}</span>
                          <span className={`friend-status ${friend.status}`} title={friend.detail || statusText}>{statusText}</span>
                          <button type="button" className="friend-remove" onClick={() => removeFriend(friend.id)} aria-label={`Удалить ${friend.nick}`} title="Удалить друга">×</button>
                        </div>
                      )
                    })}
                    {!friends.length && <p className="friends-empty">Список друзей пуст</p>}
                  </div>
                </section>
              </div>
            </div>
          )}

          {tab === 'mods' && (
            <Mods
              version={version}
              loader={loader}
              setLoader={changeLoader}
              profileId={activeProfile?.id}
              gameDirectory={gameDirectory}
              onProfileImported={onProfileImported}
            />
          )}

          {tab === 'profiles' && launcherConfig && (
            <Profiles
              config={launcherConfig}
              version={version}
              loader={loader}
              ram={ram}
              javaPath={javaPath}
              jvmArgs={customJvmArgs}
              onChange={persistConfig}
              onApply={applyProfile}
              onImportConfig={importConfig}
            />
          )}

          {tab === 'performance' && (
            <div className="max-w-3xl space-y-4">
              <div>
                <p className="section-eyebrow">Локальная диагностика</p>
                <h2 className="font-display text-3xl font-bold">Производительность</h2>
              </div>
              {hardwareLoading && !hardwareInfo && <p className="text-sm text-zinc-400">Собираем сведения о системе…</p>}
              {hardwareError && <p className="glass p-3 text-sm text-neon">{hardwareError}</p>}
              {hardwareInfo && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <section className="glass p-4">
                    <p className="section-eyebrow">Процессор</p>
                    <p className="mt-2 font-semibold">{hardwareInfo.cpuModel}</p>
                    <p className="mt-1 text-sm text-zinc-400">{hardwareInfo.logicalCores} логических ядер</p>
                  </section>
                  <section className="glass p-4">
                    <p className="section-eyebrow">Оперативная память</p>
                    <p className="mt-2 font-semibold">
                      {Math.round(hardwareInfo.availableMemoryBytes / 1024 ** 3 * 10) / 10} ГБ доступно
                    </p>
                    <p className="mt-1 text-sm text-zinc-400">
                      из {Math.round(hardwareInfo.totalMemoryBytes / 1024 ** 3 * 10) / 10} ГБ
                    </p>
                  </section>
                  <section className="glass p-4 sm:col-span-2">
                    <p className="section-eyebrow">Видеокарта</p>
                    {hardwareInfo.gpus.length
                      ? hardwareInfo.gpus.map((gpu) => <p key={gpu} className="mt-2 font-semibold">{gpu}</p>)
                      : <p className="mt-2 text-sm text-zinc-400">Данные о видеокарте недоступны</p>}
                  </section>
                </div>
              )}
              <section className="glass p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="font-semibold">Пак модов производительности</p>
                  <p className="mt-1 text-sm text-zinc-400">Совместимость проверяется до загрузки; если любой мод или зависимость не подходит, весь пак отменяется.</p>
                </div>
                <button className="px-3 py-2 rounded-lg bg-red/20 text-neon hover:bg-red/30" onClick={() => setTab('mods')}>
                  Открыть моды
                </button>
              </section>
            </div>
          )}

          {tab === 'settings' && (
            <div className="max-w-2xl space-y-4">
              <h2 className="font-display text-3xl font-bold">Настройки</h2>
              <div className="glass p-5">{ramSlider}</div>
              <Updates update={update} />
              <section className="glass p-5 space-y-3">
                <h3 className="font-semibold">Автоматические статусы друзей</h3>
                <label className="block text-sm text-zinc-400">
                  HTTPS URL сервера presence
                  <input
                    type="url"
                    value={presenceEndpointDraft}
                    onChange={(event) => setPresenceEndpointDraft(event.target.value)}
                    className="block w-full mt-2"
                    placeholder="https://example.com/api/presence"
                  />
                </label>
                <div className="flex items-center gap-2">
                  <button type="button" className="px-3 py-2 rounded-lg bg-red/20 text-neon hover:bg-red/30" onClick={savePresenceEndpoint}>
                    Сохранить сервер
                  </button>
                  {presenceEndpoint && <button type="button" className="px-3 py-2 rounded-lg bg-white/10 text-sm" onClick={() => {
                    setPresenceEndpointDraft('')
                    setPresenceEndpoint('')
                    setPresenceError('')
                  }}>Отключить</button>}
                </div>
                <p className="text-xs text-zinc-500">
                  Heartbeat отправляется каждые 18 секунд. Без heartbeat статус истекает через 40 секунд; сервер должен возвращать lastSeen для каждого друга.
                </p>
                {presenceError && <p className="text-xs text-neon">{presenceError}</p>}
                <p className={`text-xs ${presenceConnected ? 'text-emerald-400' : 'text-zinc-500'}`}>
                  {presenceEndpoint
                    ? (presenceConnected ? 'Сервер статусов подключён' : 'Нет связи с сервером статусов')
                    : 'Сервер статусов не настроен; друзья отображаются офлайн'}
                </p>
              </section>
              <section className="glass p-5 space-y-3">
                <h3 className="font-semibold">Java и папка игры</h3>
                <div className="flex flex-wrap gap-2">
                  <input value={javaPath} onChange={(event) => changeJavaPath(event.target.value)} placeholder="Автоматическая Java Runtime" className="min-w-0 flex-1" />
                  <button type="button" className="px-3 py-2 rounded-lg bg-white/10 text-sm" disabled={busy} onClick={chooseJava}>Выбрать Java</button>
                  {javaPath && <button type="button" className="px-3 py-2 rounded-lg bg-white/10 text-sm" disabled={busy} onClick={() => changeJavaPath('')}>Авто</button>}
                </div>
                <p className="text-xs text-zinc-500">Ручная Java проверяется по версии, требуемой Mojang; при пустом поле лаунчер загрузит runtime с проверкой SHA-256.</p>
                <div className="flex flex-wrap gap-2">
                  <input value={gameDirectory} onChange={(event) => changeGameDirectory(event.target.value)} placeholder="Папка профиля по умолчанию: %APPDATA%\\.bibil_aClient\\instances\\profiles\\<profile-id>" className="min-w-0 flex-1" />
                  <button type="button" className="px-3 py-2 rounded-lg bg-white/10 text-sm" disabled={busy} onClick={chooseGameDirectory}>Обзор</button>
                  {gameDirectory && <button type="button" className="px-3 py-2 rounded-lg bg-white/10 text-sm" disabled={busy} onClick={() => changeGameDirectory('')}>Сбросить</button>}
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="px-3 py-2 rounded-lg bg-white/10 text-sm" disabled={busy} onClick={() => openDiagnostics('logs')}>Открыть логи</button>
                  <button type="button" className="px-3 py-2 rounded-lg bg-white/10 text-sm" disabled={busy} onClick={() => openDiagnostics('crash-reports')}>Crash Reports</button>
                  <button type="button" className="px-3 py-2 rounded-lg bg-white/10 text-sm" disabled={busy || !version} onClick={verifyClientJar}>Проверить клиентский JAR</button>
                </div>
                {verifyStatus && <p className="text-sm text-zinc-400">{verifyStatus}</p>}
              </section>
              <div className="glass p-5 space-y-3">
                <p className="text-sm text-zinc-400 mb-2">JVM-аргументы, подбираются автоматически</p>
                <code className="text-sm text-neon break-all select-text">{args.join(' ')}</code>
                <label className="block text-sm text-zinc-400">
                  Дополнительные JVM Arguments
                  <textarea value={customJvmArgs} onChange={(event) => changeJvmArgs(event.target.value)} rows={3} maxLength={8192} className="block w-full mt-2 rounded-lg border border-white/10 bg-black/30 p-3 text-white font-mono text-xs" placeholder="-XX:+UseG1GC" />
                </label>
              </div>
              {configError && <p className="glass p-3 text-sm text-neon">{configError}</p>}
            </div>
          )}

          {tab === 'profile' && (
            <div className="max-w-md space-y-4">
              <h2 className="font-display text-3xl font-bold">Профиль</h2>
              <label className="glass p-5 flex flex-col gap-2 text-sm text-zinc-400">
                {activeAccount?.type === 'microsoft' ? 'Ник Minecraft' : 'Ник для офлайн-режима'}
                <input type="text" value={nick} maxLength={16} disabled={activeAccount?.type === 'microsoft'} onChange={(e) => updateActiveNick(e.target.value)} />
                {activeAccount?.type !== 'microsoft' && !nickOk && <span className="text-neon">От 3 до 16 символов: латиница, цифры и _</span>}
              </label>
              <section className="glass p-4 space-y-3">
                <div>
                  <p className="font-semibold">Официальный вход Microsoft</p>
                  <p className="mt-1 text-xs text-zinc-400">Вход по коду устройства через Microsoft OAuth → Xbox Live → Minecraft Services. Пароль вводится только на официальной странице Microsoft.</p>
                </div>
                <label className="block text-xs text-zinc-400">
                  Публичный OAuth Client ID приложения
                  <input value={microsoftClientId} onChange={(event) => setMicrosoftClientId(event.target.value)} className="block w-full mt-2" placeholder="GUID регистрации приложения" />
                </label>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="px-3 py-2 rounded-lg bg-red/20 text-neon hover:bg-red/30 disabled:opacity-40" disabled={authBusy || !!deviceLogin || !microsoftClientId.trim()} onClick={startMicrosoftLogin}>
                    {authBusy ? 'Подключение…' : 'Войти через Microsoft'}
                  </button>
                  {deviceLogin && (
                    <>
                      <button type="button" className="px-3 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-sm" onClick={() => api.openMicrosoftLogin()}>
                        Открыть страницу входа
                      </button>
                      <button type="button" className="px-3 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-sm" onClick={cancelMicrosoftLogin}>Отмена</button>
                    </>
                  )}
                </div>
                {deviceLogin && <div className="rounded-lg border border-white/10 bg-black/20 p-3 text-sm">
                  <p className="text-zinc-400">{deviceLogin.message}</p>
                  <p className="mt-2 text-neon font-mono text-lg select-text">{deviceLogin.userCode}</p>
                  <p className="mt-1 text-xs text-zinc-500">Код действителен около {Math.ceil(deviceLogin.expiresIn / 60)} мин.</p>
                </div>}
                {authStatus && <p className="text-sm text-zinc-400">{authStatus}</p>}
              </section>
              {configError && <p className="glass p-3 text-sm text-neon">{configError}</p>}
            </div>
          )}
        </main>
      </div>

      {accountModalOpen && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setAccountModalOpen(false)
        }}>
          <form className="modal-card" onSubmit={addAccount}>
            <div className="modal-title-row">
              <div>
                <p className="section-eyebrow">Офлайн-аккаунт</p>
                <h2 className="section-title">Добавить аккаунт</h2>
              </div>
              <button type="button" className="modal-close" onClick={() => setAccountModalOpen(false)} aria-label="Закрыть">×</button>
            </div>
            <label className="modal-label">
              Никнейм
              <input type="text" value={accountName} maxLength={16} onChange={(event) => setAccountName(event.target.value)} placeholder="Например: Steve" autoFocus />
            </label>
            {!/^[A-Za-z0-9_]{3,16}$/.test(accountName) && accountName && (
              <p className="modal-error">От 3 до 16 символов: латиница, цифры и _</p>
            )}
            {accounts.some((account) => account.nick.toLowerCase() === accountName.trim().toLowerCase()) && accountName && (
              <p className="modal-error">Такой аккаунт уже добавлен</p>
            )}
            <button type="submit" className="modal-submit" disabled={!/^[A-Za-z0-9_]{3,16}$/.test(accountName.trim()) || accounts.some((account) => account.nick.toLowerCase() === accountName.trim().toLowerCase())}>
              Добавить
            </button>
          </form>
        </div>
      )}

      {friendModalOpen && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setFriendModalOpen(false)
        }}>
          <form className="modal-card" onSubmit={addFriend}>
            <div className="modal-title-row">
              <div>
                <p className="section-eyebrow">Список друзей</p>
                <h2 className="section-title">Добавить друга</h2>
              </div>
              <button type="button" className="modal-close" onClick={() => setFriendModalOpen(false)} aria-label="Закрыть">×</button>
            </div>
            <label className="modal-label">
              Никнейм
              <input type="text" value={friendName} maxLength={16} onChange={(event) => setFriendName(event.target.value)} placeholder="Имя друга" autoFocus />
            </label>
            <button type="submit" className="modal-submit" disabled={!friendName.trim()}>Добавить</button>
          </form>
        </div>
      )}
    </div>
  )
}
