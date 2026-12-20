# v7.2 — Clients page no longer crashes on `prisma.plan.findMany()`

- v7.1 added `Plan.price` + migration, but the super-admin Clients page
  still selected `price`, so any deployment that had not yet run
  `db:migrate` + `prisma generate` kept throwing
  "Invalid `prisma.plan.findMany()` invocation" (unknown field / missing
  column) and admin could not view clients.
- Fix: the Clients page query no longer selects `price` at all (only
  `id, name, maxWebsites, maxSubUsers`), and `AdminClients` treats
  `price` as optional (shown only when a positive value is loaded).
  The page now works with OR without the v7.1 migration applied.
  Price itself remains stored/editable via the Plans page
  (`listPlans()` full-row read) once migrated.
# v7.1 — Fix: invalid `prisma.plan.findMany()` (unknown field `price`)

- The super-admin Clients page selected `price` on Plan and
  `AdminClients` used `Pick<Plan,'price'>` + `$${p.price}/mo`, but the
  Plan model had no `price` column, so Prisma threw
  "Invalid `prisma.plan.findMany()` invocation: Unknown field `price`".
- Fix: added `Plan.price Int @default(0)` (migration
  `20261220140000_plan_price`, additive — existing plans become free),
  wired through seed, `CreatePlanSchema`/`UpdatePlanSchema`,
  `updatePlan` (data + audit) and the Plans admin page (Price column +
  form field). **Run `npm run db:migrate` + `npx prisma generate`**
  after copying this update or the generated client will not know the
  new field.
# v7.0 — Landing-page design toolkit (on top of v6.1)

- **New section types** (seed registers them; run `npm run db:seed`):
  `pricing` (plans list: name, priceMonthly, priceYearly, features,
  highlight, CTA button — monthly/yearly toggle), `countdown`
  (heading/body/targetDate/button — live ticking boxes), `newsletter`
  (posts to a chosen Form, honeypot + first-email-field auto-pick),
  `logo-cloud` (text/image logos, marquee or grid).
- **Hero upgrades**: `video` variant (autoplay muted loop mp4/webm with
  poster image fallback), `parallax` background toggle, `stats` list
  (value+label with count-up animation when scrolled into view).
- **Header**: optional announcement bar (`announcementText`/href/label).
- **Per-section Design options** (SectionEditor, stored as `content.*`
  extras — no migration needed): vertical padding (none/sm/md/lg/xl),
  entrance animation (fade/slide/zoom), background image + overlay
  opacity (auto darkens text), wave divider, corner radius, hide on
  mobile/desktop, custom CSS scoped to `#section-<id>`.
- **Gradient backgrounds**: `gradient`, `gradient-dark`,
  `gradient-sunset` presets resolve from theme colours in
  `resolveSectionBackground()` (both renderers + headless API).
- **Services icons** (`icon` field: name like `code` or a literal emoji)
  and **testimonial star ratings** (`rating` 1-5). **Back-to-top** button
  (footer `showBackToTop`, default on).
- Both renderers updated identically: `src/app/api/preview/route.ts`
  (vanilla FX script: billing toggle, parallax, count-up) and
  `LivePreviewDraft.tsx` (React state). No DB migration in v7.

# v6.1 — Menu/button links actually work everywhere

- All five menu kinds (PAGE/POST/SECTION/CATEGORY/URL) resolve in the
  editor draft, the `/api/preview` renderer and the headless API;
  dropdown children now render (hover on desktop, stacked on mobile).
- Draft preview: PAGE clicks switch the edited page, SECTION scrolls
  (or cross-page navigates), CATEGORY filters the blog, POST opens the
  post; external links open in a new tab. `listSectionIndex` action +
  Navigation-page SECTION picker so editors can link to any section.
- URLs: `normalizeMenuUrl()` accepts bare domains (`example.com/x` ->
  https), internal paths (`/contact`, `/services`) and `#anchors`, and
  blocks `javascript:`/`data:`/`vbscript:` schemes. Blog deep links
  (`/blog/<slug>`, `/category/<slug>`, `?category=<id>`) resolve in the
  preview renderer. Section alias ids (`#contact`, `#services`, ...).
# v6.0 — Advanced features + load/query optimization (on top of v5.0)

- **DB indexes (migration `20261220130000_v60_indexes`)**: `@@index` on every
  foreign-key / hot lookup path (Page, Section, Post, PublishVersion,
  FormSubmission, MenuItem, MediaAsset, ...). Previously only @unique fields
  were indexed, so editor lists and snapshot builds seq-scanned big tables.
- **`buildSnapshot` query trim**: explicit `select` on website/template/theme/
  seoSettings, pages+sections (savedSection was fetched whole), posts joins,
  menus, locations, forms, redirects, media — only mapped columns are read.
- **Headless API load win**: `getLiveSnapshot` now validates a 30-second
  in-memory cache with ONE cheap indexed row (versionNumber/publishedAt)
  instead of re-reading the full snapshot JSON on every request.
- **`publishSingle` builds the snapshot once** (post status is flipped before
  the build; previously two full 10-query builds ran for a single post).
- **Slug resolution hoisted**: post/category/tag slug checks fetch existing
  slugs once per save instead of once per candidate per language.
- **ETag / 304 revalidation**: headless JSON (`/api/v1/*`), sitemap.xml,
  feed.xml and the preview renderer answer `If-None-Match` with a bodyless
  304. Token preview links are privately cacheable for 15s; editor session
  previews stay `no-store`. Security headers (nosniff, referrer-policy) added.
- **Faster first paint**: hero/featured images get `fetchpriority=high` +
  `loading=eager`, all images get width/height (no CLS) + `decoding=async`,
  sections use `content-visibility:auto`, and `next.config` enables gzip,
  AVIF/WebP next/image formats, long image cache TTL and global headers.
- **SEO/share upgrade in `/api/preview`**: meta description, Open Graph +
  Twitter cards, theme-color, JSON-LD (WebSite / BlogPosting) and a
  generated OG image (`GET /api/v1/og`) when no share image is set.
- **Reading time** (`readingMinutes` in `src/lib/layout.ts`) on blog cards
  and post detail in both renderers.
- **New headless endpoints**: `GET /api/v1/feed.xml` (RSS 2.0),
  `GET /api/v1/search?q=` (snapshot search with snippets), `GET /api/v1/og`
  (dynamic 1200x630 share image from the published snapshot; public by
  design — renders only already-public published data).
- Apply: copy over project -> `npm run db:migrate` -> `npx prisma generate`
  -> `npm run build`. No data migration needed beyond the new indexes.
# Project CMS — Dashboard Redesign Patch

> **v5.0 — complete layout update (container/full-width, menu L/R, hero image-left,
> section backgrounds, real contact form, language switcher, Twitter/X, blog detail):**
> 1. **Container possibilities everywhere.** Theme → Layout → Container width:
>    Boxed 1200 / Wide 1400 / Full width (`Theme.layoutWidth`, new migration
>    `20261220120000_theme_layout`). Any section can override it in the editor
>    (**Section width** control, stored as `content.width`). No more hardcoded 1080px.
> 2. **Header: menu left / right / center + sticky + mobile menu + language switcher.**
>    Theme → Header menu (`headerLayout`: logo-left | logo-right | centered) and
>    Sticky header toggle; per-header overrides in the editor (Menu position,
>    Sticky). The `showLanguageSwitcher` schema flag now actually renders a
>    language dropdown in BOTH previews (previously never rendered). RTL
>    languages (ar/he/fa/ur…) get `dir="rtl"`.
> 3. **Hero: image LEFT / RIGHT / BACKGROUND.** New variants `image-left`,
>    `image-right`, `background` (full-bleed photo + overlay), or the editor's
>    **Image position** control (`content.mediaSide`) on any hero incl. old
>    `split`. Width = Full width + image-left/right = edge-to-edge split hero.
>    Optional Badge pill (`content.badge`).
> 4. **Section background colours (new).** Editor → select any section →
>    **Section background colour**: presets (None / White / Soft grey / Primary
>    tint / Primary / Secondary / Accent / Dark — presets follow the Theme
>    colours) or **Custom colour…** with a colour picker + hex field. Stored as
>    `content.backgroundColor`; **Text on this background** = Auto (readable
>    colour chosen by contrast) / Dark / White (`content.textColor`). Applies
>    to all wrapped sections; header/footer/CTA-banner keep their theme colours.
> 5. **Contact form now renders** in both previews with every field type
>    (honeypot + file upload included). Editor preview validates + shows the
>    success message; the published preview posts to the new
>    `POST /api/preview/form` (preview-token/session protected, same
>    validation + Forms inbox as `/api/v1/forms/:id`).
> 6. **Blog detail in the editor preview** — Read more and POST menu links now
>    open the real post (with Share: Twitter/X, Facebook, LinkedIn, WhatsApp)
>    instead of dead `#` links. Share row also added to `/api/preview?post=`.
> 7. **Video embeds fixed.** Pasted YouTube watch/youtu.be/Shorts URLs are
>    rewritten to `/embed/ID`, Vimeo to the player, mp4/webm to `<video>`
>    (new `normalizeEmbedUrl` in `src/lib/layout.ts`) — the grey broken-box
>    bug from the screenshots. Lazy loading everywhere; broken images hide
>    themselves instead of showing a broken-icon box.
> 8. **Published-preview parity** (`/api/preview`): about/services/gallery/
>    testimonials/team/FAQ/CTA/footer now honour their variants and cropped
>    card images like the draft preview (fixes ragged rows, clipped titles
>    and doubled testimonial quotes in the screenshots). Footer gains menu,
>    normalized socials (Twitter/X — `@handle` works) and a copyright line.
> 9. **Headings** fall back to dark slate when the secondary colour is too
>    light to read on white (the washed-out sage headings in the screenshots).
> 10. **Theme page Save no longer lies:** it checks both server results and
>     shows the real error instead of always saying "Saved".
>
> Apply: copy the `src/` tree + `prisma/` over your project, then
> `npx prisma migrate deploy && npx prisma generate && npm run build`
> (or `npm run db:seed` to refresh section types/variants). Hard-refresh.
> Old snapshots/published sites keep working — every new field is optional
> with a boxed/logo-left default. Files: `src/lib/layout.ts` (new),
> `src/lib/contrast.ts`, `src/lib/i18n.ts`, `src/lib/snapshot.ts`,
> `src/actions/theme.ts`, `src/actions/websites.ts`,
> `src/components/editor/LivePreviewDraft.tsx`, `SectionEditor.tsx`,
> `src/app/api/preview/route.ts`, `src/app/api/preview/form/route.ts` (new),
> editor + theme pages, `prisma/schema.prisma`, migration
> `20261220120000_theme_layout`, `prisma/seed.ts`.
>

> **v4.2 fixes — minimal hero image missing; hero buttons/text alignment:**
> 1. **Minimal hero now shows its Background image.** The minimal variant
>    branch rendered text+buttons only and never used the uploaded image —
>    now it appears below the buttons (same contained 720px / 16:9 crop as
>    the centered hero), in both the editor draft preview and the published
>    preview page. No image set = unchanged text-only hero.
> 2. **Hero position control (Left / Center / Right).** Selecting a Hero
>    section in the editor now shows a “Position (heading & buttons)”
>    dropdown under its fields. It shifts the heading, subheading and
>    buttons left, center or right — works for every hero design (split,
>    centered, minimal). **Auto** (default) keeps each design’s built-in
>    position: split = left, centered/minimal = center. Stored as
>    `content.align` in the section JSON (server validation ignores extra
>    keys, so no action/migration changes were needed).
>
> Copy over: `src/components/editor/SectionEditor.tsx`,
> `src/components/editor/LivePreviewDraft.tsx`,
> `src/app/(dashboard)/[websiteId]/editor/[pageId]/page.tsx`,
> `src/app/api/preview/route.ts`. No restart — hard-refresh. Then Publish
> so the live/preview site gets the new alignment.
>
> **v4.1 fixes — menu reorder & section reorder:**
> 1. **Sections can now be reordered reliably.** The editor panel only allowed
>    dragging a tiny grip handle (easy to miss; the row click just selects).
>    Each section row now also has **↑ / ↓ move buttons**, drag starts after a
>    small 4px movement (so clicks still select cleanly), and the grip has a
>    bigger hit area. If the server ever rejects a reorder, the panel now
>    reloads the saved order instead of optimistically showing a position
>    that was never saved.
> 2. **Menus can now be drag-reordered** (grip handle on each row, same
>    sortable behaviour as sections) in addition to ↑ / ↓, which are bigger.
> 3. **Menu save no longer flattens dropdowns:** `parentItemId` was dropped
>    when loading/saving items, turning dropdown children into top-level
>    items on every save. It is now preserved end-to-end.
> 4. **Reorder failures are no longer silent:** the Navigation save checks
>    the `reorderMenuItems` result instead of always showing “Saved”, and
>    each menu shows an **“Unsaved changes”** indicator after any move/edit
>    until you click Save menu — moves no longer appear to vanish when you
>    navigate away without saving.
>
> Copy over: `src/components/editor/SectionPanel.tsx`,
> `src/app/(dashboard)/[websiteId]/editor/[pageId]/page.tsx`,
> `src/app/(dashboard)/[websiteId]/navigation/page.tsx`. No restart —
> hard-refresh. Tip: after reordering sections or menus, Publish so the
> live/preview site picks up the new order.
>
> **v4.0 — Domain, SSL & integrations (was entirely missing):**
> Your schema has no domain/SSL certificate fields — this CMS is headless:
> the public site lives on your own domain/frontend, and this panel serves it
> content via API key + publish webhook. SSL for the CMS’s own domain comes
> from your hosting (nothing to upload here); for your public domain you
> enable HTTPS at your frontend host (Vercel/Netlify/Cloudflare…). What was
> genuinely missing — and is now built — is the whole connection layer:
> 1. **Domain & SSL section** (Website settings): public site URL field
>    (bare domains auto-get `https://`, validated + normalized server-side),
>    HTTPS status pill, “Open site” link, and a 4-step connection checklist.
> 2. **Publish webhook:** URL + secret fields now actually save (the DB
>    columns existed but no action accepted them — `webhookUrl`/
>    `webhookSecret` added to `updateWebsite`, owner-only), with a Generate
>    button. Your frontend receives the HMAC-signed POST after each publish.
> 3. **Headless API keys:** new `createApiKey` / `listApiKeys` /
>    `revokeApiKey` actions (owner-only; only the SHA-256 hash is stored).
>    Create a key in Website settings → copy it once (shown a single time)
>    → use it server-to-server in your frontend against `/api/v1`. Keys list
>    shows prefix, created/last-used dates and Active/Revoked status.
>
> Copy over: `src/actions/websites.ts`,
> `src/app/(dashboard)/[websiteId]/settings/page.tsx`. No restart, no
> migration needed (all columns already existed) — hard-refresh.
>
> **v3.9 fixes — Publishing + Preview not working; Team panel redesign:**
> 1. **Publishing page rewritten (client component).** The original used inline
>    server actions and discarded every result: Publish failures were silent
>    (“nothing happens”), success was never confirmed, and the version list
>    could look stale. Now Publish/Unpublish/Rollback show clear success or
>    error banners, buttons show busy states, and the status card shows the
>    website status plus the latest live version.
> 2. **Preview links actually usable.** “Preview link” previously created a
>    token and threw the URL away. Now the generated URL is displayed with
>    Copy + Open buttons and its expiry (7 days). There is also an
>    “Open draft preview” button (signed-in session, no token needed).
> 3. **Missing publishing controls added:** Unpublish (when live),
>    Maintenance mode on/off, and **Scheduled publishes** (date/time +
>    website/page/post target, list + cancel) — the backend actions and cron
>    endpoint existed but had no UI. Rollback now asks for confirmation and
>    reports its result; the “By” column no longer shows a bare user ID
>    without context (“User #id”).
> 4. **Team panel redesigned** (same actions/logic): preset picker is now
>    four selectable cards (Viewer/Editor/Publisher/Custom) with plain
>    descriptions; the permission matrix uses segmented No-access/View/Edit
>    controls per module instead of nine dropdowns; websites are toggle
>    chips; members are cards with initial avatars, per-website access chips
>    (preset + “Can publish” badges), member count, and a clear
>    Edit-access / Apply-preset / Remove action row; invitations show avatar,
>    email and expiry date. Load errors are now surfaced instead of a silent
>    empty list.
>
> Copy over: `src/app/(dashboard)/[websiteId]/publishing/page.tsx`,
> `src/components/account/TeamPanel.tsx`. No restart needed — hard-refresh.
> Note: publishing itself (snapshot + versions + webhook) and the
> `/api/preview` token logic were already correct in the backend; the page
> was hiding their results.
>
> **v3.8 fixes — preview layout glitches visible in screenshots (services/team/testimonials):**
> 1. **Uniform card images.** Services, Team and Gallery photos rendered at
>    natural size, so rows were ragged (tall/short cards) and service titles
>    clipped (“Web Development Bui…”). All card images are now cropped to a
>    fixed height (`object-fit: cover` — services 150px, team 220px, gallery
>    180px) and card titles are block elements that wrap inside the card.
> 2. **No more double quote marks** on testimonials (`“"text"”` → `“text”`):
>    one layer of surrounding quotes is stripped before rendering.
> 3. **No horizontal clipping on phone/tablet preview widths** (the clipped
>    “The People…” heading): grids now use `minmax(min(px,100%),1fr)` and the
>    preview pane hides horizontal overflow.
> 4. Header logo slightly larger (40px tall, up to 260px wide) in both the
>    editor preview and `/api/preview`.
>
> Copy over: `src/components/editor/LivePreviewDraft.tsx`,
> `src/app/api/preview/route.ts`. No restart — hard-refresh.
>
> **v3.7 fixes — Add Page, Blog list, blog detail, blog listing/detail views:**
> 1. **“New page” works.** The Pages page was a server component whose button
>    had no handler at all, and load errors were swallowed as an empty list.
>    It is now interactive: create form (title, optional slug — blank = auto
>    from title, parent page, set-as-home, show-in-menu, add-to-header-menu),
>    server errors shown (e.g. plan page limit), then straight into the new
>    page's editor. Duplicate and Delete buttons are wired too (Delete asks
>    first; the 404 page can't be deleted, matching the backend rule).
> 2. **Blog detail (`/blog/new` + `/blog/<id>`) works.** Creating a post was
>    impossible: “New post” opened a blank Edit form whose Save silently did
>    nothing. Now New post → create mode (Save = Create post, then continues
>    as Edit), existing posts save normally, and there are working **Publish**
>    and **Delete** buttons plus a status badge with a draft warning (drafts
>    don't appear in listings until published). The featured-image dropdown
>    filter is fixed (`IMAGE`/`SVG` enum values, same bug as the Media page),
>    categories/tags/media now load even when creating, and you can **add
>    categories/tags inline** (there was previously no way to create them
>    anywhere in the UI).
> 3. **Blog list shows real data + actions.** Load errors are no longer
>    disguised as “No posts yet”, author shows the author *name* (was the raw
>    user ID number), categories + slug are shown, and Publish/Delete work
>    from the list.
> 4. **Blog Listing cards + post detail in previews.** Editor-preview cards
>    now show featured image, date, excerpt and Read more (same in the
>    `/api/preview` renderer), and “Read more”/POST menu links open a real
>    post detail view (`?post=<slug>` — title, image, author/date, body)
>    inside the site header/footer. Preview menu links (PAGE/POST/URL) now
>    navigate instead of always pointing at `#`.
>
> Copy over: `src/app/(dashboard)/[websiteId]/pages/page.tsx`,
> `src/app/(dashboard)/[websiteId]/blog/page.tsx`,
> `src/app/(dashboard)/[websiteId]/blog/[postId]/page.tsx`,
> `src/components/editor/LivePreviewDraft.tsx`,
> `src/app/(dashboard)/[websiteId]/editor/[pageId]/page.tsx`,
> `src/app/api/preview/route.ts`. No restart needed — hard-refresh.
>
> **v3.6 fixes — logo not showing in header, hero photo too big:**
> 1. **Logo now shows in the preview header.** The editor reads your website's
>    `logoLightId`/`logoDarkId` (Website settings → Logo & favicon, v3.2) and
>    passes the logo image to the header, instead of always showing the site
>    name as text. If no logo is uploaded yet you still see the name — upload
>    one in Website settings and it appears here (and in `/api/preview`
>    shared-preview links, patched the same way). A missing/broken logo file
>    falls back to the name text automatically. Footer keeps the name text
>    (dark background).
> 2. **Hero image is contained and cropped.** Centered hero photos are now
>    capped at 720px wide with a 16:9 crop; split hero photos fill their
>    column at 4:3. Previously the photo rendered at natural size across the
>    full width, which looked like a giant stock image. The published-preview
>    renderer (`/api/preview`) got the same logo + hero-variant treatment.
>
> Copy over: `src/components/editor/LivePreviewDraft.tsx`,
> `src/app/(dashboard)/[websiteId]/editor/[pageId]/page.tsx`,
> `src/app/api/preview/route.ts`. No restart needed — hard-refresh the editor.
>
> **v3.5 fixes — header/footer links not showing, hero design, blog in a page:**
> 1. **Header/Footer menu links now render in the live preview.** The editor
>    loads your real Header/Footer menus (`getMenu`) and passes them to
>    `LivePreviewDraft`; PAGE items resolve to real page paths. Footer also
>    renders your footer menu links, **social link pills** (Footer section →
>    Social links) and the primary location. Previously the preview only
>    showed the site name + button, so Navigation changes looked lost.
> 2. **Hero (and other sections) honour their design variant.** Split hero
>    is now a two-column text | photo layout instead of text over a giant
>    stacked image; centered/minimal heroes are centred; About reverse,
>    Services list/cards, Gallery carousel, Testimonials/Team list, FAQ
>    two-column and CTA banner variants also render distinctly. (Your
>    `/api/preview` renderer ignores variants and always stacks — the
>    editor preview now shows the design you actually picked in the
>    Variant dropdown. The published site is rendered by your external
>    frontend from snapshot data, which includes each section's variant.)
> 3. **Blog Listing shows real posts**, filtered by the category you pick —
>    and the raw "Category ID" text box is now a **category dropdown**
>    (same for Contact's Form ID → form dropdown). To put a blog on a page:
>    Blog module → create posts + assign categories → Editor → Add section →
>    Blog listing → choose Category (or All) + posts per page. Tags are
>    per-post labels managed in Blog; the listing section filters by
>    category (that's what your schema/published renderer support).
>
> Copy over: `src/components/editor/LivePreviewDraft.tsx`,
> `src/components/editor/SectionEditor.tsx`,
> `src/app/(dashboard)/[websiteId]/editor/[pageId]/page.tsx`.
>
> **v3.4 fixes — Media library: no thumbnails, no delete, no URL:**
> 1. **Thumbnails fixed.** The grid tested `fileType.startsWith('image/')`,
>    but your stored values are `IMAGE`/`SVG`/`PDF` — so every photo fell
>    into the text-placeholder branch (the grey "IMAGE" tiles in your
>    screenshot). The check now matches `IMAGE` and `SVG` too. Files whose
>    bytes are missing on disk show a "File missing on server" state
>    instead of a broken-image icon.
> 2. **Delete added** (trash icon on every tile), using your existing
>    `deleteMediaAsset`: if the file is used somewhere (logo, favicon, blog
>    cover, section…), you're shown exactly where, and only then asked to
>    confirm a force-delete that clears those references.
> 3. **URL actions added**: open full-size (eye) and Copy URL (absolute
>    link, ready to paste anywhere) on every tile, plus file type / size /
>    dimensions under the filename.
>
> Copy `src/app/(dashboard)/[websiteId]/media/page.tsx` over — done.
> Note: files are served from `public/uploads/<websiteId>/` on disk; if a
> tile says "File missing on server", the DB row exists but the file was
> deleted/moved (safe to delete the row with the trash button).
>
> **v3.3 fixes — editor media/photo + link/menu experience:**
> 1. **Image fields are now a real picker** (`SectionEditor.tsx`): thumbnail
>    preview of the current image, **Choose image** opens a searchable
>    thumbnail grid of your media library, **Upload new** uploads a photo
>    straight from the editor (same `/api/media/upload` endpoint; the file
>    also lands in Media), plus paste-URL fallback and Remove. Stored
>    format unchanged (media ID string or URL) — no content migration.
>    Previously it was a filename dropdown + a raw "Media ID or URL" text
>    box with no preview, so the hero in your screenshot showed no photo.
> 2. **Button/link fields are now a link picker**: No link / Page on this
>    site (dropdown of your actual pages) / Web address / Email / Phone /
>    Anchor — instead of guessing `/path` strings. The editor page loads
>    your pages and passes them in; right panel widened (w-72 → w-80).
> 3. **Navigation page rebuilt**: items link via picker to Page / Blog post /
>    Blog category (stored as proper `linkType` + `targetId`) or a validated
>    absolute Web address (+ open-in-new-tab). Fixes three original bugs:
>    relative `/path` URLs were saved as URL items and failed the server's
>    URL validation silently; deleted items were never deleted on the server
>    (they reappeared); the "drag handle" did nothing — now ↑/↓ reorder +
>    `reorderMenuItems`. Save errors are shown; menu id 0 guard added;
>    non-English label translations are preserved.
>
> Copy these files over (no restart needed):
> `src/components/editor/SectionEditor.tsx`,
> `src/app/(dashboard)/[websiteId]/editor/[pageId]/page.tsx`,
> `src/app/(dashboard)/[websiteId]/navigation/page.tsx`.
>
> **v3.2 fixes — Website settings "can't upload logo":**
> The original `[websiteId]/settings` Logo & favicon boxes were static
> placeholders — dashed divs containing the word "Upload", with no
> `<input type="file">` and no handler, so clicking them did nothing.
> v3.2 ships a wired-up `settings/page.tsx`:
> 1. Each slot (Logo light / Logo dark / Favicon) is a real file picker
>    (click or drag-and-drop), accepting PNG/JPG/WebP/GIF/SVG — the formats
>    your storage layer validates by magic bytes (`.ico` is not supported;
>    use square PNG/SVG for favicon).
> 2. Uploads go through your existing `POST /api/media/upload`, then
>    `updateWebsite({ logoLightId | logoDarkId | faviconId })` — both
>    already existed and needed no backend changes. Uploaded files also
>    appear in Media and count toward plan storage.
> 3. Current logo/favicon (if set) shows an instant preview; Replace by
>    picking a new file, Remove clears the reference. Upload errors from
>    the server (format, plan storage limit, permissions) now surface in
>    the UI instead of failing silently. Also fixed Save: it previously
>    showed "Saved" even when the server rejected the update.
>
> Note: setting logos is owner-only by your existing design
> (`updateWebsite` requires the CLIENT role; the upload itself requires
> media EDIT). No restart needed — copy the one settings file over.
>
> **v3.1 fixes — `GET /1/overview 404` (apply these even if v3 runs):**
> Your app never had an overview route — v1's patched Sidebar invented an
> `/overview` link, so clicking Overview (or a website in the Sidebar
> switcher) 404'd. v3.1 adds the missing pages instead of removing the link:
> 1. **New `src/app/(dashboard)/[websiteId]/overview/page.tsx`** — the real
>    website home: status, content counts, permission-filtered module
>    cards, publish state, recently edited pages with Edit links.
> 2. **New `src/app/(dashboard)/[websiteId]/page.tsx`** — `/[websiteId]`
>    now redirects to `/[websiteId]/overview` instead of 404ing.
> 3. **`website.domain` → `website.siteUrl`** in `(dashboard)/page.tsx`
>    search filter and `(dashboard)/layout.tsx` TopBar subtitle. Your
>    Website model has no `domain` field (that's `siteUrl`) — the old code
>    was a type error and would crash the dashboard search at runtime.
>
> Everything else in v3 (numeric session IDs, Team & access, editor locks)
> is unchanged. No dev-server restart needed for new pages, but restart
> anyway if you copy the whole zip.
>
> **v3 fixes — "client can't manage users / site editor not working" (read this first):**
> Root cause found in your source: `SessionUser.id` / `tenantId` were **strings**
> (adapted for NextAuth), but every Prisma `Int` field and comparison expected
> **numbers**. So `createdBy: user.id`, `tenantId: owner.tenantId`, page-lock
> `userId`, and `website.tenantId === user.tenantId` all failed at runtime:
> inviting a sub-user threw a Prisma type error (hidden behind "Something went
> wrong"), team lists came back empty, the editor always thought *another user*
> held the page lock (number `2` !== string `"2"`), and 2FA self-checks failed.
> 1. **`src/types/index.ts` + `src/lib/guards.ts`** — internal `SessionUser`
>    ids are numbers again (the NextAuth JWT session still uses strings;
>    guards parse it once). This single change fixes invites, team lists,
>    permission edits, page locks, theme/section/page creates and owner
>    checks app-wide — no action files needed changing.
> 2. **Team & access is now in the Sidebar** (account owners only) linking to
>    `/settings?tab=team`. It still lives on the Settings page — it was just
>    undiscoverable before. `TeamPanel` also gains a **Viewer preset**
>    (all modules VIEW), a loading state, and **Copy invite link** on pending
>    invitations.
> 3. **Editor lock release fixed** (`editor/[pageId]/page.tsx`): the unmount
>    cleanup captured the first render's `pageId` (`null`), so locks were
>    never released and the editor stayed read-only. Cleanup now releases via
>    a ref, plus a `pagehide` listener for tab closes; if the live lock is
>    actually yours, editing continues. All editor loaders are also
>    individually guarded so one failure (e.g. theme) can't abort the load.
> 4. Sidebar `Languages` link typing fixed (it referenced a non-existent
>    module key — a type error under `next build`); Languages is owner-only.
>
> After copying v3 over your project: **restart the dev server**, hard-refresh.
> If a stale "another user is editing" banner still shows once, either wait
> for the 15-minute lock expiry or clear it in your DB:
> `DELETE FROM "PageLock";` (locks are advisory — safe to clear when nobody
> is genuinely editing).
>
> **v2 fixes (read this first if you applied v1):**
> 1. **Doubled sidebar/topbar fixed.** v1 rendered the app shell in *both*
>    `(dashboard)/layout.tsx` and `(dashboard)/[websiteId]/layout.tsx`, and
>    because the second nests inside the first you got two sidebars and two
>    topbars. v2 renders the shell **once** in `(dashboard)/layout.tsx`
>    (branching on the `x-pathname` header); `[websiteId]/layout.tsx` is now
>    pass-through validation only. `middleware.ts` also now sets
>    `x-pathname` as a *request* header (v1 set it on the response, which
>    layouts can never read).
> 2. **No iframe in the editor.** The old `LivePreview` iframe + remount-on-save
>    is replaced by `LivePreviewDraft`, which renders the draft directly from
>    editor state — updates are instant while typing, click a preview section
>    to select/edit it. The editor page is patched accordingly (6 small,
>    surgical changes; all your autosave/locks/undo logic untouched).
> 3. Refreshed `(auth)/layout.tsx` (KiroCMS branding) and Super Admin
>    read-only website nav in the Sidebar.
>
> After copying v2 over your project, **restart the dev server** (middleware
> changed) and hard-refresh the browser (Ctrl+Shift+R).

Drop-in replacement files for your existing Next.js 15 codebase (`kiro-cms`).
Copy the `src/` tree from this zip over your project root — every file keeps
your original APIs, actions, Prisma schema and routes. No schema migration
is required.

Companion piece: the live **redesigned dashboard prototype** (in the Perchance
generator) is the clickable reference implementation of this design. Demo
accounts there match your seed data.

---

## Why it felt slow / confusing — diagnosis & fixes

| # | Problem (verified in your source) | Fix in this patch |
|---|---|---|
| 1 | **No logout anywhere.** `signOut` was exported from `lib/auth.ts` but never rendered or called — not in `Sidebar.tsx`, not in the admin layout, not in Settings. | `Sidebar` now has a permanent user footer (avatar, name, email, role pill) with a clear **Sign out** button, and the new `TopBar` user menu has a second Sign out entry. Both call `signOut({ callbackUrl: '/login' })`. Every layout (dashboard, website, super-admin) uses them. |
| 2 | **No `middleware.ts`.** The dashboard layout read an `x-pathname` header that nothing set (Sidebar active state always `/`), and auth redirects happened inside layouts *after* DB queries (waterfall). | New `src/middleware.ts` + edge-safe `src/lib/auth.config.ts`: JWT-only route guard (unauthenticated → `/login?callbackUrl=…`, `/admin` → Super Admins only, signed-in users bounced off `/login`), sets `x-pathname`. The config is split out because middleware runs on the Edge and cannot import Prisma/bcrypt. |
| 3 | **`requireUser()` hit the DB uncached on every action**, then website + site-access loaded sequentially (3+ queries per click). The website layout also called the `getWebsite()` *server action*, re-running all of that inside a `run()` wrapper before the page's own queries. | `lib/guards.ts`: all loaders wrapped in React `cache()` (per-request memoization — layout, page and guards now share **one** user/website/access query per request), independent loads parallelized with `Promise.all`, and a single `getWebsiteContext()` for layouts. Freshness semantics unchanged: cache lives only within the request, so suspensions/role changes still apply on the next request. |
| 4 | **Render-blocking font.** `globals.css` started with `@import` of Google Fonts — a blocking external request on every page. | `next/font` (Inter, `display: swap`, self-hosted) in `app/layout.tsx`; `@import` removed; Tailwind `font-sans` pointed at `--font-inter`. |
| 5 | **Confusing login.** The 2FA field appeared on the first password keystroke; wrong password, wrong 2FA code and suspended accounts all showed "Invalid email or password"; success did `window.location.href = '/'` (full reload, deep links lost). | Proper **two-step login**: step 1 verifies the password via `previewLogin()` (new `actions/login-preview.ts`); step 2 (authenticator code) is shown **only** if the account has 2FA on, using a signed 2-minute step-1 token (`lib/login-step-token.ts`) so the password is not bcrypt-compared twice. Distinct, accurate error messages; Caps-Lock hint; `?callbackUrl=` honored (external URLs refused); client-router navigation. `authorize()` keeps a legacy single-step path, so direct API callers are unaffected. |
| 6 | **Create Client didn't exist in the UI.** `createClientAccount()` existed, but `admin/clients/page.tsx` only rendered a table — and passed **no handlers** to `ClientTable`, so View/Suspend buttons were dead. Worse, `ClientTable` compared `status === 'active'` while the enum is `ACTIVE`, so it always showed "Activate". | New `AdminClients` client component: **Create client** modal (company, owner name/email, plan select with limits, generated temporary password with regenerate + copy, shown once on success), wired View (`/admin/clients/[id]`) and Suspend/Reactivate (confirmation dialog → existing actions). `ClientTable` status checks fixed to the enum values. |
| 7 | **Sidebar ignored permissions.** Sub-users saw every module (and hit guard errors), Super Admins had no platform nav in the sidebar, and there was no user identity anywhere. | `Sidebar` accepts effective `permissions` + `canPublish` (from `getWebsiteContext()`): `NONE` modules are hidden, `VIEW` modules get a VIEW badge, Publishing gets a LOCKED badge when the member cannot publish. Super Admins get Platform nav (Overview/Clients/Audit) + read-only client websites. Active state uses `usePathname()`. |
| 8 | **No mobile navigation / no top bar.** Layouts were desktop-only; the website layout had a bare name header. | New `TopBar` (client): breadcrumb title, ⌘K global search (filters the dashboard list via `?q=`, wired in the patched dashboard page), notifications button, user menu (profile/settings/sign out), and a mobile drawer containing the same Sidebar. |

### Deliberately unchanged
- **bcrypt cost (12 rounds)** stays — it's a security control, roughly
  200–400 ms. With (3) and (5) fixed, login/navigation no longer *feels* slow.
- Prisma schema, server actions, plan limits, audit logging, 2FA (TOTP),
  invitation flow — all reused as-is.

---

## Files in this patch

| File | Change |
|---|---|
| `src/middleware.ts` | **New.** Edge route guard + `x-pathname`. |
| `src/lib/auth.config.ts` | **New.** Edge-safe NextAuth config (callbacks, `authorized`). |
| `src/lib/auth.ts` | Providers only; 7-day session; `lastLoginAt` via sign-in event; step-1-token path in `authorize()`. |
| `src/lib/guards.ts` | `cache()`-deduped loaders, parallel loads, new `getCurrentUser()` / `getWebsiteContext()`. Same exported guard APIs. |
| `src/lib/login-step-token.ts` | **New.** HMAC step-1 token (2 min) for two-step login. |
| `src/actions/login-preview.ts` | **New.** `previewLogin()` — password check without a session. |
| `src/app/(auth)/login/page.tsx` | Two-step UI, distinct errors, `callbackUrl`, Caps-Lock hint, no full reload. |
| `src/app/layout.tsx` + `src/app/globals.css` + `tailwind.config.ts` | `next/font` Inter; removed blocking `@import`. |
| `src/app/(dashboard)/layout.tsx` | Cached user, Sidebar + TopBar shell, quick-switch website list. |
| `src/app/(dashboard)/[websiteId]/layout.tsx` | `getWebsiteContext()` instead of `getWebsite()` action; permission-aware Sidebar. |
| `src/app/(dashboard)/page.tsx` | `?q=` search filtering from TopBar. |
| `src/app/(super-admin)/admin/layout.tsx` | Same app shell (was a bare strip with email only, no sign-out). |
| `src/app/(super-admin)/admin/clients/page.tsx` | Renders `AdminClients` with plans. |
| `src/components/super-admin/AdminClients.tsx` | **New.** Create-client modal + wired suspend/activate. |
| `src/components/super-admin/ClientTable.tsx` | Enum status fix (`ACTIVE`), handlers now used. |
| `src/components/ui/Sidebar.tsx` | User footer + Sign out, permission filtering, Super Admin nav, `usePathname()`. |
| `src/components/ui/TopBar.tsx` | **New.** Search, user menu + Sign out, mobile drawer. |
| `src/components/editor/LivePreviewDraft.tsx` | **New (v2).** No-iframe instant preview from editor state. |
| `src/app/(dashboard)/[websiteId]/editor/[pageId]/page.tsx` | **Patched (v2).** Uses `LivePreviewDraft` + theme/name for preview; loads theme via `getTheme()`; everything else untouched. |
| `src/app/(auth)/layout.tsx` | **Refreshed (v2).** KiroCMS branding, feature panel. |

## Apply

```bash
# 1. Copy this zip's src/ (and tailwind.config.ts) over your project root.
# 2. Make sure these env vars are set (step-1 token signing reuses them):
#      NEXTAUTH_SECRET=...   (or AUTH_SECRET)
# 3. No migration needed. No new dependencies.
npm run build   # or: npx tsc --noEmit
npm run dev
```

## Verify the flows

1. **Login (no 2FA):** sign in as `client@demo.com` → lands on dashboard, no full-page reload flash.
2. **Login (2FA):** enable 2FA for a user in Settings, sign out, sign in → after the password you get the code step only; wrong code says so explicitly.
3. **Logout:** use the sidebar **Sign out** button *and* the avatar menu → both return to `/login`. Try it from `/admin` too (previously impossible from that layout).
4. **Create client:** as Super Admin → Clients → **Create client** → pick plan → create → copy the temporary password from the success panel, sign out, sign in as the new owner → lands on their own empty dashboard; change the password under Account settings.
5. **Permissions:** as the client owner, invite a sub-user (Editor preset) → sign in as them → Theme is hidden from the sidebar, Publishing shows LOCKED; as a Publisher → both available.
6. **Speed sanity:** open React Server Components payload / Prisma query log in dev — per navigation you should see one user query, one website query, one access query (previously 3–5× that).

## Production notes / follow-ups (not in this patch)

- **Client "invite instead of temp password"** needs a setup-token column on
  `User` (or reuse `AuthToken` with a new type + a `/setup/[token]` page) —
  recommended next step; the modal is structured for it.
- `previewLogin` + token path assumes a **single-process** rate limiter
  (your existing note in `lib/rate-limit.ts` applies) — move to Redis when
  scaling horizontally.
- Super Admin remains **read-only** on client content by design (your
  `guards.ts` policy) — publishing/editing stays with the client.
