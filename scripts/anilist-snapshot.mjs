import { writeFile } from 'node:fs/promises'

// Use only after reviewing current AniList API terms, limits and metadata rights.
const [output, countArg = '500'] = process.argv.slice(2)
const count = Number(countArg)
if (!output || !Number.isInteger(count) || count < 1 || count > 5000) {
  console.error('Usage: node scripts/anilist-snapshot.mjs OUTPUT.json [count 1..5000]')
  process.exit(1)
}
const ranking = []
for (let page = 1; ranking.length < count; page++) {
  const response = await fetch('https://graphql.anilist.co', {
    method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ query: 'query ($page: Int) { Page(page: $page, perPage: 50) { pageInfo { hasNextPage } media(type: ANIME, sort: POPULARITY_DESC) { id } } }', variables: { page } }),
  })
  if (!response.ok) throw new Error(`AniList returned ${response.status}; stop and follow current limits/Retry-After`)
  const result = await response.json()
  if (result.errors || !result.data?.Page) throw new Error('AniList returned an invalid response')
  const entries = result.data.Page.media
  for (const entry of entries) {
    const id = String(entry.id)
    if (ranking.includes(id)) throw new Error('Ranking shifted or contains duplicates; retry snapshot later')
    ranking.push(id)
    if (ranking.length === count) break
  }
  if (!result.data.Page.pageInfo.hasNextPage || !entries.length) break
  if (ranking.length < count) await new Promise(resolve => setTimeout(resolve, 3000))
}
await writeFile(output, JSON.stringify({
  id: `anilist-${new Date().toISOString().slice(0, 10)}`,
  source: 'AniList GraphQL API', retrieved: new Date().toISOString().slice(0, 10),
  policy: 'POPULARITY_DESC; ties retain API order; pages retrieved sequentially, not an atomic server snapshot',
  ranking,
}, null, 2) + '\n', { flag: 'wx' })
console.log(`Saved ${ranking.length} IDs. Review terms, stability, attribution and rights before use.`)
