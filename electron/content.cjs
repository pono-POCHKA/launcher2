'use strict'
// Моды и ресурспаки одного экземпляра (версия + загрузчик): instances/<версия>-<загрузчик>/{mods|resourcepacks}
const fsp = require('node:fs/promises')
const path = require('node:path')
const EventEmitter = require('node:events')
const { hashFile, downloadFile } = require('./http.cjs')
const { pickBestVersion } = require('./modrinth.cjs')
const { readZipEntry } = require('./zip.cjs')
const yauzl = require('yauzl')
const fs = require('node:fs')

const OFF = '.disabled'
const KINDS = {
  mods: { dir: 'mods', ext: /\.jar$/i, type: 'mod' },
  resourcepacks: { dir: 'resourcepacks', ext: /\.zip$/i, type: 'resourcepack' },
  shaders: { dir: 'shaderpacks', ext: /\.zip$/i, type: 'shader' }
}
const strip = (n) => n.replace(/\.disabled$/i, '')

function archiveEntries(filePath) {
  return new Promise((resolve, reject) => {
    yauzl.open(filePath, { lazyEntries: true, autoClose: true, strictFileNames: true }, (error, zip) => {
      if (error) return reject(error)
      const names = new Set()
      zip.on('error', reject)
      zip.on('entry', (entry) => {
        names.add(entry.fileName)
        zip.readEntry()
      })
      zip.on('end', () => resolve(names))
      zip.readEntry()
    })
  })
}

class Content extends EventEmitter {
  locks = new Map()

  constructor({ paths, modrinth, kind }) {
    super()
    Object.assign(this, { paths, modrinth, kind, k: KINDS[kind] })
  }

  _dir(inst) { return path.join(this.paths.instanceDir(inst), this.k.dir) }
  _metaFile(inst) { return path.join(this.paths.instanceDir(inst), `${this.kind}.meta.json`) }

  _ctx(inst) {
    if (this.kind !== 'mods') return { gameVersions: [inst.version] }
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
    const host = new URL(file.url).hostname.toLowerCase()
    if (host !== 'modrinth.com' && !host.endsWith('.modrinth.com')) {
      throw new Error('Файл размещён не на Modrinth')
    }
    const name = this._name(file.filename)
    const dest = path.join(this._dir(inst), name)
    await downloadFile(file.url, dest, {
      sha1: file.hashes?.sha1, sha512: file.hashes?.sha512,
      onProgress: (done, total) => this.emit('progress', { kind: this.kind, name, done, total })
    })
    if (this.kind !== 'mods') {
      const entry = this.kind === 'resourcepacks'
        ? await readZipEntry(dest, 'pack.mcmeta').catch(() => null)
        : null
      const isValid = this.kind === 'resourcepacks'
        ? entry !== null
        : [...await archiveEntries(dest)].some((name) => name.startsWith('shaders/'))
      if (!isValid) {
        await fsp.rm(dest, { force: true })
        throw new Error(this.kind === 'resourcepacks'
          ? 'Файл не является ресурспаком (нет pack.mcmeta)'
          : 'Файл не является шейдерпаком (нет папки shaders)')
      }
    }
    return {
      base: name,
      meta: { sha1: file.hashes?.sha1 || (await hashFile(dest, 'sha1')), size: (await fsp.stat(dest)).size, projectId: version.project_id, versionId: version.id, versionNumber: version.version_number, title: name, checked: true }
    }
  }

  importLocal(inst, sourcePath) {
    if (this.kind !== 'mods') throw new Error('Локальные JAR можно импортировать только в раздел модов')
    return this._lock(inst, async () => {
      this._ctx(inst)
      const source = path.resolve(String(sourcePath || ''))
      const stat = await fsp.stat(source)
      if (!stat.isFile() || !/\.jar$/i.test(source) || stat.size < 1 || stat.size > 100 * 1024 * 1024) {
        throw new Error('Выберите JAR-файл размером до 100 MiB')
      }
      const names = await archiveEntries(source)
      const loaderEntries = {
        fabric: ['fabric.mod.json'],
        quilt: ['quilt.mod.json'],
        forge: ['META-INF/mods.toml'],
        neoforge: ['META-INF/neoforge.mods.toml', 'META-INF/mods.toml']
      }[inst.loader]
      if (!loaderEntries || !loaderEntries.some((name) => names.has(name))) {
        throw new Error(`JAR не содержит метаданные загрузчика ${inst.loader}`)
      }
      const base = this._name(path.basename(source))
      const dir = this._dir(inst)
      await fsp.mkdir(dir, { recursive: true })
      const target = path.join(dir, base)
      await fsp.copyFile(source, target, fs.constants.COPYFILE_EXCL)
      const meta = await this._load(inst)
      const fileStat = await fsp.stat(target)
      meta.files[base] = {
        sha1: await hashFile(target, 'sha1'),
        size: fileStat.size,
        title: base,
        checked: true,
        importedLocal: true
      }
      await this._save(inst, meta)
      return { fileName: base, enabled: true, size: fileStat.size, title: base, icon: null, projectId: null, versionNumber: null }
    })
  }

  /** Ставит проект (id или slug) вместе с обязательными зависимостями модов */
  install(inst, idOrSlug, versionId) { return this._lock(inst, () => this._install(inst, idOrSlug, versionId)) }

  async _install(inst, idOrSlug, versionId) {
    const ctx = this._ctx(inst)
    return this._installProjects(inst, [{ idOrSlug, versionId }], false, ctx)
  }

  installPack(inst, projectIds) {
    if (this.kind !== 'mods') throw new Error('Паки доступны только для модов')
    if (!Array.isArray(projectIds) || projectIds.length < 1 || projectIds.length > 16
        || projectIds.some((projectId) => typeof projectId !== 'string')) {
      throw new Error('Некорректный список модов для пака')
    }
    return this._lock(inst, async () => {
      const ctx = this._ctx(inst)
      return this._installProjects(inst, projectIds.map((idOrSlug) => ({ idOrSlug })), true, ctx)
    })
  }

  async _installProjects(inst, requested, allowExisting, ctx) {
    await this._list(inst)
    const meta = await this._load(inst)
    const installed = await this._installedProjects(inst, meta)
    const roots = []
    for (const item of requested) {
      const project = await this.modrinth.project(item.idOrSlug)
      if (project.projectType !== this.k.type) throw new Error(`«${project.title}» не подходит: это другой тип проекта`)
      if (installed.has(project.id)) {
        if (allowExisting) continue
        throw new Error(`Уже установлен: ${project.title}`)
      }
      roots.push({ pid: project.id, vid: item.versionId, title: project.title })
    }

    const query = this.kind === 'mods' ? ctx : { gameVersions: ctx.gameVersions }
    const selected = new Map()
    const queue = [...roots]
    const reenable = new Set()
    while (queue.length) {
      const request = queue.shift()
      const existing = installed.get(request.pid)
      if (existing) {
        if (request.vid && existing.meta.versionId !== request.vid) {
          throw new Error(`Установленная зависимость ${existing.meta.title || request.pid} не соответствует требуемой версии`)
        }
        if (request.required && !existing.enabled) reenable.add(existing.fileName)
        continue
      }
      const prior = selected.get(request.pid)
      if (prior) {
        if (request.vid && prior.version.id !== request.vid) {
          throw new Error(`Конфликт версий зависимости ${request.title || request.pid}`)
        }
        continue
      }

      const version = request.vid
        ? await this.modrinth.getVersion(request.vid)
        : pickBestVersion(await this.modrinth.projectVersions(request.pid, query))
      if (!version) {
        throw new Error(`Нет подходящей версии для Minecraft ${inst.version}${this.kind === 'mods' ? ' / ' + inst.loader : ''}`)
      }
      this._assertCompatibleVersion(version, inst)
      if (version.project_id && version.project_id !== request.pid) {
        throw new Error(`Версия ${version.id} принадлежит другому проекту`)
      }
      const record = { version, title: request.title || version.name || request.pid }
      selected.set(request.pid, record)

      if (this.kind !== 'mods') continue
      for (const dependency of version.dependencies || []) {
        if (dependency.dependency_type !== 'required') continue
        const pid = await this._dependencyProjectId(dependency)
        if (!pid) throw new Error(`Не удалось разрешить обязательную зависимость для ${record.title}`)
        queue.push({
          pid,
          vid: dependency.version_id || undefined,
          title: pid,
          required: true
        })
      }
    }

    await this._assertNoConflicts(selected, installed, reenable)
    const originalFiles = JSON.parse(JSON.stringify(meta.files))
    const downloaded = []
    const reenabledFiles = []
    try {
      for (const [pid, record] of selected) {
        const entry = await this._download(inst, record.version)
        if (meta.files[entry.base] && meta.files[entry.base].projectId !== pid) {
          throw new Error(`Имя файла уже занято: ${entry.base}`)
        }
        meta.files[entry.base] = entry.meta
        downloaded.push(entry.base)
        await this._save(inst, meta)
      }
      for (const base of reenable) {
        const file = await this._find(inst, base)
        if (!file.enabled) {
          await fsp.rename(file.full, file.full.slice(0, -OFF.length))
          reenabledFiles.push(base)
        }
      }
      if (selected.size) {
        const projects = await this.modrinth.projects(
          [...selected.keys()].filter((id) => !installed.has(id))
        )
        for (const project of projects) {
          for (const [base, file] of Object.entries(meta.files)) {
            if (file.projectId === project.id) {
              Object.assign(file, { title: project.title, icon: project.icon_url || null })
            }
          }
        }
      }
      await this._save(inst, meta)
      const added = [...selected.keys()].filter((id) => !installed.has(id))
      return added.map((id) => selected.get(id).title)
    } catch (error) {
      for (const base of downloaded) {
        await fsp.rm(path.join(this._dir(inst), base), { force: true })
        await fsp.rm(path.join(this._dir(inst), base + OFF), { force: true })
      }
      for (const base of reenabledFiles) {
        const enabledPath = path.join(this._dir(inst), base)
        try { await fsp.rename(enabledPath, enabledPath + OFF) } catch { /* Preserve the original operation error. */ }
      }
      meta.files = originalFiles
      await this._save(inst, meta)
      throw error
    }
  }

  async _installedProjects(inst, meta) {
    const names = new Set(await fsp.readdir(this._dir(inst)))
    const installed = new Map()
    for (const [fileName, fileMeta] of Object.entries(meta.files)) {
      if (!fileMeta.projectId) continue
      installed.set(fileMeta.projectId, {
        fileName,
        meta: fileMeta,
        enabled: names.has(fileName)
      })
    }
    return installed
  }

  _assertCompatibleVersion(version, inst) {
    const compatibleGame = Array.isArray(version.game_versions) && version.game_versions.includes(inst.version)
    const compatibleLoader = this.kind !== 'mods'
      || (Array.isArray(version.loaders) && version.loaders.includes(inst.loader))
    if (!compatibleGame || !compatibleLoader) {
      throw new Error(`Версия ${version.version_number || version.id} не совместима с Minecraft ${inst.version}${this.kind === 'mods' ? ' / ' + inst.loader : ''}`)
    }
  }

  async _dependencyProjectId(dependency) {
    if (dependency.project_id) return dependency.project_id
    if (!dependency.version_id) return null
    const version = await this.modrinth.getVersion(dependency.version_id)
    return version.project_id || null
  }

  async _assertNoConflicts(selected, installed, reenable = new Set()) {
    if (this.kind !== 'mods') return
    const active = new Map([...installed].filter(([, entry]) => entry.enabled || reenable.has(entry.fileName))
      .map(([pid, entry]) => [pid, { ...entry, version: null }]))
    for (const [pid, record] of selected) active.set(pid, { ...record, fileName: record.title, enabled: true })

    for (const [ownerId, owner] of active) {
      let version = owner.version
      if (!version && owner.meta?.versionId) {
        try {
          version = await this.modrinth.getVersion(owner.meta.versionId)
        } catch (error) {
          throw new Error(`Не удалось проверить конфликты установленного мода ${owner.meta.title || ownerId}: ${error.message}`)
        }
      }
      if (!version) continue
      for (const dependency of version.dependencies || []) {
        if (dependency.dependency_type !== 'incompatible') continue
        const targetId = await this._dependencyProjectId(dependency)
        if (!targetId) continue
        const target = active.get(targetId)
        if (target && (!dependency.version_id
            || (!target.version?.id && !target.meta?.versionId)
            || target.version?.id === dependency.version_id
            || target.meta?.versionId === dependency.version_id)) {
          throw new Error(`Конфликт модов: ${owner.title || owner.meta?.title || ownerId} несовместим с ${target.title || target.meta?.title || targetId}`)
        }
      }
    }
  }

  toggle(inst, fileName, enabled) {
    return this._lock(inst, async () => {
      const base = this._name(fileName)
      const { full, enabled: cur } = await this._find(inst, base)
      if (cur === !!enabled) return
      if (this.kind === 'mods' && enabled) {
        await this._list(inst)
        const meta = await this._load(inst)
        const file = meta.files[base]
        if (file?.projectId && file.versionId) {
          const version = await this.modrinth.getVersion(file.versionId)
          this._assertCompatibleVersion(version, inst)
          const installed = await this._installedProjects(inst, meta)
          installed.delete(file.projectId)
          await this._assertNoConflicts(
            new Map([[file.projectId, { version, title: file.title || base }]]),
            installed
          )
        }
      }
      await fsp.rename(full, enabled ? full.slice(0, -OFF.length) : full + OFF)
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
      await this._list(inst)
      const base = this._name(fileName)
      const meta = await this._load(inst)
      const old = meta.files[base]
      if (!old?.projectId) throw new Error('Файл не связан с Modrinth, обновление недоступно')
      const { full, enabled } = await this._find(inst, base)
      const latest = (await this.modrinth.latestByHashes([old.sha1], this._ctx(inst)))[old.sha1]
      if (!latest || latest.id === old.versionId) throw new Error('Установлена последняя версия')
      this._assertCompatibleVersion(latest, inst)
      const installed = await this._installedProjects(inst, meta)
      installed.delete(old.projectId)
      await this._assertRequiredDependencies(latest, inst, installed, old.projectId)
      await this._assertNoConflicts(
        new Map([[old.projectId, { version: latest, title: old.title || base }]]),
        installed
      )
      const e = await this._download(inst, latest)
      Object.assign(e.meta, { title: old.title, icon: old.icon })
      if (e.base !== base) { await fsp.rm(full, { force: true }); delete meta.files[base] }
      meta.files[e.base] = e.meta
      if (!enabled) { const p = path.join(this._dir(inst), e.base); await fsp.rename(p, p + OFF) }
      await this._save(inst, meta)
      return latest.version_number
    })
  }

  async _assertRequiredDependencies(version, inst, installed, ownProjectId) {
    if (this.kind !== 'mods') return
    for (const dependency of version.dependencies || []) {
      if (dependency.dependency_type !== 'required') continue
      const projectId = await this._dependencyProjectId(dependency)
      if (!projectId || projectId === ownProjectId) continue
      const entry = installed.get(projectId)
      if (!entry) {
        throw new Error(`Для обновления требуется установить зависимость ${projectId} совместимую с выбранной версией`)
      }
      if (!entry.enabled) {
        throw new Error(`Включите обязательную зависимость ${entry.meta.title || projectId} перед обновлением`)
      }
      if (dependency.version_id && entry.meta.versionId !== dependency.version_id) {
        throw new Error(`Обновление требует другую версию зависимости ${entry.meta.title || projectId}`)
      }
      if (dependency.version_id) {
        const dependencyVersion = await this.modrinth.getVersion(dependency.version_id)
        this._assertCompatibleVersion(dependencyVersion, inst)
      }
    }
  }
}

module.exports = { Content }
