# AniGuessr prototype

Mobile-first, no-account local guessing PWA. **The included demo is synthetic:** its fictional titles, images, tones, synopsis and ranking are generated locally; none are anime, AniList rankings, or licensed third-party media. Real-content release is blocked until every item and the metadata/snapshot have been cleared. MAL and user-list integrations are deferred.

## Run and verify

Requires Node.js 20+ and a modern browser with IndexedDB, Web Crypto, Canvas and service-worker support. Run `npm install`, `npm test`, `npm run lint`, `npm run build`, then `npm run dev`. Service workers are registered only in production builds. To check offline behavior, serve `dist` from a secure origin (HTTPS or localhost), visit online, allow the service worker to install, and explicitly download a pack. Reload online once before testing offline. First-ever offline visits are not supported. Browser cache eviction or storage denial can prevent offline use; persistent storage is not requested or guaranteed.

Select **Download synthetic demo** to generate and explicitly install the demo. No media downloads happen automatically. Choose the top N and clue mode, then start. Global ranking is sliced before filtering, never backfilled; combined requires all four clues. Search eligible titles or aliases and select a suggestion before submitting. Edited text clears the selection; repeated guesses do not consume additional attempts.

Each round starts at 100 points. Unique wrong guesses cost 10; successfully loaded extra clues cost 20 and require at least 20 points. The initial clue is free. Wins multiply the remaining points by 1.5 with no extra clues, 1.25 with one, or 1 with two or more, rounded to the nearest point; losses score zero. Failed clues can be retried without a charge. The optional 60-second timer begins after the initial clue is ready and continues in the background. Settings apply to the next round; replay avoids the previous answer where possible. Round and session streak are memory-only. Settings, statistics and achievements are stored separately in browser-local storage, which may be unavailable or evicted. Resetting statistics does not reset achievements, settings or packs. The local pack database is available between rounds and never fetches content.

Use **Install manifest JSON** for a prepared pack. URLs in a local manifest resolve against the app's origin, not the file's directory. Remote URLs must use HTTPS and permit CORS; data URLs are supported. Assets are fetched without credentials, checked, held in memory and committed together with the active pointer in one IndexedDB transaction. A failed/interrupted transaction leaves the previous pointer unchanged and no partial new version committed. Prior versions are retained until **Remove local packs**, which removes *all* versions; this may be needed to reclaim quota. Verification rechecks data and rights dates on load and before game actions. If storage is unavailable, full, expired or evicted, allow storage/free space and retry installation. Do not expect browser storage to be permanent.

## Local anime metadata catalog

Open **Anime catalog** and select your own `anime-offline-database-minified.json` from the [manami-project anime-offline-database release](https://github.com/manami-project/anime-offline-database/releases/tag/2026-27). The app does not download, bundle or redistribute the database or its media; the import is limited to 100 MiB and parsing needs additional memory. It validates the fields used and stores only title, aggregate score, season, year, repository and last-update metadata in a separate browser IndexedDB database. Replacing the catalog is atomic; an invalid file, storage denial or quota failure leaves the prior catalog intact. **Delete local catalog** does not remove packs. Storage can be evicted or cleared; import again if missing. The app shell must already be cached for offline browsing.

The global top 100 and selectable season top 10 are sorted by upstream `arithmeticGeometricMean` aggregate score, descending, with title and then original record order breaking ties. Scores are displayed to three decimals but sorted at full precision. Unscored entries are omitted; entries without a valid season and year appear only in the global list if scored. These are app-generated rankings, not official provider rankings. The file's declared repository and update date are shown, but its authenticity and provenance are not verified.

This catalog is metadata only and cannot be played without a separately licensed playable pack; it never changes the active pack or game ranking. The upstream project states ODbL 1.0 / DbCL 1.0; upstream source rights, terms and permissions have not been independently verified. Review the upstream license, notices, source rights and applicable terms yourself before importing or using the data. No provider login is implemented.

## Pack format and ingestion

Prepare a JSON object matching the types in `src/domain/types.ts`. A minimal example (substitute actual sizes, SHA-256, URL and documented grants; this example is not an installable licensed pack):

```json
{
  "version": 1, "id": "pack-1", "label": "Prepared pack", "synthetic": false,
  "snapshot": {
    "id": "snapshot-1", "source": "source and URL", "retrieved": "2025-01-01",
    "policy": "ranking and tie policy", "ranking": ["123", "456"],
    "rights": {"source":"source", "permission":"grant", "scope":"scope", "attribution":"credit", "restrictions":"restrictions", "expires":null}
  },
  "titles": [{
    "id": "123", "title": "Title", "aliases": ["Alias"],
    "rights": {"source":"source", "permission":"grant", "scope":"scope", "attribution":"credit", "restrictions":"restrictions", "expires":null},
    "clues": {"synopsis": "clue-1"}
  }],
  "assets": [{
    "id": "clue-1", "url": "https://example.invalid/clue.txt",
    "mime": "text/plain", "size": 42, "sha256": "REPLACE_WITH_64_LOWERCASE_HEX_DIGEST",
    "rights": {"source":"source", "permission":"grant", "scope":"scope", "attribution":"credit", "restrictions":"restrictions", "expires":null}
  }]
}
```

IDs are unique stable strings of ASCII letters, digits, dot, underscore or hyphen (1–100 characters); snapshot ranking is an ordered unique list of global IDs, including entries without pack content. Each pack title must appear in that ranking. Clue keys are `screenshot`, `portrait`, `audio`, and `synopsis`; each refers to an asset of the corresponding type. All assets must be referenced. Allowed image MIME types are PNG, JPEG and WebP; synopsis is UTF-8 `text/plain`; audio is `audio/wav` with a single PCM `fmt ` chunk and `data` chunk only (no identifying metadata chunks). Use one sampled rights-cleared OP, ED or OST per title, with generic filenames, stripped metadata and no autoplay. Each asset has an exact byte size and lowercase SHA-256 of the downloaded bytes; response Content-Type must match. Maximum is 50 MB per asset and 200 MB per pack. Data is temporarily held in memory; use smaller packs on constrained devices.

Version 2 additionally permits optional title `categories`, `premiereYear`, `premiereSeason` (spring, summer, fall or winter), and `sourceMaterial`, and an optional `songs` array with `id`, parent `animeId`, `title`, `artists`, and optional `audioAsset`. Missing metadata is shown as Unknown; an explicitly empty category or song list is shown as None. Version 1 remains supported.

Before publication, acquire explicit grants for *each* title, alias, snapshot and asset, and record source, permission, scope, attribution, restrictions and expiry. Reject revoked items by producing a new pack without them; do not rely only on an expiry date. Confirm media actually decodes and displays/plays in target browsers, and review its contents and grants manually: signatures, hashes, declared permissions and MIME checks cannot establish media usability or rights. Do not publish identifiers in media filenames, embedded metadata or the audio UI. Remove known title and alias strings from each synopsis, then manually review for residual titles, indirect identifiers and spoilers. The validator rejects known titles case-insensitively but cannot detect all spoilers or prove a grant. Attribution and restrictions are displayed in the app.

The optional `node scripts/anilist-snapshot.mjs OUTPUT.json 500` workflow queries AniList's public GraphQL API for popularity-sorted anime IDs only. **Before running**, verify current API terms, limits, attribution, metadata rights and permitted storage/use. The script waits between pages, stops on HTTP/API errors (including rate limits), and refuses to overwrite output. Output records retrieval date, source and API tie ordering; pages are not an atomic server snapshot and popularity can change during collection. Review the result for stability; complete its rights field manually, and copy it into a prepared pack's `snapshot`. IDs must match cleared pack entries; do not rerank or backfill after matching. Do not scrape or download unlicensed media or commit credentials.

## Manual QA before release

In addition to automated scripts, test mobile and desktop layout, keyboard and screen-reader combobox selection, touch, explicit audio playback, all clue modes and skip/guess edge cases. Verify successful online shell installation followed by offline reload and play, first-visit offline failure, missing/evicted records, corrupt downloads, quota failure, interrupted install, rollback, retry and removal across supported browsers. Test a real approved pack only after rights and attribution review. No browser compatibility or test pass is claimed by this document.
