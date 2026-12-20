# 🔧 v7.3 FIX (build error) — duplicate website/page JsonValue type error

`npm run build` failed at `src/actions/websites.ts` (seoSettings.create):
cloning a DB row spreads Prisma `JsonValue` fields (which may be `null`)
into create inputs that require `InputJsonValue`. Fixed in
`duplicateWebsite` (website languages, page title/slug/seoTitle/
seoDescription, section content, SEO siteTitle/defaultDescription,
menuItem label, mediaAsset altText/variants, location name/address/
phones/emails/openingHours, form fields/notifyEmails/successMessage,
category/tag name/slug) and `duplicatePage` (page + section), via local
`jsonInput()` / `nullableJsonInput()` helpers (JSON null -> Prisma.JsonNull,
SQL null -> Prisma.DbNull for optional Json fields).

Apply: copy files over, then just `npm run build` (no migration, no
regenerate, no reinstall needed). If the build stops on another type
error, paste the full error text.

---
# ✅ UPDATE COMPLETE — kiro-cms v5.0 (copy-over patch)

This zip is your complete `code.zip` with the v5.0 update applied in place.
No rewrite, no removed routes/APIs — every fix is additive and backwards
compatible (old snapshots and published sites keep working).

## Apply (5 minutes)

```bash
# 1. Copy this zip's files over your project root (src/, prisma/, docs/,
#    tailwind/postcss/eslint configs, package.json, README, notes).
# 2. New Theme layout columns (container width, header layout, sticky, footer):
npm run db:migrate            # or: npx prisma migrate deploy
# 3. Regenerate the Prisma client (new Theme fields):
npx prisma generate
# 4. Refresh section types/variants + template (hero image-left etc.):
npm run db:seed               # optional but recommended
# 5. Verify and run:
npm run build
npm run dev
```

Then hard-refresh the browser (Ctrl+Shift+R). In the editor, **publish**
again so live sites receive the new layouts.

> ⚠️ Not included on purpose: `.env` (your zip contained one — rotate those
> secrets if that file was ever shared), `src/generated/prisma` (step 3
> regenerates it), `package-lock.json` (regenerates on install),
> `tsconfig.tsbuildinfo`.

## What was fixed / added (your screenshots → fix)

| Your issue | v5.0 fix |
|---|---|
| No container control, everything squeezed at 1080px | Theme → Layout → **Container width: Boxed 1200 / Wide 1400 / Full width**, plus a per-section **Section width** override in the editor for every section |
| Menu position | Theme → **Header menu: Logo left · menu right / Menu left · logo right / Centered**, per-header override in the editor; sticky header toggle; mobile hamburger menu |
| Hero image on the wrong side / giant stacked stock photo | New hero variants **image-left, image-right, background** + editor **Image position** control on any hero (incl. old `split`). Full width + image-left = edge-to-edge split. Optional badge pill |
| **How to manage section background colours** | Select any section in the editor → **Section background colour**: presets (None/White/Soft grey/Primary tint/Primary/Secondary/Accent/Dark — presets follow your Theme colours) or **Custom colour…** (colour picker + hex like `#f1f5f9`), plus **Text on this background: Auto/Dark/White**. Stored as `content.backgroundColor` / `content.textColor` |
| Services titles cut off, ragged card heights | Cropped uniform images + wrapping titles + bottom-aligned buttons in **both** previews |
| Testimonials showing `""text""` | One layer of quotes stripped in both previews |
| FAQ answers looked empty | First answer opens by default; two-column variant honoured in the published preview |
| Video = grey broken box | YouTube watch/shorts/youtu.be URLs are rewritten to `/embed/…`, Vimeo to its player, mp4/webm play in `<video>` |
| Contact form never appeared | Contact sections now render the **real selected form** (all field types). Published preview posts to new `POST /api/preview/form` → same Forms inbox/validation as the public API |
| No language switcher (schema existed, never rendered) | Header language dropdown in both previews; RTL (`dir="rtl"`) for ar/he/fa/ur… |
| Blog "Read more" dead in editor | Opens a real post view inside the editor preview, with Share buttons (Twitter/X, Facebook, LinkedIn, WhatsApp) |
| Twitter/socials broken (`@handle` dead links, footer had none) | Social URLs normalized (`@handle`, bare handle, protocol-less domain all work); footer gains Menu / Contact / Follow-us columns + copyright line in both previews |
| Washed-out sage headings | Heading colour falls back to dark slate when the secondary colour fails contrast on white |
| Theme page always said "Saved" | Save now checks server results and shows the real error |

## Where the settings live

- **Theme & branding → Layout**: container width, header menu side, sticky
  header, footer layout. These are the site-wide defaults.
- **Editor → select a section → right panel**: *Section width*,
  *Section background colour* + *Text on this background* (every section);
  *Image position* + *Position (heading & buttons)* (hero only);
  *Menu position* + *Sticky header* (header only). Empty/`Auto` always
  means "follow the theme/design default", so nothing moves unless you set it.
- **External frontend (headless)**: see `docs/HEADLESS_API.md` §9 for the
  snapshot contract (`theme.layoutWidth`, `content.width`,
  `content.backgroundColor`, `content.mediaSide`, …) and copy the pure
  helpers from `src/lib/layout.ts` (embed/social/background resolution).

## Demo accounts (after seed)

`superadmin@cms.demo` / `Super@123!` · `client@demo.com` / `Client@123!` ·
`editor@demo.com` / `Editor@123!` · `publisher@demo.com` / `Publisher@123!`

---

## v6.0 addendum — advanced features + load/query optimization

Apply on top of v5.0 exactly like above (copy over, `npm run db:migrate`,
`npx prisma generate`, `npm run build`). The migration only ADDS indexes
(46 of them) — no data changes, safe on a live database.

**Load time:** ETag/304 revalidation on the headless API, sitemap and
preview renderer; the live snapshot JSON is cached in memory for 30s and
validated with one indexed row instead of re-read from the DB on every
request; hero images load eagerly with fetchpriority, all images carry
width/height + async decoding; sections use content-visibility; gzip,
AVIF/WebP and long image caching enabled in next.config.

**Queries:** indexes on every FK/hot path; `buildSnapshot` selects only
needed columns; single-post publishes build the snapshot once (was
twice); slug-uniqueness checks fetch existing slugs once per save.

**New advanced features:** RSS feed (`/api/v1/feed.xml`), site search
(`/api/v1/search?q=`), dynamic OG share images (`/api/v1/og`),
JSON-LD structured data + full OG/Twitter meta in the preview renderer,
and reading-time on blog cards/posts. Details: `docs/HEADLESS_API.md` §10
and the v6.0 entry at the top of `REDESIGN_NOTES.md`.

---

## Addendum — v6.1 menu links + v7.0 landing-page design toolkit

- **Menu links work**: PAGE / POST / SECTION / CATEGORY / URL all
  resolve in the editor preview, the preview renderer and the headless
  API, including dropdown children. Bare domains and internal paths
  (`/contact`) are accepted and normalized; unsafe schemes are blocked.
- **New design sections**: pricing (monthly/yearly toggle), countdown,
  newsletter signup, logo cloud — plus hero video/parallax/stats,
  announcement bar, per-section spacing/animations/background image/
  overlay/dividers/radius/hide/custom-CSS, gradient backgrounds,
  service icons, testimonial stars and a back-to-top button.
- **Apply**: copy over -> `npm run db:migrate` -> `npx prisma generate`
  -> `npm run db:seed` (registers the new section types) ->
  `npm run build`. v7 needs no new migration; seed is required so the
  new section types appear in the editor.

---

## Addendum — v7.1 plan price fix

- Fixes `Invalid prisma.plan.findMany()` on the Clients admin page:
  the missing `Plan.price` column now exists (migration
  `20261220140000_plan_price`, defaults to 0) and is editable on the
  Plans page. Apply with `npm run db:migrate` + `npx prisma generate`.
