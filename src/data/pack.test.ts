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
