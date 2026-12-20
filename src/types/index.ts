export {
  UserRole,
  TenantStatus,
  WebsiteStatus,
  PageStatus,
  PostStatus,
  ScheduledPublishStatus,
  RedirectType,
  MenuLocation,
  LinkType,
  FileType,
  SiteAccessPreset,
} from '@/generated/prisma';

export type {
  Tenant,
  User,
  Website,
  Page,
  Post,
  Form,
  MediaAsset,
  Template,
  SectionType,
  Theme,
  Menu,
  MenuItem,
  Location,
  FormSubmission,
  AuditLog,
  PublishVersion,
  PreviewLink,
  ScheduledPublish,
  Redirect,
  SeoSettings,
  Category,
  Tag,
  SiteAccess,
  Invitation,
} from '@/generated/prisma';

import type { UserRole } from '@/generated/prisma';

// REDESIGN v3: id/tenantId are NUMBERS here (this is the internal, DB-backed
// session user — NOT the NextAuth JWT session, whose ids stay strings).
// The original string form broke Prisma app-wide: every
// `createdBy: user.id`, `tenantId: owner.tenantId`, page-lock userId and
// `website.tenantId === user.tenantId` comparison mixed string vs number,
// so invites, team lists, locks and most creates failed at runtime.
export type SessionUser = {
  id: number;
  email: string;
  name: string;
  role: UserRole;
  tenantId: number | null;
};

export type ModuleKey =
  | 'pages'
  | 'blog'
  | 'media'
  | 'navigation'
  | 'contact'
  | 'forms'
  | 'seo'
  | 'theme'
  | 'templates';

export const MODULE_KEYS = [
  'pages', 'blog', 'media', 'navigation', 'contact', 'forms', 'seo', 'theme', 'templates',
] as const satisfies readonly ModuleKey[];

/** Role presets for sub users (PRD: Roles and permissions). */
export const PRESET_PERMISSIONS: Record<'EDITOR' | 'PUBLISHER', { permissions: Record<ModuleKey, 'NONE' | 'VIEW' | 'EDIT'>; canPublish: boolean }> = {
  EDITOR: {
    permissions: { pages: 'EDIT', blog: 'EDIT', media: 'EDIT', navigation: 'EDIT', contact: 'EDIT', forms: 'EDIT', seo: 'EDIT', theme: 'NONE', templates: 'NONE' },
    canPublish: false,
  },
  PUBLISHER: {
    permissions: { pages: 'EDIT', blog: 'EDIT', media: 'EDIT', navigation: 'EDIT', contact: 'EDIT', forms: 'EDIT', seo: 'EDIT', theme: 'EDIT', templates: 'EDIT' },
    canPublish: true,
  },
};

export type PaginatedResult<T> = {
  data: T[];
  total: number;
  page: number;
  pageSize: number;
};

export type ActionResult<T> =
  | { success: true; data: T }
  | { success: false; error: string };
