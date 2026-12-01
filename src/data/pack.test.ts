import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { digest, hasKnownTitle, installPack, loadActive, redactSynopsis, removePacks, validateManifest } from './pack'
import type { Pack, Rights } from '../domain/types'

const rights: Rights = { source: 'test', permission: 'test', scope: 'test', attribution: 'test', restrictions: 'none', expires: null }
async function fixture(): Promise<Pack> {
  const blob = new Blob(['A mysterious journey.'], { type: 'text/plain' })
  return {
    version: 1, id: 'test', label: 'Synthetic test', synthetic: true,
    snapshot: { id: 'rank', source: 'test', retrieved: '2025-01-01', policy: 'fixed', ranking: ['a'], rights },
    titles: [{ id: 'a', title: 'Alpha', aliases: ['First'], rights, clues: { synopsis: 'text' } }],
    assets: [{ id: 'text', url: 'data:text/plain,A%20mysterious%20journey.', mime: 'text/plain', size: blob.size, sha256: await digest(blob), rights }],
  }
}
beforeEach(async () => { await removePacks() })
describe('pack integrity', () => {
  it('redacts known aliases case-insensitively and escapes regex characters', () => {
    const result = redactSynopsis('Alpha meets A+B and ALPHA', ['Alpha', 'A+B'])
    expect(result).toBe('[redacted] meets [redacted] and [redacted]')
    expect(hasKnownTitle(result, ['Alpha', 'A+B'])).toBe(false)
  })
  it('rejects duplicate ranking, dangling references and expired rights', async () => {
    const pack = await fixture()
    expect(() => validateManifest({ ...pack, snapshot: { ...pack.snapshot, ranking: ['a', 'a'] } })).toThrow()
    expect(() => validateManifest({ ...pack, assets: [] })).toThrow()
    expect(() => validateManifest({ ...pack, titles: [{ ...pack.titles[0], rights: { ...rights, expires: '2000-01-01' } }] })).toThrow()
  })
  it('preserves v1 validation and distinguishes omitted from empty v2 arrays', async () => {
    const pack = await fixture()
    // Unknown fields were historically ignored in v1.
    const old = { ...pack, songs: 'legacy extension', titles: [{ ...pack.titles[0], categories: 'legacy extension' }] }
    expect(validateManifest(old)).toBe(old)
    const minimal = { ...pack, version: 2 as const }
    expect(validateManifest(minimal)).toBe(minimal)
    expect('songs' in validateManifest(minimal)).toBe(false)
    const empty = { ...minimal, songs: [], titles: [{ ...pack.titles[0], categories: [] }] }
    expect(validateManifest(empty)).toBe(empty)
    expect(empty.titles[0].categories).toEqual([])
  })
  it('validates v2 metadata and song identity, references and audio rights', async () => {
    const pack = await fixture()
    const title = { ...pack.titles[0], categories: ['Adventure', 'Drama'], premiereYear: 2020, premiereSeason: 'spring', sourceMaterial: 'Original' }
    const song = { id: 'song-1', animeId: 'a', title: 'Theme', artists: ['Artist'] }
    const base = { ...pack, version: 2 as const, titles: [title], songs: [song] }
    expect(validateManifest(base)).toBe(base)
    const duplicateNames = { ...base, snapshot: { ...base.snapshot, ranking: ['a', 'b'] }, titles: [title, { ...title, id: 'b' }], songs: [song, { ...song, id: 'song-2', animeId: 'b' }] }
    expect(validateManifest(duplicateNames)).toBe(duplicateNames)
    for (const metadata of [
      { categories: null }, { categories: [''] }, { categories: 'Drama' },
      { premiereYear: 0 }, { premiereYear: 2020.5 }, { premiereYear: '2020' },
      { premiereSeason: 'autumn' }, { sourceMaterial: '' }, { sourceMaterial: null },
    ]) expect(() => validateManifest({ ...base, titles: [{ ...title, ...metadata }] })).toThrow()
    for (const songs of [
      null, [song, song], [{ ...song, id: 'bad id' }], [{ ...song, animeId: 'missing' }],
      [{ ...song, artists: [] }], [{ ...song, artists: [' '] }], [{ ...song, title: '' }],
      [{ ...song, audioAsset: 'missing' }], [{ ...song, audioAsset: 'text' }],
    ]) expect(() => validateManifest({ ...base, songs })).toThrow()
    const audio = { ...pack.assets[0], id: 'audio', mime: 'audio/wav' }
    const withAudio = { ...base, songs: [{ ...song, audioAsset: 'audio' }], assets: [...pack.assets, audio] }
    expect(validateManifest(withAudio)).toBe(withAudio)
    expect(() => validateManifest({ ...withAudio, assets: [pack.assets[0], { ...audio, rights: { ...rights, expires: '2000-01-01' } }] })).toThrow()
    expect(() => validateManifest({ ...withAudio, songs: [] })).toThrow('Unreferenced')
  })
  it('installs and verifies song-only audio assets atomically', async () => {
    const pack = await fixture()
    const bytes = new Uint8Array(46)
    const view = new DataView(bytes.buffer)
    const write = (offset: number, value: string) => [...value].forEach((char, i) => { bytes[offset + i] = char.charCodeAt(0) })
    write(0, 'RIFF'); view.setUint32(4, 38, true); write(8, 'WAVE'); write(12, 'fmt ')
    view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true)
    view.setUint32(24, 8000, true); view.setUint32(28, 16000, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true)
    write(36, 'data'); view.setUint32(40, 2, true)
    const blob = new Blob([bytes], { type: 'audio/wav' })
    const audio = { id: 'song-audio', url: `data:audio/wav;base64,${btoa(String.fromCharCode(...bytes))}`, mime: blob.type, size: blob.size, sha256: await digest(blob), rights }
    const extended = { ...pack, version: 2 as const, assets: [...pack.assets, audio], songs: [{ id: 's', animeId: 'a', title: 'Tone', artists: ['Artist'], audioAsset: audio.id }] }
    await installPack(extended)
    expect((await loadActive())?.manifest).toEqual(extended)
    await expect(installPack({ ...extended, id: 'bad-audio', assets: [pack.assets[0], { ...audio, sha256: '0'.repeat(64) }] })).rejects.toThrow()
    expect((await loadActive())?.manifest.id).toBe('test')
  })
  it('keeps the active version after corrupt downloads or an aborted storage commit', async () => {
    const pack = await fixture()
    await installPack(pack)
    await expect(installPack({ ...pack, id: 'bad', assets: [{ ...pack.assets[0], sha256: '0'.repeat(64) }] })).rejects.toThrow()
    expect((await loadActive())?.manifest.id).toBe('test')
    const put = IDBObjectStore.prototype.put
    const spy = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, value, key) {
      if (key === 'active') throw new DOMException('Full', 'QuotaExceededError')
      return put.call(this, value, key)
    })
    try { await expect(installPack({ ...pack, id: 'new' })).rejects.toThrow() } finally { spy.mockRestore() }
    expect((await loadActive())?.manifest.id).toBe('test')
    await removePacks()
    expect(await loadActive()).toBeNull()
  })
  it('rejects unredacted synopsis', async () => {
    const pack = await fixture()
    const blob = new Blob(['Alpha'], { type: 'text/plain' })
    pack.assets[0] = { ...pack.assets[0], url: 'data:text/plain,Alpha', size: blob.size, sha256: await digest(blob) }
    await expect(installPack(pack)).rejects.toThrow('Synopsis')
  })
  it('detects an evicted media record and supports reinstall', async () => {
    const pack = await fixture()
    await installPack(pack)
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('aniguessr-packs', 1)
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('records', 'readwrite')
      const store = tx.objectStore('records')
      const active = store.get('active')
      active.onsuccess = () => store.delete(`media:${active.result}:text`)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
    db.close()
    await expect(loadActive()).rejects.toThrow('incomplete')
    await installPack(pack)
    expect((await loadActive())?.manifest.id).toBe('test')
  })
})
