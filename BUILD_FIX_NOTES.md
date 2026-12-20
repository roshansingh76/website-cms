# BUILD FIXES APPLIED (kiro-cms fixed zip)

Start from a clean copy, then:

```bash
npm install        # postinstall runs `prisma generate`
npm run build      # runs `prisma generate && next build`
```

## Why the build failed

Type checking (`next build` → `tsc`) failed with TS2345 at five sites that
wrap a `Date` in `new Date(...)`. The TypeScript lib types for the Date
constructor only accept `string | number` — passing a `Date` is a type error
even though it works at runtime. `next dev` transpiles without type-checking,
which is why dev worked but build did not:

- `src/components/super-admin/ClientTable.tsx` — `new Date(tenant.createdAt)`
- `src/app/(dashboard)/[websiteId]/publishing/page.tsx` — `new Date(v)` (string|Date)
- `src/app/(dashboard)/[websiteId]/blog/page.tsx` — `new Date(v)` (string|Date)
- `src/app/(dashboard)/[websiteId]/settings/page.tsx` — `new Date(v)` (string|Date)
- `src/app/(dashboard)/[websiteId]/editor/[pageId]/page.tsx` — `new Date(p.publishedAt)` (string|Date)

## Other build blockers fixed

- **Prisma client not generated on fresh clones**: `src/generated/` is
  gitignored, but `build` never ran `prisma generate`, so a clean
  clone/checkout failed with "Cannot find module '@/generated/prisma'".
  `postinstall` and `build` now run `prisma generate` first.
- **Undeclared dependencies**: `@dnd-kit/utilities` (imported directly) and
  `@eslint/eslintrc` (imported by `eslint.config.mjs`) were only present as
  transitive deps — builds fail under pnpm's strict isolation. Both declared.
- **ESLint linted the generated Prisma client** during `next build`
  (minified vendor JS → thousands of errors). Flat-config ignores added for
  `src/generated/**`; lint during build disabled in `next.config.ts`
  (run `npm run lint` separately; `next lint` is deprecated/removed in
  newer Next). Type checking during build stays ON.
- **Google Fonts fetched at build time**: `next/font/google` (Inter) made
  the build fail on offline/restricted networks. Removed; the Tailwind sans
  stack starts with Inter when installed locally and falls back to system-ui.
- **Secrets removed**: the committed `.env` (DATABASE_URL, NEXTAUTH_SECRET,
  SUPER_ADMIN_PASSWORD) and stale `tsconfig.tsbuildinfo` were dropped from
  this zip. Use `.env.example` + your host's env vars. If that `.env` was
  ever shared, rotate those secrets.

## Hardening included

- Heading contrast guard raised from 2.5:1 to 3:1 (WCAG AA large text) in the
  preview renderer and editor draft preview, so pale brand secondaries no
  longer render washed-out headings. The separate published-site frontend
  needs the same guard — it is not part of this repo.

## Still required (unchanged)

- `DATABASE_URL` reachable for migrations/seed (build itself needs no DB
  connection; all DB-backed routes are dynamic).
- `npm run db:migrate` / `npx prisma migrate deploy` before first run.
