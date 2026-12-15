'use strict'

const { EventEmitter } = require('node:events')
const fs = require('node:fs/promises')
const path = require('node:path')
const crypto = require('node:crypto')

const DEVICE_CODE_URL = 'https://login.microsoftonline.com/consumers/oauth2/v2.0/devicecode'
const TOKEN_URL = 'https://login.microsoftonline.com/consumers/oauth2/v2.0/token'
const LOGIN_URL = 'https://microsoft.com/devicelogin'
const XBL_URL = 'https://user.auth.xboxlive.com/user/authenticate'
const XSTS_URL = 'https://xsts.auth.xboxlive.com/xsts/authorize'
const MINECRAFT_LOGIN_URL = 'https://api.minecraftservices.com/authentication/login_with_xbox'
const MINECRAFT_PROFILE_URL = 'https://api.minecraftservices.com/minecraft/profile'
const GUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

class MicrosoftAuth extends EventEmitter {
  constructor({ userDataPath, safeStorage, fetchImpl = fetch, sleepImpl = sleep }) {
    super()
    this.filePath = path.join(userDataPath, 'microsoft-accounts.json')
    this.safeStorage = safeStorage
    this.fetch = fetchImpl
    this.sleep = sleepImpl
    this.pending = null
    this.pollPromise = null
  }

  async _json(url, init = {}) {
    const response = await this.fetch(url, {
      ...init,
      signal: AbortSignal.timeout(init.timeout || 20000),
      headers: { Accept: 'application/json', ...init.headers }
    })
    const data = await response.json().catch(() => ({}))
    if (!response.ok) {
      const code = data.error || data.XErr || response.status
      const description = String(data.error_description || data.Message || '').replace(/\s+/g, ' ').slice(0, 240)
      throw new Error(`Microsoft/Minecraft auth failed (${code})${description ? `: ${description}` : ''}`)
    }
    return data
  }

  async _postForm(url, body) {
    return this._json(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(body)
    })
  }

  async _postJson(url, body) {
    return this._json(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    })
  }

  _assertClientId(clientId) {
    const value = String(clientId || '').trim()
    if (!GUID_PATTERN.test(value)) throw new Error('Введите корректный Microsoft OAuth Client ID (GUID)')
    if (!this.safeStorage?.isEncryptionAvailable?.()) {
      throw new Error('Системное защищённое хранилище недоступно; OAuth-токен не будет сохранён в открытом виде')
    }
    return value
  }

  async begin(clientId) {
    const validClientId = this._assertClientId(clientId)
    if (this.pending) throw new Error('Вход Microsoft уже ожидает подтверждения')
    const response = await this._postForm(DEVICE_CODE_URL, {
      client_id: validClientId,
      scope: 'XboxLive.signin offline_access'
    })
    if (!response.device_code || !response.user_code || !response.verification_uri) {
      throw new Error('Microsoft не вернул данные для входа по коду устройства')
    }
    this.pending = {
      clientId: validClientId,
      deviceCode: response.device_code,
      interval: Math.max(5, Number(response.interval) || 5) * 1000,
      expiresAt: Date.now() + Math.max(1, Number(response.expires_in) || 900) * 1000,
      cancelled: false
    }
    this.emit('state', { state: 'waiting', message: 'Ожидание подтверждения Microsoft' })
    return {
      userCode: String(response.user_code),
      verificationUri: LOGIN_URL,
      expiresIn: Math.max(1, Number(response.expires_in) || 900),
      message: String(response.message || 'Откройте страницу входа и введите показанный код.')
    }
  }

  async complete() {
    if (!this.pending) throw new Error('Нет активного процесса Microsoft-входа')
    if (this.pollPromise) return this.pollPromise
    this.pollPromise = this._poll()
    try {
      return await this.pollPromise
    } finally {
      this.pollPromise = null
      this.pending = null
    }
  }

  async _poll() {
    const flow = this.pending
    let interval = flow.interval
    while (!flow.cancelled && Date.now() < flow.expiresAt) {
      await this.sleep(interval)
      if (flow.cancelled) throw new Error('Microsoft-вход отменён')
      let tokens
      try {
        tokens = await this._postForm(TOKEN_URL, {
          grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
          client_id: flow.clientId,
          device_code: flow.deviceCode
        })
      } catch (error) {
        const code = String(error.message)
        if (code.includes('authorization_pending')) continue
        if (code.includes('slow_down')) {
          interval += 5000
          continue
        }
        throw error
      }
      if (!tokens.access_token || !tokens.refresh_token) throw new Error('Microsoft не выдал access/refresh token')
      const account = await this._minecraftProfile(tokens.access_token)
      await this._storeAccount(account, flow.clientId, tokens.refresh_token)
      this.emit('state', { state: 'signed-in', account: this._publicAccount(account) })
      return this._publicAccount(account)
    }
    if (flow.cancelled) throw new Error('Microsoft-вход отменён')
    throw new Error('Время подтверждения Microsoft-входа истекло')
  }

  async cancel() {
    if (this.pending) this.pending.cancelled = true
  }

  async _minecraftProfile(microsoftAccessToken) {
    const xbox = await this._postJson(XBL_URL, {
      Properties: { AuthMethod: 'RPS', SiteName: 'user.auth.xboxlive.com', RpsTicket: `d=${microsoftAccessToken}` },
      RelyingParty: 'http://auth.xboxlive.com',
      TokenType: 'JWT'
    })
    const userClaim = xbox.DisplayClaims?.xui?.[0]
    if (!xbox.Token || !userClaim?.uhs) throw new Error('Xbox Live не вернул подтверждённый профиль')
    const xsts = await this._postJson(XSTS_URL, {
      Properties: { SandboxId: 'RETAIL', UserTokens: [xbox.Token] },
      RelyingParty: 'rp://api.minecraftservices.com/',
      TokenType: 'JWT'
    })
    const xstsClaim = xsts.DisplayClaims?.xui?.[0]
    if (!xsts.Token || !xstsClaim?.uhs) throw new Error('Xbox XSTS не подтвердил доступ к Minecraft')
    const minecraft = await this._postJson(MINECRAFT_LOGIN_URL, {
      identityToken: `XBL3.0 x=${xstsClaim.uhs};${xsts.Token}`
    })
    if (!minecraft.access_token) throw new Error('Minecraft Services не вернул access token')
    const profile = await this._json(MINECRAFT_PROFILE_URL, {
      headers: { Authorization: `Bearer ${minecraft.access_token}` }
    })
    if (!profile.id || !profile.name) {
      throw new Error('У Microsoft-аккаунта нет игрового профиля Minecraft Java Edition')
    }
    return {
      id: String(profile.id).replace(/-/g, '').toLowerCase(),
      uuid: String(profile.id).replace(/-/g, '').toLowerCase(),
      name: String(profile.name),
      skins: Array.isArray(profile.skins) ? profile.skins.map(({ id, state, url, variant }) => ({ id, state, url, variant })) : [],
      capes: Array.isArray(profile.capes) ? profile.capes.map(({ id, state, url, alias }) => ({ id, state, url, alias })) : [],
      xuid: String(xstsClaim.xid || userClaim.xid || ''),
      accessToken: minecraft.access_token,
      clientId: ''
    }
  }

  async _readStore() {
    try {
      const store = JSON.parse(await fs.readFile(this.filePath, 'utf8'))
      if (store.schemaVersion !== 1 || !Array.isArray(store.accounts)) throw new Error('Invalid Microsoft account store')
      return store
    } catch (error) {
      if (error.code === 'ENOENT') return { schemaVersion: 1, accounts: [] }
      throw error
    }
  }

  async _writeStore(store) {
    await fs.mkdir(path.dirname(this.filePath), { recursive: true })
    const temporary = `${this.filePath}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`
    try {
      await fs.writeFile(temporary, JSON.stringify(store, null, 2), { encoding: 'utf8', flag: 'wx' })
      await fs.rename(temporary, this.filePath)
    } catch (error) {
      await fs.rm(temporary, { force: true }).catch(() => {})
      throw error
    }
  }

  async _storeAccount(account, clientId, refreshToken) {
    const store = await this._readStore()
    const encryptedRefreshToken = this.safeStorage.encryptString(refreshToken).toString('base64')
    account.clientId = clientId
    const entry = {
      id: account.id,
      uuid: account.uuid,
      name: account.name,
      skins: account.skins,
      capes: account.capes,
      xuid: account.xuid,
      clientId,
      encryptedRefreshToken
    }
    const index = store.accounts.findIndex((item) => item.id === entry.id)
    if (index >= 0) store.accounts[index] = entry
    else store.accounts.push(entry)
    await this._writeStore(store)
  }

  _publicAccount(account) {
    return {
      id: String(account.id),
      uuid: String(account.uuid),
      name: String(account.name),
      skins: account.skins || [],
      capes: account.capes || [],
      xuid: String(account.xuid || ''),
      type: 'microsoft'
    }
  }

  async accounts() {
    const store = await this._readStore()
    return store.accounts.map((account) => this._publicAccount(account))
  }

  async removeAccount(accountId) {
    const store = await this._readStore()
    const next = store.accounts.filter((account) => account.id !== String(accountId))
    if (next.length === store.accounts.length) return false
    await this._writeStore({ ...store, accounts: next })
    return true
  }

  async _refresh(account) {
    const encrypted = Buffer.from(account.encryptedRefreshToken, 'base64')
    const refreshToken = this.safeStorage.decryptString(encrypted)
    const tokens = await this._postForm(TOKEN_URL, {
      client_id: account.clientId,
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      scope: 'XboxLive.signin offline_access'
    })
    if (!tokens.access_token || !tokens.refresh_token) throw new Error('Microsoft refresh-token response is incomplete')
    const profile = await this._minecraftProfile(tokens.access_token)
    await this._storeAccount(profile, account.clientId, tokens.refresh_token)
    return profile
  }

  async launchAuthorization(accountId) {
    const store = await this._readStore()
    const account = store.accounts.find((item) => item.id === String(accountId))
    if (!account) throw new Error('Microsoft-аккаунт не найден; выполните вход повторно')
    const profile = await this._refresh(account)
    return {
      authorization: {
        access_token: profile.accessToken,
        client_token: crypto.randomUUID(),
        uuid: profile.uuid,
        name: profile.name,
        selected_profile: { id: profile.uuid, name: profile.name },
        user_properties: '{}',
        meta: { type: 'msa', xuid: profile.xuid, clientId: crypto.randomUUID() }
      },
      account: this._publicAccount(profile)
    }
  }
}

module.exports = { MicrosoftAuth, LOGIN_URL }
