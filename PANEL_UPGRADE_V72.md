# kiro-cms v7.2 — Perfect CMS panel upgrade (additive only)

Rule for this release: **no existing functionality was changed or removed.**
Everything below is an additive layer on top of v7.1. All routes, server
actions, permissions, editor behaviour and data flows are untouched.

## What's new in the panel

### 1. ⌘K command palette (`src/components/ui/CommandPalette.tsx`)
- Press **⌘K / Ctrl+K** anywhere in the dashboard (or the new
  **Quick search** button in the sidebar footer / TopBar on mobile).
- Instantly jump to any module of the current website (permission-filtered
  exactly like the Sidebar), switch between your websites, create a new
  website, or open account / team / super-admin pages.
- Full keyboard support: ↑↓ navigate, Enter open, Esc close; mouse hover
  also moves the selection. Search matches labels + keywords
  (try "blog", "publish", "seo", "team").
- The old TopBar search box still works exactly as before (it filters the
  dashboard website list via `?q=`); ⌘K now opens this richer palette.

### 2. Collapsible sidebar
- New collapse toggle (panel icon, top of the sidebar). Collapsed mode is
  an icon rail (68px) with initial-letter chips for your websites.
- The choice persists in `localStorage` and stays in sync between the
  desktop sidebar and the mobile drawer. Fully reversible.

### 3. Sites dashboard upgrades
- Stats strip at the top of **Your websites**: Total / Live / Drafts counts.
- Website cards gained a quick-links row (Pages · Blog · Media · Forms ·
  Theme · Publish) next to the existing Edit/Settings/Archive buttons.
- The card's template name now actually loads (`template.name` added to
  the `listWebsites` select) — previously it always showed "None".

### 4. Editor keyboard shortcuts
- **⌘S** saves the selected section immediately (same save path as
  autosave/manual save).
- **⌘Z** undo / **⌘⇧Z or ⌘Y** redo — only when not typing in a text field,
  so native text undo keeps working. Toolbar buttons unchanged.

### 5. Panel polish & resilience
- `error.tsx` boundaries for the dashboard and super-admin areas: a page
  failure now shows a calm "Try again / Back to dashboard" screen with the
  sidebar still usable, instead of a blank crash.
- Smooth scrolling in the panel content area, styled thin scrollbars,
  indigo slider accents (`globals.css`).
- Loading skeletons from v7.1 remain in place.

## Deploy

No database migration is needed for v7.2 (no schema changes). Just replace
the code and rebuild:

```bash
npm ci            # or npm install
npm run typecheck
npm run build
```

## Verification done for this release

- All TS/TSX files syntax-transformed clean (esbuild, 130+ files).
- Every edit was applied with exact-match assertions (no partial writes).
- On your machine run `npm run typecheck && npm run build` once — the
  palette/sidebar are client components and need the normal build to
  confirm (nothing here touches server actions, auth, or data).
