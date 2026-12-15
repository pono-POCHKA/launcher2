'use strict'
// Моды и ресурспаки одного экземпляра (версия + загрузчик): instances/<версия>-<загрузчик>/{mods|resourcepacks}
const fsp = require('node:fs/promises')
const path = require('node:path')
const EventEmitter = require('node:events')
const { hashFile, downloadFile } = require('./http.cjs')
const { pickBestVersion } = require('./modrinth.cjs')
const { readZipEntry } = require('./zip.cjs')

const OFF = '.disabled'
const KINDS = {
  mods: { dir: 'mods', ext: /\.jar$/i, type: 'mod' },
  resourcepacks: { dir: 'resourcepacks', ext: /\.zip$/i, type: 'resourcepack' }
}
const strip = (n) => n.replace(/\.disabled$/i, '')

class Content extends EventEmitter {
  locks = new Map()

  constructor({ paths, modrinth, kind }) {
    super()
    Object.assign(this, { paths, modrinth, kind, k: KINDS[kind] })
  }

  _dir(inst) { return path.join(this.paths.instanceDir(inst), this.k.dir) }
  _metaFile(inst) { return path.join(this.paths.instanceDir(inst), `${this.kind}.meta.json`) }

  _ctx(inst) {
    if (this.kind === 'resourcepacks') return { loaders: ['minecraft'], gameVersions: [inst.version] }
    if (inst.loader === 'vanilla') throw new Error('Для модов выберите загрузчик: Fabric, Quilt, NeoForge или Forge')
    return { loaders: [inst.loader], gameVersions: [inst.version] }
  }

  async _load(inst) {
    try {
      const m = JSON.parse(await fsp.readFile(this._metaFile(inst), 'utf8'))
      if (m && typeof m.files === 'object') return m
    } catch { /* нет файла или он повреждён: начнём заново */ }
    return { files: {} }
  }

  async _save(inst, meta) {
    const f = this._metaFile(inst)
    await fsp.mkdir(path.dirname(f), { recursive: true })
    await fsp.writeFile(f + '.tmp', JSON.stringify(meta, null, 2))
    await fsp.rename(f + '.tmp', f)
  }

  /** Операции над одним экземпляром идут по очереди */
  _lock(inst, fn) {
    const key = this.paths.instanceDir(inst)
    const next = (this.locks.get(key) || Promise.resolve()).catch(() => {}).then(fn)
    this.locks.set(key, next)
    return next
  }

  _name(n) {
    const b = strip(path.basename(String(n)))
    if (!this.k.ext.test(b) || /[\\/:*?"<>|]/.test(b)) throw new Error(`Недопустимое имя файла: ${b}`)
    return b
  }

  async _find(inst, base) {
    for (const n of [base, base + OFF]) {
      const full = path.join(this._dir(inst), n)
      try { await fsp.access(full); return { full, enabled: n === base } } catch { /* следующий вариант */ }
    }
    throw new Error('Файл не найден')
  }

  list(inst) { return this._lock(inst, () => this._list(inst)) }

  async _list(inst) {
    const dir = this._dir(inst)
    await fsp.mkdir(dir, { recursive: true })
    const meta = await this._load(inst)
    const names = (await fsp.readdir(dir)).filter((n) => this.k.ext.test(strip(n)))
    const rows = [], fresh = []
    for (const n of names) {
      const base = strip(n)
      const size = (await fsp.stat(path.join(dir, n))).size
      let m = meta.files[base]
      if (!m || m.size !== size) m = meta.files[base] = { sha1: await hashFile(path.join(dir, n), 'sha1'), size, title: base }
      if (!m.checked) fresh.push(base)
      rows.push({ base, enabled: n === base, size })
    }
    for (const k of Object.keys(meta.files)) if (!names.includes(k) && !names.includes(k + OFF)) delete meta.files[k]
    if (fresh.length) await this._identify(meta, fresh)
    await this._save(inst, meta)
    return rows
      .map(({ base, enabled, size }) => {
        const m = meta.files[base]
        return { fileName: base, enabled, size, title: m.title, icon: m.icon || null, projectId: m.projectId || null, versionNumber: m.versionNumber || null }
      })
      .sort((a, b) => a.title.localeCompare(b.title))
  }

  /** Опознаёт неизвестные файлы по sha1; без сети оставляет имя файла и повторит позже */
  async _identify(meta, bases) {
    try {
      const map = await this.modrinth.versionsByHashes(bases.map((b) => meta.files[b].sha1))
      const ids = [...new Set(Object.values(map).map((v) => v.project_id))]
      const pm = new Map((ids.length ? await this.modrinth.projects(ids) : []).map((p) => [p.id, p]))
      for (const b of bases) {
        const m = meta.files[b], v = map[m.sha1]
        m.checked = true
        if (v) Object.assign(m, { projectId: v.project_id, versionId: v.id, versionNumber: v.version_number, title: pm.get(v.project_id)?.title || b, icon: pm.get(v.project_id)?.icon_url || null })
      }
    } catch { /* повторим при следующем открытии списка */ }
  }

  async _download(inst, version) {
    const file = version.files.find((f) => f.primary) || version.files[0]
    if (!file) throw new Error('У версии нет файлов для загрузки')
    if (!new URL(file.url).hostname.endsWith('modrinth.com')) throw new Error('Файл размещён не на Modrinth')
    const name = this._name(file.filename)
    const dest = path.join(this._dir(inst), name)
    await downloadFile(file.url, dest, {
      sha1: file.hashes?.sha1, sha512: file.hashes?.sha512,
      onProgress: (done, total) => this.emit('progress', { kind: this.kind, name, done, total })
    })
    if (this.kind === 'resourcepacks' && (await readZipEntry(dest, 'pack.mcmeta').catch(() => null)) == null) {
      await fsp.rm(dest, { force: true })
      throw new Error('Файл не является ресурспаком (нет pack.mcmeta)')
    }
    return {
      base: name,
      meta: { sha1: file.hashes?.sha1 || (await hashFile(dest, 'sha1')), size: (await fsp.stat(dest)).size, projectId: version.project_id, versionId: version.id, versionNumber: version.version_number, title: name, checked: true }
    }
  }

  /** Ставит проект (id или slug) вместе с обязательными зависимостями модов */
  install(inst, idOrSlug, versionId) { return this._lock(inst, () => this._install(inst, idOrSlug, versionId)) }

  async _install(inst, idOrSlug, versionId) {
    const ctx = this._ctx(inst)
    const root = await this.modrinth.project(idOrSlug)
    if (root.projectType !== this.k.type) throw new Error(`«${root.title}» не подходит: это другой тип проекта`)
    const meta = await this._load(inst)
    const have = new Set(Object.values(meta.files).map((m) => m.projectId).filter(Boolean))
    if (have.has(root.id)) throw new Error(`Уже установлен: ${root.title}`)

    const query = this.kind === 'mods' ? ctx : { gameVersions: ctx.gameVersions }
    const queue = [{ pid: root.id, vid: versionId, dep: false }], seen = new Set(), done = []
    while (queue.length) {
      const { pid, vid, dep } = queue.shift()
      if (seen.has(pid) || (dep && have.has(pid))) continue
      seen.add(pid)
      const version = vid ? await this.modrinth.getVersion(vid) : pickBestVersion(await this.modrinth.projectVersions(pid, query))
      if (!version) throw new Error(`Нет подходящей версии${dep ? ' обязательной зависимости' : ''} для Minecraft ${inst.version}${this.kind === 'mods' ? ' / ' + inst.loader : ''}`)
      const e = await this._download(inst, version)
      meta.files[e.base] = e.meta
      done.push(e.base)
      await this._save(inst, meta)
      if (this.kind === 'mods') {
        for (const d of version.dependencies || []) {
          if (d.dependency_type === 'required' && d.project_id) queue.push({ pid: d.project_id, vid: d.version_id || undefined, dep: true })
        }
      }
    }
    try { // названия и иконки одним запросом
      for (const p of await this.modrinth.projects(done.map((b) => meta.files[b].projectId))) {
        for (const b of done) if (meta.files[b].projectId === p.id) Object.assign(meta.files[b], { title: p.title, icon: p.icon_url || null })
      }
      await this._save(inst, meta)
    } catch { /* не критично */ }
    return done.map((b) => meta.files[b].title)
  }

  toggle(inst, fileName, enabled) {
    return this._lock(inst, async () => {
      const { full, enabled: cur } = await this._find(inst, this._name(fileName))
      if (cur !== !!enabled) await fsp.rename(full, enabled ? full.slice(0, -OFF.length) : full + OFF)
    })
  }

  remove(inst, fileName) {
    return this._lock(inst, async () => {
      const base = this._name(fileName)
      await fsp.rm((await this._find(inst, base)).full, { force: true })
      const meta = await this._load(inst)
      delete meta.files[base]
      await this._save(inst, meta)
    })
  }

  checkUpdates(inst) {
    return this._lock(inst, async () => {
      const known = Object.entries((await this._load(inst)).files).filter(([, m]) => m.projectId)
      if (!known.length) return []
      const map = await this.modrinth.latestByHashes(known.map(([, m]) => m.sha1), this._ctx(inst))
      return known.filter(([, m]) => map[m.sha1] && map[m.sha1].id !== m.versionId)
        .map(([base, m]) => ({ fileName: base, title: m.title, current: m.versionNumber, latest: map[m.sha1].version_number }))
    })
  }

  /** Заменяет файл на последнюю совместимую версию, сохраняя состояние вкл/выкл */
  update(inst, fileName) {
    return this._lock(inst, async () => {
      const base = this._name(fileName)
      const meta = await this._load(inst)
      const old = meta.files[base]
      if (!old?.projectId) throw new Error('Файл не связан с Modrinth, обновление недоступно')
      const { full, enabled } = await this._find(inst, base)
      const latest = (await this.modrinth.latestByHashes([old.sha1], this._ctx(inst)))[old.sha1]
      if (!latest || latest.id === old.versionId) throw new Error('Установлена последняя версия')
      const e = await this._download(inst, latest)
      Object.assign(e.meta, { title: old.title, icon: old.icon })
      if (e.base !== base) { await fsp.rm(full, { force: true }); delete meta.files[base] }
      meta.files[e.base] = e.meta
      if (!enabled) { const p = path.join(this._dir(inst), e.base); await fsp.rename(p, p + OFF) }
      await this._save(inst, meta)
      return latest.version_number
    })
  }
}

module.exports = { Content }
