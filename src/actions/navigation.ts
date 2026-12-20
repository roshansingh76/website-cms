'use server';

import { db } from '@/lib/prisma';
import { Prisma } from '@/generated/prisma';
import { z } from 'zod';
import { logAudit } from '@/lib/audit';
import { run, requireWebsiteAccess, ActionError } from '@/lib/guards';
import { normalizeMenuUrl } from '@/lib/layout';
import type { ActionResult, Menu, MenuItem } from '@/types';
import { MenuLocation, LinkType } from '@/types';

// ── Schemas ───────────────────────────────────────────────────────────────────

const GetMenuSchema = z.object({
  websiteId: z.coerce.number().int().positive().safe(),
  location: z.nativeEnum(MenuLocation),
});

const UpsertMenuItemSchema = z.object({
  id: z.coerce.number().int().positive().safe().optional(), // omit to create
  label: z.record(z.string().min(2).max(10), z.string().max(500)),
  linkType: z.nativeEnum(LinkType),
  targetId: z.coerce.number().int().positive().safe().nullable().optional(),
  // v6.1: accept bare domains ("example.com"), internal "/path" links and
  // full URLs alike — normalizeMenuUrl() upgrades/validates on save
  // (previously z.string().url() rejected anything without a scheme).
  url: z.string().trim().min(1).max(2048).nullable().optional(),
  openInNewTab: z.boolean().default(false),
  parentItemId: z.coerce.number().int().positive().safe().nullable().optional(),
  order: z.number().int().nonnegative().optional(),
});

const MenuItemIdSchema = z.object({ id: z.coerce.number().int().positive().safe() });

const ReorderMenuItemsSchema = z.object({
  menuId: z.coerce.number().int().positive().safe(),
  itemIds: z.array(z.coerce.number().int().positive().safe()),
});

// ── Helpers ───────────────────────────────────────────────────────────────────

async function ensureMenu(websiteId: number, tenantId: number, location: MenuLocation, userId: number) {
  const existing = await db.menu.findFirst({ where: { websiteId, location } });
  if (existing) return existing;
  return db.menu.create({ data: { websiteId, tenantId, location, createdBy: userId } });
}

async function loadMenuItem(id: number) {
  const item = await db.menuItem.findUnique({ where: { id: MenuItemIdSchema.parse({ id }).id }, include: { menu: true } });
  if (!item) throw new ActionError('Menu item not found.');
  return item;
}

/** Validates a menu item's target against the website's content (F7.2). */
async function assertTarget(websiteId: number, linkType: LinkType, targetId: number | null | undefined, url: string | null | undefined) {
  if (linkType === 'URL') {
    if (!url || !normalizeMenuUrl(url) || normalizeMenuUrl(url) === '#') {
      throw new ActionError('Enter a valid web address for this menu item (e.g. https://example.com, example.com, or /pricing).');
    }
    return;
  }
  if (!targetId) throw new ActionError('Choose a target for this menu item.');
  const found =
    linkType === 'PAGE' ? await db.page.findFirst({ where: { id: targetId, websiteId }, select: { id: true } })
    : linkType === 'POST' ? await db.post.findFirst({ where: { id: targetId, websiteId }, select: { id: true } })
    : linkType === 'CATEGORY' ? await db.category.findFirst({ where: { id: targetId, websiteId }, select: { id: true } })
    : linkType === 'SECTION' ? await db.section.findFirst({ where: { id: targetId, websiteId }, select: { id: true } })
    : null;
  if (!found) throw new ActionError('That target does not exist on this website.');
}

// ── Actions ───────────────────────────────────────────────────────────────────

/** Returns the menu (and its items, ordered) for a website location, creating it when missing (F7.1). */
export async function getMenu(
  websiteId: number,
  location: MenuLocation
): Promise<ActionResult<Menu & { items: MenuItem[] }>> {
  return run(async () => {
    const parsed = GetMenuSchema.parse({ websiteId, location });
    const { user, website } = await requireWebsiteAccess(parsed.websiteId, 'navigation', 'VIEW');
    const menu = await ensureMenu(parsed.websiteId, website.tenantId, parsed.location, user.id);
    const items = await db.menuItem.findMany({ where: { menuId: menu.id }, orderBy: { order: 'asc' } });
    return { ...menu, items };
  });
}

/** Creates or updates a menu item. Pass an id to update, omit to create (F7.2/F7.3). */
export async function upsertMenuItem(
  menuId: number,
  input: z.infer<typeof UpsertMenuItemSchema>
): Promise<ActionResult<MenuItem>> {
  return run(async () => {
    const menuIdParsed = z.coerce.number().int().positive().safe().parse(menuId);
    const data = UpsertMenuItemSchema.parse(input);
    const menu = await db.menu.findUnique({ where: { id: menuIdParsed } });
    if (!menu) throw new ActionError('Menu not found.');
    const { user, website } = await requireWebsiteAccess(menu.websiteId, 'navigation', 'EDIT');
    await assertTarget(menu.websiteId, data.linkType, data.targetId, data.url);

    if (data.parentItemId) {
      const parent = await db.menuItem.findFirst({ where: { id: data.parentItemId, menuId: menu.id }, select: { id: true, parentItemId: true } });
      if (!parent) throw new ActionError('Parent item must belong to the same menu.');
      if (parent.parentItemId) throw new ActionError('Menu items can only nest one level (dropdowns).');
      if (data.id && data.parentItemId === data.id) throw new ActionError('An item cannot be its own parent.');
    }

    const payload = {
      label: data.label as Prisma.InputJsonValue,
      linkType: data.linkType,
      targetId: data.linkType === 'URL' ? null : (data.targetId ?? null),
      url: data.linkType === 'URL' ? (normalizeMenuUrl(data.url) ?? data.url ?? null) : null,
      openInNewTab: data.openInNewTab,
      parentItemId: data.parentItemId ?? null,
    };

    let item: MenuItem;
    if (data.id) {
      const existing = await db.menuItem.findFirst({ where: { id: data.id, menuId: menu.id } });
      if (!existing) throw new ActionError('Menu item not found in this menu.');
      item = await db.menuItem.update({
        where: { id: data.id },
        data: { ...payload, ...(data.order !== undefined ? { order: data.order } : {}) },
      });
    } else {
      const count = await db.menuItem.count({ where: { menuId: menu.id } });
      item = await db.menuItem.create({
        data: { ...payload, menuId: menu.id, tenantId: website.tenantId, order: data.order ?? count, createdBy: user.id },
      });
    }
    await logAudit({
      tenantId: website.tenantId, userId: user.id, action: data.id ? 'UPDATE_MENU_ITEM' : 'CREATE_MENU_ITEM',
      entityType: 'MenuItem', entityId: item.id, after: { label: data.label, linkType: data.linkType },
    });
    return item;
  });
}

/** Removes a menu item and any dropdown children it had. */
export async function deleteMenuItem(id: number): Promise<ActionResult<null>> {
  return run(async () => {
    const item = await loadMenuItem(id);
    const { user, website } = await requireWebsiteAccess(item.menu.websiteId, 'navigation', 'EDIT');
    await db.$transaction([
      db.menuItem.deleteMany({ where: { parentItemId: item.id } }),
      db.menuItem.delete({ where: { id: item.id } }),
    ]);
    await logAudit({ tenantId: website.tenantId, userId: user.id, action: 'DELETE_MENU_ITEM', entityType: 'MenuItem', entityId: item.id, before: { label: item.label } });
    return null;
  });
}

/** Reorders menu items within a menu by assigning each id its index as order (F7.3). */
export async function reorderMenuItems(
  menuId: number,
  itemIds: number[]
): Promise<ActionResult<null>> {
  return run(async () => {
    const parsed = ReorderMenuItemsSchema.parse({ menuId, itemIds });
    const menu = await db.menu.findUnique({ where: { id: parsed.menuId } });
    if (!menu) throw new ActionError('Menu not found.');
    const { user, website } = await requireWebsiteAccess(menu.websiteId, 'navigation', 'EDIT');
    await db.$transaction(async (tx) => {
      for (const [index, itemId] of parsed.itemIds.entries()) {
        const exists = await tx.menuItem.findFirst({ where: { id: itemId, menuId: parsed.menuId }, select: { id: true } });
        if (!exists) throw new ActionError('One of the items does not belong to this menu.');
        await tx.menuItem.update({ where: { id: itemId }, data: { order: index } });
      }
    });
    await logAudit({ tenantId: website.tenantId, userId: user.id, action: 'REORDER_MENU_ITEMS', entityType: 'Menu', entityId: parsed.menuId, after: { itemIds: parsed.itemIds } });
    return null;
  });
}
