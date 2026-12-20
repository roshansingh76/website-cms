# kiro-cms v7.1 — Smoothness, Query & Build Optimization

This release keeps every v7.0 feature and makes the editor feel instant,
cuts database round-trips in the hottest paths, and brings the build config
up to current Next.js market standard. No behaviour changes except where
noted (duplicate-site folder flattening, capped lists).

## Editor smoothness (the big felt win)

| Problem (v7.0) | Fix (v7.1) |
| --- | --- |
| Countdown section ticked every 1s by re-rendering the **entire 1,445-line preview**, and its interval reset on every keystroke (`useEffect` dep `[items]`, items rebuilt per render) | Tick state moved into a tiny `CountdownUnits` component — only the digits re-render, once a second |
| Every editor state change (save dot, undo stack, …) re-rendered the whole preview because `items`/`menus`/`mediaById`/`logoUrl` were rebuilt inline as new objects each render | All preview props are `useMemo`/`useCallback` in the editor, and `LivePreviewDraft` is wrapped in `React.memo` — preview re-renders only when displayed content changes |
| `previewNonce`/`refreshPreview()` fired after every autosave and structural op — the state was **never read** by the preview, but each bump re-rendered the whole editor | Removed entirely (10 call sites). The preview already derives from local `contents` state |
| Section editor (~43 KB) shipped in the editor's initial bundle | Code-split with `next/dynamic` — shell + preview paint first, panel streams in when a section is selected |
| Navigations waited on the server render with a blank content area | `loading.tsx` skeletons for `(dashboard)` and `(super-admin)` — sidebar paints instantly, content streams in |

## Query optimization

- **Duplicate website**: sections, media folders, media assets, locations
  and forms now copy with one `createMany` each instead of one INSERT per
  row (hundreds of sequential round-trips inside the transaction → one per
  table). Pages/menus/menu-items/categories/tags keep per-row `create`
  because later steps need the new IDs. Bonus fix: copied media folders
  previously kept the **source** site's `parentFolderId` — now flattened.
- **`listWebsites`**: explicit scalar `select` (a list response no longer
  ships `webhookSecret` to the browser) + `take: 500` safety cap.
- **Blog lists**: `postInclude` now selects only needed columns for
  featured image / categories / tags (was full rows incl. `variants` JSON
  on every post in every editor/admin list payload).
- **Scheduled publishes list**: `take: 200` (was unbounded).
- **Dashboard layout**: tenant + website-list + website-context queries
  now run in ONE `Promise.all` instead of context waiting behind the rest.
- **New indexes** (`prisma/migrations/20261221090000_v71_perf_indexes`):
  `ScheduledPublish(status, runAt)` for the cron due-scan,
  `MediaAsset(websiteId, createdAt)` for the media list sort,
  `Website(tenantId, updatedAt)` for website lists,
  `User(tenantId, role)` for team lists,
  `FormSubmission(formId, isRead, submittedAt)` for unread filtering.

Already good in v7.0 and kept: publish-snapshot column selects + 30s live
cache, per-request `React.cache()` guards, parallel editor loaders,
800ms autosave debounce, paginated posts/audit/submissions.

## Build config (market standard)

- `optimizePackageImports: ['lucide-react', 'date-fns']` — tree-shakes the
  two big barrels out of client bundles.
- `serverExternalPackages: ['sharp']`, `reactStrictMode: true`.
- Scripts: `lint` is now `eslint .` (`next lint` is deprecated/removed in
  new Next.js), added `typecheck` (`tsc --noEmit`), `db:generate`,
  `db:migrate:dev`, and `postinstall: prisma generate` so a fresh clone
  builds on Vercel/etc. without a committed generated client.
- `engines.node >= 20.9`, version bumped to 7.1.0.
- **This zip excludes `src/generated/prisma/`** (16.1 MB native binary +
  generated types from the old upload) and `.env`. Regenerate with
  `npm install` (postinstall) or `npm run db:generate`.

## ⚠️ Security note about the old zip

`code-3.zip` / `code-4.zip` contained a real `.env` file. If that zip was
shared anywhere, **rotate the secrets in it** (database password,
`NEXTAUTH_SECRET`/`AUTH_SECRET`, `CRON_SECRET`, SMTP pass). The optimized
zip does not include `.env`.

## Deploy

```bash
npm ci            # postinstall runs prisma generate
npx prisma migrate deploy   # applies v71_perf_indexes
npm run typecheck
npm run build
```

## Known remaining items (deliberately not changed here)

1. **Duplicate website does not copy blog posts** (pre-existing): it copies
   categories/tags but no posts. Fixing needs new-ID mapping for
   post↔category/tag links — recommend per-row creates for posts/links
   only (bounded), keeping the v7.1 `createMany` batches elsewhere.
2. **CSV export of form submissions** loads all rows into memory — fine for
   normal volumes; stream/paginate if a form ever passes ~50k submissions.
3. **Framework upgrade path**: `next@15` + `react@18.3` still works, but
   test-upgrading to latest Next 15.x + React 19 (and adding
   `@next/bundle-analyzer` behind `ANALYZE=true`) is the next market-standard
   step — do it as its own tested release, not bundled with perf fixes.
4. **Serverless cache**: the 30s in-memory live-snapshot cache is per
   instance; on multi-instance serverless, add Redis/Upstash if headless
   read latency at the edge becomes a bottleneck.
5. **Images**: dashboard/preview still use plain `<img>` in places —
   migrating editor thumbnails to `next/image` (already configured for
   AVIF/WebP) is a safe follow-up.

## Verification done for this release

- All 131 TS/TSX files syntax-transformed clean (esbuild).
- Audit re-scan: `memo` 0→1, `next/dynamic` 0→1, `createMany` 0→5,
  `take:` caps 11→15, dead `previewNonce`/`nowTick` state removed.
- Not run here (needs your machine/DB): `next build` + `tsc --noEmit` —
  commands above; nothing in the diff changes public APIs or types.
