import { useEffect, useRef, useState } from 'react'
import Mods from './Mods.jsx'
import Updates from './Updates.jsx'
import { createPresenceService } from './presenceService.js'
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
  const [friends, setFriends] = useStored('launcher.friends', [
    { id: 'friend-steve', nick: 'Steve', status: 'playing' },
    { id: 'friend-alex', nick: 'Alex', status: 'online' },
    { id: 'friend-minecrafter', nick: 'MineCrafter', status: 'offline' }
  ])
  const [accountMenuOpen, setAccountMenuOpen] = useState(false)
  const [accountModalOpen, setAccountModalOpen] = useState(false)
  const [accountName, setAccountName] = useState('')
  const [friendModalOpen, setFriendModalOpen] = useState(false)
  const [friendName, setFriendName] = useState('')
  const [friendStatus, setFriendStatus] = useState('offline')
  const [loader, setLoader] = useStored('loader', 'fabric')
  const [progress, setProgress] = useState(null)
  const [launchStatus, setLaunchStatus] = useState('')
  const [launchState, setLaunchState] = useState('idle')
  const [args, setArgs] = useState([])
  const [update, setUpdate] = useState(null)
  const nickOk = /^[A-Za-z0-9_]{3,16}$/.test(nick)
  const activeAccount = accounts.find((account) => account.id === activeAccountId) || accounts[0]
  const activeNick = activeAccount?.nick || nick
  const onlineFriends = friends.filter((friend) => friend.status !== 'offline').length
  const presenceRef = useRef(null)
  const gameRunningRef = useRef(false)
  const busy = launchState !== 'idle'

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
    const service = createPresenceService({
      onStatuses: (presence) => {
        setFriends((current) => current.map((friend) => {
          const remote = presence.find((item) => item.nick.toLowerCase() === friend.nick.toLowerCase())
          return remote ? { ...friend, status: remote.status, detail: remote.detail } : friend
        }))
      }
    })
    presenceRef.current = service
    service.start(activeNick)
    const syncTimer = setInterval(() => {
      service.sync(friends.map((friend) => friend.nick))
    }, 20000)
    const handleBeforeUnload = () => service.stop()
    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => {
      clearInterval(syncTimer)
      window.removeEventListener('beforeunload', handleBeforeUnload)
      service.stop()
    }
  }, [activeNick])

  useEffect(() => {
    presenceRef.current?.sync(friends.map((friend) => friend.nick))
  }, [friends])

  useEffect(() => {
    const removeProgressListener = api.onLaunchProgress?.((state) => {
      setProgress(state.percent)
      setLaunchStatus(state.message)
    })
    const removeGameStateListener = api.onGameState?.((state) => {
      const playing = state.status === 'playing'
      gameRunningRef.current = playing
      setLaunchState(playing ? 'playing' : 'idle')
      setProgress(playing ? 100 : null)
      setLaunchStatus(playing ? `Minecraft ${state.version} запущен` : (state.error || 'Готов к запуску'))
      presenceRef.current?.update(playing ? 'playing' : 'online', playing ? `Minecraft ${state.version}` : '')
    })
    return () => {
      removeProgressListener?.()
      removeGameStateListener?.()
    }
  }, [])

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

  const launchGame = async () => {
    if (busy || !version || !nickOk) return
    setLaunchState('launching')
    setProgress(0)
    setLaunchStatus('Подготовка Java Runtime')
    try {
      await api.launchMinecraft({ version, nick: activeNick, ram, loader })
    } catch (error) {
      setLaunchState('idle')
      setProgress(null)
      setLaunchStatus(String(error?.message || error).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))
      presenceRef.current?.update('online')
    }
  }

  const ramSlider = (
    <label className="block">
      <span className="flex justify-between text-sm text-zinc-400 mb-2">Память для игры <b className="text-white">{ram} ГБ</b></span>
      <input type="range" min="2" max={maxRam} value={ram} disabled={busy} onChange={(e) => setRam(+e.target.value)} />
    </label>
  )

  const switchAccount = (account) => {
    setActiveAccountId(account.id)
    setNick(account.nick)
    presenceRef.current?.setUsername(account.nick)
    presenceRef.current?.update(gameRunningRef.current ? 'playing' : 'online')
    setAccountMenuOpen(false)
  }

  const updateActiveNick = (nextNick) => {
    setNick(nextNick)
    presenceRef.current?.setUsername(nextNick)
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
      { id: `friend-${Date.now()}`, nick: nextName.slice(0, 16), status: friendStatus }
    ])
    setFriendName('')
    setFriendStatus('offline')
    setFriendModalOpen(false)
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
                <p className="text-zinc-400 mt-1">Java Edition, игрок {nick}</p>
              </div>
              <div className="glass p-5 grid grid-cols-[1fr_1fr_auto] gap-6 items-end">
                <label className="flex flex-col gap-2 text-sm text-zinc-400">
                  {versions.offline ? 'Версия (нет связи с Mojang)' : 'Версия игры'}
                  <select value={version} onChange={(e) => setVersion(e.target.value)} disabled={busy}>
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
                          <span className={`friend-status ${friend.status}`}>{statusText}</span>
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
                <input type="text" value={nick} maxLength={16} onChange={(e) => updateActiveNick(e.target.value)} />
                {!nickOk && <span className="text-neon">От 3 до 16 символов: латиница, цифры и _</span>}
              </label>
              <button disabled className="w-full glass p-4 text-zinc-500">Вход через Microsoft появится позже</button>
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
            <label className="modal-label">
              Статус
              <select value={friendStatus} onChange={(event) => setFriendStatus(event.target.value)}>
                <option value="offline">Не в сети</option>
                <option value="online">В сети</option>
                <option value="playing">Играет</option>
              </select>
            </label>
            <button type="submit" className="modal-submit" disabled={!friendName.trim()}>Добавить</button>
          </form>
        </div>
      )}
    </div>
  )
}
