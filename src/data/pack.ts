import { clueTypes, type Asset, type InstalledPack, type Pack, type Rights } from '../domain/types'

const DB = 'aniguessr-packs'
const STORE = 'records'
const idPattern = /^[a-zA-Z0-9._-]{1,100}$/
const mimeByType = {
  screenshot: ['image/png', 'image/jpeg', 'image/webp'],
  portrait: ['image/png', 'image/jpeg', 'image/webp'],
  audio: ['audio/wav'],
  synopsis: ['text/plain'],
}
const text = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const id = (value: unknown): value is string => typeof value === 'string' && idPattern.test(value)
const date = (value: unknown): value is string => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const parsed = new Date(value)
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}
function rightsValid(value: unknown): value is Rights {
  return object(value) && ['source', 'permission', 'scope', 'attribution', 'restrictions'].every(key => text(value[key])) &&
    (value.expires === null || (date(value.expires) && value.expires >= new Date().toISOString().slice(0, 10)))
}
export function validateManifest(raw: unknown): Pack {
  if (!object(raw) || (raw.version !== 1 && raw.version !== 2) || !id(raw.id) || !text(raw.label) || typeof raw.synthetic !== 'boolean' ||
      !object(raw.snapshot) || !id(raw.snapshot.id) || !text(raw.snapshot.source) || !date(raw.snapshot.retrieved) ||
      !text(raw.snapshot.policy) || !rightsValid(raw.snapshot.rights) || !Array.isArray(raw.snapshot.ranking) ||
      !Array.isArray(raw.titles) || !Array.isArray(raw.assets)) throw new Error('Invalid pack manifest or snapshot')
  const ranking = raw.snapshot.ranking
  if (!ranking.length || !ranking.every(id) || new Set(ranking).size !== ranking.length) throw new Error('Invalid snapshot ranking')
  const titleIds = new Set<string>()
  for (const title of raw.titles) {
    if (!object(title) || !id(title.id) || titleIds.has(title.id) || !text(title.title) ||
        !Array.isArray(title.aliases) || !title.aliases.every(text) || !rightsValid(title.rights) || !object(title.clues) ||
        Object.keys(title.clues).some(key => !clueTypes.includes(key as typeof clueTypes[number])) ||
        Object.values(title.clues).some(value => !id(value))) throw new Error('Invalid title')
    if (raw.version === 2 &&
        (('categories' in title && (!Array.isArray(title.categories) || !title.categories.every(text))) ||
         ('premiereYear' in title && (!Number.isInteger(title.premiereYear) || (title.premiereYear as number) < 1 || (title.premiereYear as number) > 9999)) ||
         ('premiereSeason' in title && !['spring', 'summer', 'fall', 'winter'].includes(title.premiereSeason as string)) ||
         ('sourceMaterial' in title && !text(title.sourceMaterial)))) throw new Error('Invalid title metadata')
    titleIds.add(title.id)
    if (!ranking.includes(title.id)) throw new Error('Title missing from snapshot')
  }
  const assets = new Map<string, Asset>()
  let totalSize = 0
  for (const asset of raw.assets) {
    if (!object(asset) || !id(asset.id) || assets.has(asset.id) || !text(asset.url) ||
        !text(asset.mime) || !Number.isSafeInteger(asset.size) || (asset.size as number) < 1 || (asset.size as number) > 50_000_000 ||
        typeof asset.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(asset.sha256) || !rightsValid(asset.rights)) throw new Error('Invalid asset')
    let url: URL
    try { url = new URL(asset.url, globalThis.location?.href || 'https://localhost/') } catch { throw new Error('Invalid asset URL') }
    if (!['https:', 'data:'].includes(url.protocol) && !(url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname))) throw new Error('Asset URL must be HTTPS')
    assets.set(asset.id, asset as unknown as Asset)
    totalSize += asset.size as number
    if (totalSize > 200_000_000) throw new Error('Pack exceeds the 200 MB installation limit')
  }
  const used = new Set<string>()
  for (const title of raw.titles as Pack['titles']) for (const type of clueTypes) {
    const ref = title.clues[type]
    if (!ref) continue
    const asset = assets.get(ref)
    if (!asset || !mimeByType[type].includes(asset.mime)) throw new Error('Missing asset or incorrect clue MIME')
    used.add(ref)
  }
  if (raw.version === 2 && 'songs' in raw) {
    if (!Array.isArray(raw.songs)) throw new Error('Invalid songs')
    const songIds = new Set<string>()
    for (const song of raw.songs) {
      if (!object(song) || !id(song.id) || songIds.has(song.id) || !id(song.animeId) || !titleIds.has(song.animeId) ||
          !text(song.title) || !Array.isArray(song.artists) || !song.artists.length || !song.artists.every(text) ||
          ('audioAsset' in song && !id(song.audioAsset))) throw new Error('Invalid song')
      songIds.add(song.id)
      if (song.audioAsset) {
        const asset = assets.get(song.audioAsset as string)
        if (!asset || !mimeByType.audio.includes(asset.mime)) throw new Error('Missing song asset or incorrect audio MIME')
        used.add(song.audioAsset as string)
      }
    }
  }
  if (used.size !== assets.size) throw new Error('Unreferenced assets')
  return raw as unknown as Pack
}

export function redactSynopsis(value: string, names: string[]): string {
  return names.filter(name => name.trim()).sort((a, b) => b.length - a.length)
    .reduce((result, name) => result.replace(new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu'), '[redacted]'), value)
}
export function hasKnownTitle(value: string, names: string[]): boolean {
  return names.some(name => name.trim() && value.toLocaleLowerCase().includes(name.toLocaleLowerCase()))
}
export async function digest(blob: Blob): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('')
}
async function verifyMedia(pack: Pack, media: Record<string, Blob>): Promise<void> {
  for (const asset of pack.assets) {
    const blob = media[asset.id]
    if (!(blob instanceof Blob) || blob.size !== asset.size || blob.type !== asset.mime || await digest(blob) !== asset.sha256) throw new Error(`Missing or corrupt asset: ${asset.id}`)
    const bytes = new Uint8Array(await blob.arrayBuffer())
    if (asset.mime === 'audio/wav') {
      const view = new DataView(bytes.buffer)
      const tag = (at: number) => String.fromCharCode(...bytes.slice(at, at + 4))
      if (bytes.length < 44 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE' || view.getUint32(4, true) !== bytes.length - 8) throw new Error(`Invalid WAV: ${asset.id}`)
      let offset = 12, fmt = false, data = false
      while (offset + 8 <= bytes.length) {
        const name = tag(offset), length = view.getUint32(offset + 4, true), end = offset + 8 + length
        if (end > bytes.length || !['fmt ', 'data'].includes(name)) throw new Error(`WAV must contain only PCM format and audio data: ${asset.id}`)
        if (name === 'fmt ') {
          if (fmt || length !== 16 || view.getUint16(offset + 8, true) !== 1 || ![1, 2].includes(view.getUint16(offset + 10, true)) ||
              view.getUint32(offset + 12, true) < 8000 || ![8, 16, 24, 32].includes(view.getUint16(offset + 22, true))) throw new Error(`Unsupported WAV: ${asset.id}`)
          fmt = true
        } else { if (data || !length) throw new Error(`Invalid WAV data: ${asset.id}`); data = true }
        offset = end + (length % 2)
      }
      if (!fmt || !data || offset !== bytes.length) throw new Error(`Incomplete WAV: ${asset.id}`)
    } else if (asset.mime === 'text/plain') {
      try { new TextDecoder('utf-8', { fatal: true }).decode(bytes) } catch { throw new Error(`Invalid UTF-8: ${asset.id}`) }
    } else {
      const png = bytes.length >= 8 && [137, 80, 78, 71, 13, 10, 26, 10].every((n, i) => bytes[i] === n)
      const jpeg = bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
      const webp = bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP'
      if (!(asset.mime === 'image/png' && png || asset.mime === 'image/jpeg' && jpeg || asset.mime === 'image/webp' && webp)) throw new Error(`Invalid image: ${asset.id}`)
      const url = URL.createObjectURL(blob)
      try {
        await new Promise<void>((resolve, reject) => {
          const image = new Image()
          image.onload = () => image.naturalWidth && image.naturalHeight ? resolve() : reject(new Error(`Empty image: ${asset.id}`))
          image.onerror = () => reject(new Error(`Cannot decode image: ${asset.id}`))
          image.src = url
        })
      } finally { URL.revokeObjectURL(url) }
    }
  }
  for (const title of pack.titles) {
    const ref = title.clues.synopsis
    if (ref && hasKnownTitle(await media[ref].text(), [title.title, ...title.aliases])) throw new Error(`Synopsis contains a known title: ${title.id}`)
  }
}
function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('Storage upgrade blocked by another tab'))
  })
}
function transaction(db: IDBDatabase, mode: IDBTransactionMode, work: (store: IDBObjectStore) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error || new Error('Storage error'))
    tx.onabort = () => reject(tx.error || new Error('Storage transaction aborted'))
    try { work(tx.objectStore(STORE)) } catch (error) { tx.abort(); reject(error) }
  })
}
async function read<T>(db: IDBDatabase, key: string): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly')
    const request = tx.objectStore(STORE).get(key)
    request.onsuccess = () => resolve(request.result as T | undefined)
    request.onerror = () => reject(request.error)
    tx.onabort = () => reject(tx.error)
  })
}
const mediaKey = (token: string, assetId: string) => `media:${token}:${assetId}`
export async function installPack(raw: unknown, progress: (done: number, total: number) => void = () => {}): Promise<InstalledPack> {
  const pack = validateManifest(raw)
  const db = await openDb()
  const token = crypto.randomUUID()
  const media: Record<string, Blob> = Object.create(null) as Record<string, Blob>
  try {
    for (const [index, asset] of pack.assets.entries()) {
      const response = await fetch(asset.url, { credentials: 'omit', cache: 'no-store' })
      if (!response.ok) throw new Error(`Download failed: ${asset.id}`)
      if (response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== asset.mime) throw new Error(`Incorrect MIME: ${asset.id}`)
      const reader = response.body?.getReader()
      if (!reader) throw new Error(`Unreadable asset: ${asset.id}`)
      const chunks: Uint8Array[] = []
      let size = 0
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        size += value.byteLength
        if (size > asset.size) { await reader.cancel(); throw new Error(`Asset exceeds declared size: ${asset.id}`) }
        chunks.push(value)
      }
      const data = new Uint8Array(size)
      let offset = 0
      for (const chunk of chunks) { data.set(chunk, offset); offset += chunk.length }
      const blob = new Blob([data], { type: asset.mime })
      if (blob.size !== asset.size || await digest(blob) !== asset.sha256) throw new Error(`Integrity check failed: ${asset.id}`)
      media[asset.id] = blob
      progress(index + 1, pack.assets.length)
    }
    await verifyMedia(pack, media)
    // Stage all verified bytes and publish together; abort or interruption commits nothing.
    await transaction(db, 'readwrite', store => {
      for (const asset of pack.assets) store.put(media[asset.id], mediaKey(token, asset.id))
      store.put(pack, `pack:${token}`)
      store.put(token, 'active')
    })
    return { manifest: pack, media }
  } finally { db.close() }
}
export async function loadActive(): Promise<InstalledPack | null> {
  const db = await openDb()
  try {
    const token = await read<string>(db, 'active')
    if (!token) return null
    const pack = validateManifest(await read(db, `pack:${token}`))
    const media: Record<string, Blob> = Object.create(null) as Record<string, Blob>
    for (const asset of pack.assets) {
      const blob = await read<Blob>(db, mediaKey(token, asset.id))
      if (!blob) throw new Error('Installed pack is incomplete. Download it again.')
      media[asset.id] = blob
    }
    await verifyMedia(pack, media)
    return { manifest: pack, media }
  } finally { db.close() }
}
export async function removePacks(): Promise<void> {
  const db = await openDb()
  try { await transaction(db, 'readwrite', store => { store.clear() }) } finally { db.close() }
}
