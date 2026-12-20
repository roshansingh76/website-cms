# Connecting a website to Project CMS (Headless API)

Your website runs on its own domain and server (any stack: Next.js, PHP, Laravel, WordPress theme, static site). It pulls its content from Project CMS over HTTPS. Editors change content in the CMS and click **Publish**. Your site gets the new content within about a minute, or straight away if you use the publish webhook.

## 1. Setup in the CMS

In **Website → Settings**:

1. **Site URL**: your public domain, e.g. `https://acme.com`. Used for the sitemap, CORS and preview links.
2. **API key**: create one. Copy it right away, because it is shown only once. Treat it as a secret and keep it on your server.
   - *Allowed origins* (optional): add browser origins only if your front end calls the API directly from the browser.
3. **Webhook URL** (optional): we `POST` to it after every publish, unpublish or maintenance change.

## 2. Authentication

Send the key with every request:

```
Authorization: Bearer cms_live_xxxxxxxxxxxxxxxx
```

(or `X-Api-Key: cms_live_...`). The base URL is your CMS host, e.g. `https://cms.example.com/api/v1`.

## 3. Endpoints

Every endpoint accepts `?lang=<code>`. Untranslated fields fall back to the default language. Responses contain the **published** content only.

| Method | Path | Purpose |
|---|---|---|
| GET | `/site` | Name, languages, logos, favicon, theme (with CSS variables), SEO defaults, analytics ID, header and footer menus (nested, with `href`), locations, page list |
| GET | `/resolve?path=/hi/services/web-design` | **Main endpoint.** Turns a visitor URL into content (see below) |
| GET | `/pages` | All pages with their paths (for static generation) |
| GET | `/pages/:id` | One page. `home` and `404` are accepted as ids |
| GET | `/posts?category=&tag=&page=1&pageSize=10` | Blog listing with pagination. Category and tag accept an id or a slug |
| GET | `/posts/:slugOrId` | One post |
| GET | `/categories` | Categories with post counts |
| GET | `/forms/:formId` | Form definition (fields, labels, captcha key) |
| POST | `/forms/:formId` | Visitor submission. **Public, no API key needed** (see §6) |
| GET | `/sitemap.xml` | Sitemap with `hreflang` alternates (needs Site URL to be set) |
| GET | `/robots.txt` | robots.txt |

### `/resolve` responses

```jsonc
{ "type": "page",     "language": "en", "page": { ...Page } }
{ "type": "post",     "language": "en", "post": { ...Post } }
{ "type": "category", "language": "en", "category": {...}, "posts": [...], "pagination": {...} }
{ "type": "redirect", "to": "/new-path", "status": 301 }
{ "type": "not_found", "language": "en", "page": { ...the editable 404 page } }   // HTTP 404
```

URL rules: the homepage is `/`. Non-default languages carry a prefix (`/hi/about`). Nested pages use their parent's slug (`/services/web-design`). Posts live at `/blog/<slug>` and categories at `/blog/category/<slug>`.

### Page object

```jsonc
{
  "id": "…", "title": "Services", "path": "/services", "isHome": false,
  "alternates": { "en": "/services", "hi": "/hi/sevaen" },
  "seo": { "title": "…", "description": "…", "image": { "url": "…" }, "noIndex": false },
  "sections": [
    { "id": "…", "type": "hero", "variant": "centered",
      "content": { "heading": "We build great things", "image": "<mediaId>", "primaryButton": { "label": "…", "href": "/services" } } }
  ],
  "media": { "<mediaId>": { "url": "https://cms…/uploads/…", "alt": "…", "width": 1600, "height": 900,
                            "variants": { "320": "…webp", "640": "…webp", "1024": "…webp" } } }
}
```

Render each section with your own component for its `type` and `variant`. Section types are `header, hero, about, services, gallery, testimonials, team, faq, cta, contact, blog-listing, embed, footer`. Image fields hold media ids: look them up in `media` and build `srcset` from `variants`.

### Errors

```json
{ "error": { "code": "invalid_api_key", "message": "…" } }
```

| Status | Code | Meaning |
|---|---|---|
| 401 | `missing_api_key` / `invalid_api_key` | Missing, wrong or revoked key |
| 404 | `not_published` | The website is unpublished, archived, or has never been published |
| 503 | `maintenance` | Maintenance mode or account suspended. Show a holding page (`"maintenance": true`) |

## 4. Minimal example (Next.js, App Router)

```ts
// app/[[...path]]/page.tsx
const CMS = process.env.CMS_URL!;            // https://cms.example.com
const KEY = process.env.CMS_API_KEY!;

async function cms(path: string) {
  const res = await fetch(`${CMS}/api/v1${path}`, {
    headers: { Authorization: `Bearer ${KEY}` },
    next: { tags: ['cms'], revalidate: 60 },
  });
  return { status: res.status, body: await res.json() };
}

export default async function Page({ params }: { params: Promise<{ path?: string[] }> }) {
  const { path = [] } = await params;
  const { body } = await cms(`/resolve?path=/${path.join('/')}`);
  if (body.type === 'redirect') redirect(body.to);          // from next/navigation
  if (body.error?.code === 'maintenance') return <Maintenance />;
  const page = body.page ?? body.post;
  return <>{page.sections?.map((s: any) => <Section key={s.id} {...s} media={page.media} />)}</>;
}
```

## 5. Minimal example (PHP)

```php
function cms(string $path): array {
    $ch = curl_init(getenv('CMS_URL') . '/api/v1' . $path);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_HTTPHEADER => ['Authorization: Bearer ' . getenv('CMS_API_KEY')],
    ]);
    $body = json_decode(curl_exec($ch), true);
    $status = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
    return [$status, $body];
}

[$status, $data] = cms('/resolve?path=' . urlencode(parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH)));
if (($data['type'] ?? '') === 'redirect') { header('Location: ' . $data['to'], true, $data['status']); exit; }
http_response_code($status);
```

Serve `/sitemap.xml` and `/robots.txt` on your domain by proxying the matching CMS endpoints.

## 6. Forms

Fetch `GET /forms/:id` to render the fields. Visitors submit straight to the CMS:

```html
<form action="https://cms.example.com/api/v1/forms/FORM_ID" method="post" enctype="multipart/form-data">
  <input name="name" required>
  <input name="email" type="email" required>
  <!-- honeypot: keep hidden; bots fill it -->
  <input name="_hp" tabindex="-1" autocomplete="off" style="position:absolute;left:-9999px">
  <input type="hidden" name="_lang" value="en">
  <button>Send</button>
</form>
```

Field names are the field `id`s. The response is JSON: `{ "success": true, "message": "Thanks!", "redirectTo": "/thank-you" | null }`. Validation errors return 422 with `error.fields`. Browser `fetch()` submissions are allowed only from the website's Site URL origin, or an API key's allowed origins. If a form has CAPTCHA on, send the Turnstile token as `_captcha`. Limits: 5 submissions per minute per IP per form, and 5 MB per file.

## 7. Cache and webhooks

API responses are cacheable for 30 seconds (`s-maxage=30`). The `X-CMS-Version` header carries the live version number. For instant updates, set a webhook URL. After each change we send:

```
POST <your webhook>
X-CMS-Event: publish | unpublish | maintenance
X-CMS-Signature: sha256=<hex HMAC-SHA256 of the raw body, using your webhook secret>

{ "event": "publish", "websiteId": "…", "versionNumber": 12, "scope": "website|page|post|rollback", "timestamp": "…" }
```

Check the signature, then clear your cache (e.g. `revalidateTag('cms')`).

## 8. Draft previews

Editors can create a preview link (valid for 7 days) under **Publishing**. Add `&preview=<token>` to any API call to get the **draft** content instead of the live content. Responses are `no-store`. A typical pattern: `https://acme.com/?preview=<token>`, where your site forwards the token to the API.

## 9. v5.0 layout contract (for external frontends)

Snapshots are still `schemaVersion: 1` (additive, optional fields):

- `theme.layoutWidth`: `"boxed" | "wide" | "full"` — default container for
  every section (1200px / 1400px / full-bleed with viewport padding).
- `theme.headerLayout`: `"logo-left" | "logo-right" | "centered"`;
  `theme.headerSticky`: boolean; `theme.footerLayout`: `"simple" | "columns"`.
- Per-section overrides live in section `content` (extra keys, none required):
  - `content.width`: `"boxed" | "wide" | "full"` — this section only.
  - `content.backgroundColor`: preset token (`white`, `slate`,
    `primary-soft`, `primary`, `secondary`, `secondary-soft`, `accent`,
    `dark`) or a custom `#rrggbb` hex. Presets resolve against `theme`
    colours at render time.
  - `content.textColor`: `"light" | "dark"` — force heading/body colour on
    that background (omit = pick by contrast).
  - Hero image side: variant `image-left` / `image-right` / `background`,
    or `content.mediaSide`: `"left" | "right" | "background" | "top"`.
    `background` = full-bleed photo with a dark overlay; combine
    `content.width: "full"` with left/right for an edge-to-edge split.
  - Header: `content.menuPosition` (`left|center|right`), `content.sticky`
    (bool), `content.showLanguageSwitcher` (bool, default on when the site
    has >1 language).
  - Footer: `content.copyright` (blank = auto `© year {site name}…`),
    `content.social[]` entries accept full URLs **or bare handles**
    (`@yourhandle`, `yourhandle`) — resolve handles against the network
    base (`twitter`/`x` → `https://twitter.com/{handle}`, etc.).
  - Embed sections: normalize `content.url` before putting it in an
    `<iframe>` — YouTube `watch?v=` / `youtu.be/` / `/shorts/` →
    `https://www.youtube-nocookie.com/embed/{id}`, Vimeo →
    `https://player.vimeo.com/video/{id}`, direct `.mp4/.webm` → `<video>`.
    (See `src/lib/layout.ts` — copy those pure helpers into your frontend.)
- Languages: set `lang`/`dir` on `<html>` from the active language; use
  right-to-left `dir="rtl"` for `ar, he, fa, ur, ps, sd, yi, dv`.

## 10. v6.0 performance + advanced endpoints

### Caching / revalidation (all GET endpoints)
- Live JSON responses carry `ETag: W/"<hash>"` derived from website id +
  publish version + language + path/query. Send it back as
  `If-None-Match` to get a bodyless `304` (bandwidth + parse savings on
  polling). `Cache-Control: public, s-maxage=30, stale-while-revalidate=30`.
- `X-CMS-Version` header = live publish version number (unchanged).
- Preview (`?preview=<token>`) responses stay `no-store`.

### GET /api/v1/feed.xml?lang=xx
RSS 2.0 feed of the latest 50 published posts (title, link, guid,
description from excerpt/body, pubDate, creator). Requires the API key
like every /api/v1 route — proxy it server-side to a public `/feed.xml`
on the external site if feed readers should not need a key. Carries an
ETag (`"feed-<version>-<lang>"`) and honours `If-None-Match`.
Requires the website's Site URL (422 `site_url_missing` otherwise).

### GET /api/v1/search?q=term&lang=xx&limit=20
Site search over pages + posts in the live snapshot. Title matches rank
highest, then excerpt, then body. Returns
`{ query, language, results: [{ type, id, title, path, snippet, score }] }`.
Queries under 2 characters return an empty result list. Runs in memory
over the snapshot — no extra DB queries per search.

### GET /api/v1/og?websiteId=1&lang=en&title=...&subtitle=...
Dynamic 1200x630 PNG share image (site name, theme primary colour, SEO
title/description). **No API key required** (crawlers send none) — it only
ever renders already-public published data and 404s for unpublished
sites. `title`/`subtitle` params override the defaults (used by the
preview renderer for per-page/post images). Cache: `s-maxage=86400`.

### Sitemap
`/api/v1/sitemap.xml` now also sends a version ETag and honours
`If-None-Match` with 304; `stale-while-revalidate=60` added.

### Reading time
Blog cards and post detail in the preview renderer show an estimated
reading time (`readingMinutes`, ~200 wpm) next to the date/author.
The same helper exists in `src/lib/layout.ts` for external sites.

## 11. Design options contract (v7.0)

Published snapshots carry these per-section `content` extras; external
renderers may honour them. All are optional and backwards compatible:

- `paddingY`: `none|sm|md|lg|xl` (section vertical padding)
- `animation`: `none|fade-up|fade-in|slide-left|slide-right|zoom-in`
- `backgroundImage` (media id or URL) + `bgOverlay` 0-80 (overlay
  opacity %; >=40 implies light text)
- `divider`: `none|wave`; `borderRadius`: `none|sm|md|lg|xl|full`
- `hideOnMobile` / `hideOnDesktop`: booleans
- `customCss`: CSS scoped by the renderer to `#section-<id>`
- `backgroundColor`: preset, hex, or `gradient` / `gradient-dark` /
  `gradient-sunset` (resolved from theme colours by
  `resolveSectionBackground()` in `src/lib/layout.ts`)
- Hero: `videoUrl` (mp4/webm), `parallax` boolean, `stats` list of
  `{value,label}` (rendered as count-up numbers)
- Header: `announcementText`, `announcementHref`, `announcementLinkLabel`
- Footer: `showBackToTop` boolean (default true)
- New section types: `pricing` (plans with `priceMonthly`/`priceYearly`,
  `highlight`, `features[]`, CTA button), `countdown` (`targetDate` ISO,
  button), `newsletter` (`formId`, `buttonLabel`), `logo-cloud`
  (`logos[]` name/image, `variant` marquee|grid). Services items accept
  an `icon` name/emoji; testimonials items accept `rating` 1-5.
- Menu links (v6.1): `presentMenu` returns every item with a resolved
  `href` (PAGE/POST/CATEGORY/SECTION/URL) and nested `children`.
  External URLs are normalized (bare domains gain `https://`); unsafe
  schemes (`javascript:`, `data:`, `vbscript:`) are dropped.
