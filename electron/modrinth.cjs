'use strict'
// Клиент Modrinth API v2 с кэшем GET-запросов на минуту
const { getJson, postJson } = require('./http.cjs')
const API = 'https://api.modrinth.com/v2'
const enc = encodeURIComponent
const id = (v) => { if (!/^[\w-]{1,64}$/.test(String(v))) throw new Error('Некорректный идентификатор Modrinth'); return v }

class ModrinthClient {
  cache = new Map()

  async _get(p) {
    const hit = this.cache.get(p)
    if (hit && Date.now() - hit.t < 60000) return hit.data
    const data = await getJson(API + p)
    this.cache.set(p, { t: Date.now(), data })
    if (this.cache.size > 200) this.cache.delete(this.cache.keys().next().value)
    return data
  }

  async search({ query = '', gameVersion, loader, projectType = 'mod', offset = 0 }) {
    const facets = [[`project_type:${projectType}`]]
    if (gameVersion) facets.push([`versions:${gameVersion}`])
    if (projectType === 'mod' && loader) facets.push([`categories:${loader}`])
    const q = new URLSearchParams({ query: String(query).slice(0, 100), facets: JSON.stringify(facets), index: 'relevance', limit: '20', offset: String(Math.max(0, offset | 0)) })
    const r = await this._get(`/search?${q}`)
    return { total: r.total_hits, hits: r.hits.map((h) => ({ id: h.project_id, slug: h.slug, title: h.title, description: h.description, iconUrl: h.icon_url || null, author: h.author, downloads: h.downloads })) }
  }

  async project(idOrSlug) {
    const p = await this._get(`/project/${enc(id(idOrSlug))}`)
    return { id: p.id, title: p.title, iconUrl: p.icon_url || null, projectType: p.project_type }
  }

  projects(ids) { ids.forEach(id); return this._get(`/projects?ids=${enc(JSON.stringify(ids))}`) }

  projectVersions(pid, { loaders, gameVersions } = {}) {
    const q = new URLSearchParams()
    if (loaders?.length) q.set('loaders', JSON.stringify(loaders))
    if (gameVersions?.length) q.set('game_versions', JSON.stringify(gameVersions))
    return this._get(`/project/${enc(id(pid))}/version?${q}`)
  }

  getVersion(vid) { return this._get(`/version/${enc(id(vid))}`) }
  versionsByHashes(hashes) { return postJson(`${API}/version_files`, { hashes, algorithm: 'sha1' }) }
  latestByHashes(hashes, { loaders, gameVersions }) {
    return postJson(`${API}/version_files/update`, { hashes, algorithm: 'sha1', loaders, game_versions: gameVersions })
  }
}

/** Предпочитает release; список приходит от новых к старым */
const pickBestVersion = (vs) => vs.find((v) => v.version_type === 'release') || vs[0] || null

module.exports = { ModrinthClient, pickBestVersion }
