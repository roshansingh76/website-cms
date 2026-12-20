
Object.defineProperty(exports, "__esModule", { value: true });

const {
  Decimal,
  objectEnumValues,
  makeStrictEnum,
  Public,
  getRuntime,
  skip
} = require('./runtime/index-browser.js')


const Prisma = {}

exports.Prisma = Prisma
exports.$Enums = {}

/**
 * Prisma Client JS version: 5.22.0
 * Query Engine version: 605197351a3c8bdd595af2d2a9bc3025bca48ea2
 */
Prisma.prismaVersion = {
  client: "5.22.0",
  engine: "605197351a3c8bdd595af2d2a9bc3025bca48ea2"
}

Prisma.PrismaClientKnownRequestError = () => {
  const runtimeName = getRuntime().prettyName;
  throw new Error(`PrismaClientKnownRequestError is unable to run in this browser environment, or has been bundled for the browser (running in ${runtimeName}).
In case this error is unexpected for you, please report it in https://pris.ly/prisma-prisma-bug-report`,
)};
Prisma.PrismaClientUnknownRequestError = () => {
  const runtimeName = getRuntime().prettyName;
  throw new Error(`PrismaClientUnknownRequestError is unable to run in this browser environment, or has been bundled for the browser (running in ${runtimeName}).
In case this error is unexpected for you, please report it in https://pris.ly/prisma-prisma-bug-report`,
)}
Prisma.PrismaClientRustPanicError = () => {
  const runtimeName = getRuntime().prettyName;
  throw new Error(`PrismaClientRustPanicError is unable to run in this browser environment, or has been bundled for the browser (running in ${runtimeName}).
In case this error is unexpected for you, please report it in https://pris.ly/prisma-prisma-bug-report`,
)}
Prisma.PrismaClientInitializationError = () => {
  const runtimeName = getRuntime().prettyName;
  throw new Error(`PrismaClientInitializationError is unable to run in this browser environment, or has been bundled for the browser (running in ${runtimeName}).
In case this error is unexpected for you, please report it in https://pris.ly/prisma-prisma-bug-report`,
)}
Prisma.PrismaClientValidationError = () => {
  const runtimeName = getRuntime().prettyName;
  throw new Error(`PrismaClientValidationError is unable to run in this browser environment, or has been bundled for the browser (running in ${runtimeName}).
In case this error is unexpected for you, please report it in https://pris.ly/prisma-prisma-bug-report`,
)}
Prisma.NotFoundError = () => {
  const runtimeName = getRuntime().prettyName;
  throw new Error(`NotFoundError is unable to run in this browser environment, or has been bundled for the browser (running in ${runtimeName}).
In case this error is unexpected for you, please report it in https://pris.ly/prisma-prisma-bug-report`,
)}
Prisma.Decimal = Decimal

/**
 * Re-export of sql-template-tag
 */
Prisma.sql = () => {
  const runtimeName = getRuntime().prettyName;
  throw new Error(`sqltag is unable to run in this browser environment, or has been bundled for the browser (running in ${runtimeName}).
In case this error is unexpected for you, please report it in https://pris.ly/prisma-prisma-bug-report`,
)}
Prisma.empty = () => {
  const runtimeName = getRuntime().prettyName;
  throw new Error(`empty is unable to run in this browser environment, or has been bundled for the browser (running in ${runtimeName}).
In case this error is unexpected for you, please report it in https://pris.ly/prisma-prisma-bug-report`,
)}
Prisma.join = () => {
  const runtimeName = getRuntime().prettyName;
  throw new Error(`join is unable to run in this browser environment, or has been bundled for the browser (running in ${runtimeName}).
In case this error is unexpected for you, please report it in https://pris.ly/prisma-prisma-bug-report`,
)}
Prisma.raw = () => {
  const runtimeName = getRuntime().prettyName;
  throw new Error(`raw is unable to run in this browser environment, or has been bundled for the browser (running in ${runtimeName}).
In case this error is unexpected for you, please report it in https://pris.ly/prisma-prisma-bug-report`,
)}
Prisma.validator = Public.validator

/**
* Extensions
*/
Prisma.getExtensionContext = () => {
  const runtimeName = getRuntime().prettyName;
  throw new Error(`Extensions.getExtensionContext is unable to run in this browser environment, or has been bundled for the browser (running in ${runtimeName}).
In case this error is unexpected for you, please report it in https://pris.ly/prisma-prisma-bug-report`,
)}
Prisma.defineExtension = () => {
  const runtimeName = getRuntime().prettyName;
  throw new Error(`Extensions.defineExtension is unable to run in this browser environment, or has been bundled for the browser (running in ${runtimeName}).
In case this error is unexpected for you, please report it in https://pris.ly/prisma-prisma-bug-report`,
)}

/**
 * Shorthand utilities for JSON filtering
 */
Prisma.DbNull = objectEnumValues.instances.DbNull
Prisma.JsonNull = objectEnumValues.instances.JsonNull
Prisma.AnyNull = objectEnumValues.instances.AnyNull

Prisma.NullTypes = {
  DbNull: objectEnumValues.classes.DbNull,
  JsonNull: objectEnumValues.classes.JsonNull,
  AnyNull: objectEnumValues.classes.AnyNull
}



/**
 * Enums
 */

exports.Prisma.TransactionIsolationLevel = makeStrictEnum({
  ReadUncommitted: 'ReadUncommitted',
  ReadCommitted: 'ReadCommitted',
  RepeatableRead: 'RepeatableRead',
  Serializable: 'Serializable'
});

exports.Prisma.PlanScalarFieldEnum = {
  id: 'id',
  name: 'name',
  price: 'price',
  maxWebsites: 'maxWebsites',
  maxPagesPerSite: 'maxPagesPerSite',
  maxStorageMb: 'maxStorageMb',
  maxSubUsers: 'maxSubUsers',
  features: 'features',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
  createdBy: 'createdBy'
};

exports.Prisma.TemplateScalarFieldEnum = {
  id: 'id',
  name: 'name',
  previewImage: 'previewImage',
  status: 'status',
  defaultTheme: 'defaultTheme',
  supportedSections: 'supportedSections',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
  createdBy: 'createdBy'
};

exports.Prisma.SectionTypeScalarFieldEnum = {
  id: 'id',
  key: 'key',
  name: 'name',
  contentSchema: 'contentSchema',
  variants: 'variants',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt'
};

exports.Prisma.TenantScalarFieldEnum = {
  id: 'id',
  name: 'name',
  planId: 'planId',
  status: 'status',
  ownerUserId: 'ownerUserId',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
  createdBy: 'createdBy'
};

exports.Prisma.UserScalarFieldEnum = {
  id: 'id',
  tenantId: 'tenantId',
  email: 'email',
  passwordHash: 'passwordHash',
  name: 'name',
  role: 'role',
  twoFactorSecret: 'twoFactorSecret',
  twoFactorEnabled: 'twoFactorEnabled',
  status: 'status',
  lastLoginAt: 'lastLoginAt',
  emailVerifiedAt: 'emailVerifiedAt',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
  createdBy: 'createdBy'
};

exports.Prisma.AuthTokenScalarFieldEnum = {
  id: 'id',
  userId: 'userId',
  type: 'type',
  tokenHash: 'tokenHash',
  expiresAt: 'expiresAt',
  usedAt: 'usedAt',
  createdAt: 'createdAt'
};

exports.Prisma.InvitationScalarFieldEnum = {
  id: 'id',
  tenantId: 'tenantId',
  email: 'email',
  websiteIds: 'websiteIds',
  permissions: 'permissions',
  token: 'token',
  expiresAt: 'expiresAt',
  acceptedAt: 'acceptedAt',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
  createdBy: 'createdBy'
};

exports.Prisma.SiteAccessScalarFieldEnum = {
  id: 'id',
  userId: 'userId',
  websiteId: 'websiteId',
  permissions: 'permissions',
  canPublish: 'canPublish',
  preset: 'preset',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt'
};

exports.Prisma.AuditLogScalarFieldEnum = {
  id: 'id',
  tenantId: 'tenantId',
  userId: 'userId',
  action: 'action',
  entityType: 'entityType',
  entityId: 'entityId',
  before: 'before',
  after: 'after',
  ip: 'ip',
  timestamp: 'timestamp'
};

exports.Prisma.WebsiteScalarFieldEnum = {
  id: 'id',
  tenantId: 'tenantId',
  name: 'name',
  templateId: 'templateId',
  status: 'status',
  defaultLanguage: 'defaultLanguage',
  languages: 'languages',
  timezone: 'timezone',
  logoDarkId: 'logoDarkId',
  logoLightId: 'logoLightId',
  faviconId: 'faviconId',
  siteUrl: 'siteUrl',
  webhookUrl: 'webhookUrl',
  webhookSecret: 'webhookSecret',
  previousStatus: 'previousStatus',
  templateFlags: 'templateFlags',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
  createdBy: 'createdBy'
};

exports.Prisma.PageScalarFieldEnum = {
  id: 'id',
  websiteId: 'websiteId',
  tenantId: 'tenantId',
  title: 'title',
  slug: 'slug',
  parentPageId: 'parentPageId',
  isHome: 'isHome',
  isNotFound: 'isNotFound',
  showInMenu: 'showInMenu',
  pageTemplateId: 'pageTemplateId',
  order: 'order',
  status: 'status',
  seoTitle: 'seoTitle',
  seoDescription: 'seoDescription',
  seoImage: 'seoImage',
  noIndex: 'noIndex',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
  createdBy: 'createdBy'
};

exports.Prisma.PageLockScalarFieldEnum = {
  id: 'id',
  pageId: 'pageId',
  userId: 'userId',
  tenantId: 'tenantId',
  expiresAt: 'expiresAt',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt'
};

exports.Prisma.PageTemplateScalarFieldEnum = {
  id: 'id',
  websiteId: 'websiteId',
  tenantId: 'tenantId',
  name: 'name',
  sections: 'sections',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
  createdBy: 'createdBy'
};

exports.Prisma.SectionScalarFieldEnum = {
  id: 'id',
  pageId: 'pageId',
  websiteId: 'websiteId',
  tenantId: 'tenantId',
  sectionTypeKey: 'sectionTypeKey',
  variant: 'variant',
  order: 'order',
  visible: 'visible',
  content: 'content',
  unsupported: 'unsupported',
  savedSectionId: 'savedSectionId',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
  createdBy: 'createdBy'
};

exports.Prisma.SavedSectionScalarFieldEnum = {
  id: 'id',
  websiteId: 'websiteId',
  tenantId: 'tenantId',
  name: 'name',
  sectionTypeKey: 'sectionTypeKey',
  variant: 'variant',
  content: 'content',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
  createdBy: 'createdBy'
};

exports.Prisma.ThemeScalarFieldEnum = {
  id: 'id',
  websiteId: 'websiteId',
  tenantId: 'tenantId',
  primaryColor: 'primaryColor',
  secondaryColor: 'secondaryColor',
  accentColor: 'accentColor',
  headingFont: 'headingFont',
  bodyFont: 'bodyFont',
  buttonStyle: 'buttonStyle',
  layoutWidth: 'layoutWidth',
  headerLayout: 'headerLayout',
  headerSticky: 'headerSticky',
  footerLayout: 'footerLayout',
  customCss: 'customCss',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
  createdBy: 'createdBy'
};

exports.Prisma.MenuScalarFieldEnum = {
  id: 'id',
  websiteId: 'websiteId',
  tenantId: 'tenantId',
  location: 'location',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
  createdBy: 'createdBy'
};

exports.Prisma.MenuItemScalarFieldEnum = {
  id: 'id',
  menuId: 'menuId',
  tenantId: 'tenantId',
  label: 'label',
  linkType: 'linkType',
  targetId: 'targetId',
  url: 'url',
  openInNewTab: 'openInNewTab',
  parentItemId: 'parentItemId',
  order: 'order',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
  createdBy: 'createdBy'
};

exports.Prisma.MediaFolderScalarFieldEnum = {
  id: 'id',
  websiteId: 'websiteId',
  tenantId: 'tenantId',
  name: 'name',
  parentFolderId: 'parentFolderId',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
  createdBy: 'createdBy'
};

exports.Prisma.MediaAssetScalarFieldEnum = {
  id: 'id',
  websiteId: 'websiteId',
  tenantId: 'tenantId',
  folderId: 'folderId',
  fileUrl: 'fileUrl',
  fileType: 'fileType',
  size: 'size',
  width: 'width',
  height: 'height',
  altText: 'altText',
  variants: 'variants',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
  createdBy: 'createdBy'
};

exports.Prisma.PostScalarFieldEnum = {
  id: 'id',
  websiteId: 'websiteId',
  tenantId: 'tenantId',
  title: 'title',
  slug: 'slug',
  excerpt: 'excerpt',
  body: 'body',
  featuredImageId: 'featuredImageId',
  authorUserId: 'authorUserId',
  status: 'status',
  publishedAt: 'publishedAt',
  seoTitle: 'seoTitle',
  seoDescription: 'seoDescription',
  seoImage: 'seoImage',
  scheduledAt: 'scheduledAt',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
  createdBy: 'createdBy'
};

exports.Prisma.CategoryScalarFieldEnum = {
  id: 'id',
  websiteId: 'websiteId',
  tenantId: 'tenantId',
  name: 'name',
  slug: 'slug',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
  createdBy: 'createdBy'
};

exports.Prisma.TagScalarFieldEnum = {
  id: 'id',
  websiteId: 'websiteId',
  tenantId: 'tenantId',
  name: 'name',
  slug: 'slug',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
  createdBy: 'createdBy'
};

exports.Prisma.PostCategoryScalarFieldEnum = {
  postId: 'postId',
  categoryId: 'categoryId'
};

exports.Prisma.PostTagScalarFieldEnum = {
  postId: 'postId',
  tagId: 'tagId'
};

exports.Prisma.LocationScalarFieldEnum = {
  id: 'id',
  websiteId: 'websiteId',
  tenantId: 'tenantId',
  name: 'name',
  address: 'address',
  phones: 'phones',
  emails: 'emails',
  openingHours: 'openingHours',
  latitude: 'latitude',
  longitude: 'longitude',
  isPrimary: 'isPrimary',
  order: 'order',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
  createdBy: 'createdBy'
};

exports.Prisma.FormScalarFieldEnum = {
  id: 'id',
  websiteId: 'websiteId',
  tenantId: 'tenantId',
  name: 'name',
  fields: 'fields',
  notifyEmails: 'notifyEmails',
  successMessage: 'successMessage',
  captchaEnabled: 'captchaEnabled',
  redirectPageId: 'redirectPageId',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
  createdBy: 'createdBy'
};

exports.Prisma.FormSubmissionScalarFieldEnum = {
  id: 'id',
  formId: 'formId',
  tenantId: 'tenantId',
  values: 'values',
  pageId: 'pageId',
  language: 'language',
  submittedAt: 'submittedAt',
  isRead: 'isRead',
  spamScore: 'spamScore',
  ip: 'ip',
  createdAt: 'createdAt'
};

exports.Prisma.SeoSettingsScalarFieldEnum = {
  id: 'id',
  websiteId: 'websiteId',
  tenantId: 'tenantId',
  siteTitle: 'siteTitle',
  defaultDescription: 'defaultDescription',
  defaultShareImageId: 'defaultShareImageId',
  analyticsId: 'analyticsId',
  searchConsoleCode: 'searchConsoleCode',
  robotsRules: 'robotsRules',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
  createdBy: 'createdBy'
};

exports.Prisma.RedirectScalarFieldEnum = {
  id: 'id',
  websiteId: 'websiteId',
  tenantId: 'tenantId',
  fromPath: 'fromPath',
  toPath: 'toPath',
  type: 'type',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
  createdBy: 'createdBy'
};

exports.Prisma.PublishVersionScalarFieldEnum = {
  id: 'id',
  websiteId: 'websiteId',
  tenantId: 'tenantId',
  versionNumber: 'versionNumber',
  snapshot: 'snapshot',
  publishedBy: 'publishedBy',
  publishedAt: 'publishedAt',
  note: 'note',
  createdAt: 'createdAt'
};

exports.Prisma.ScheduledPublishScalarFieldEnum = {
  id: 'id',
  websiteId: 'websiteId',
  tenantId: 'tenantId',
  target: 'target',
  targetId: 'targetId',
  runAt: 'runAt',
  status: 'status',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
  createdBy: 'createdBy'
};

exports.Prisma.PreviewLinkScalarFieldEnum = {
  id: 'id',
  websiteId: 'websiteId',
  tenantId: 'tenantId',
  token: 'token',
  expiresAt: 'expiresAt',
  createdBy: 'createdBy',
  createdAt: 'createdAt'
};

exports.Prisma.ApiKeyScalarFieldEnum = {
  id: 'id',
  websiteId: 'websiteId',
  tenantId: 'tenantId',
  name: 'name',
  keyPrefix: 'keyPrefix',
  keyHash: 'keyHash',
  allowedOrigins: 'allowedOrigins',
  lastUsedAt: 'lastUsedAt',
  revokedAt: 'revokedAt',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
  createdBy: 'createdBy'
};

exports.Prisma.WebhookDeliveryScalarFieldEnum = {
  id: 'id',
  websiteId: 'websiteId',
  tenantId: 'tenantId',
  event: 'event',
  url: 'url',
  statusCode: 'statusCode',
  error: 'error',
  createdAt: 'createdAt'
};

exports.Prisma.SortOrder = {
  asc: 'asc',
  desc: 'desc'
};

exports.Prisma.JsonNullValueInput = {
  JsonNull: Prisma.JsonNull
};

exports.Prisma.NullableJsonNullValueInput = {
  DbNull: Prisma.DbNull,
  JsonNull: Prisma.JsonNull
};

exports.Prisma.QueryMode = {
  default: 'default',
  insensitive: 'insensitive'
};

exports.Prisma.JsonNullValueFilter = {
  DbNull: Prisma.DbNull,
  JsonNull: Prisma.JsonNull,
  AnyNull: Prisma.AnyNull
};

exports.Prisma.NullsOrder = {
  first: 'first',
  last: 'last'
};
exports.TenantStatus = exports.$Enums.TenantStatus = {
  ACTIVE: 'ACTIVE',
  SUSPENDED: 'SUSPENDED'
};

exports.UserRole = exports.$Enums.UserRole = {
  SUPER_ADMIN: 'SUPER_ADMIN',
  CLIENT: 'CLIENT',
  SUB_USER: 'SUB_USER'
};

exports.SiteAccessPreset = exports.$Enums.SiteAccessPreset = {
  EDITOR: 'EDITOR',
  PUBLISHER: 'PUBLISHER',
  CUSTOM: 'CUSTOM'
};

exports.WebsiteStatus = exports.$Enums.WebsiteStatus = {
  DRAFT: 'DRAFT',
  LIVE: 'LIVE',
  MAINTENANCE: 'MAINTENANCE',
  ARCHIVED: 'ARCHIVED'
};

exports.PageStatus = exports.$Enums.PageStatus = {
  DRAFT: 'DRAFT',
  PUBLISHED: 'PUBLISHED'
};

exports.MenuLocation = exports.$Enums.MenuLocation = {
  HEADER: 'HEADER',
  FOOTER: 'FOOTER'
};

exports.LinkType = exports.$Enums.LinkType = {
  PAGE: 'PAGE',
  SECTION: 'SECTION',
  POST: 'POST',
  CATEGORY: 'CATEGORY',
  URL: 'URL'
};

exports.FileType = exports.$Enums.FileType = {
  IMAGE: 'IMAGE',
  PDF: 'PDF',
  SVG: 'SVG',
  VIDEO: 'VIDEO',
  OTHER: 'OTHER'
};

exports.PostStatus = exports.$Enums.PostStatus = {
  DRAFT: 'DRAFT',
  SCHEDULED: 'SCHEDULED',
  PUBLISHED: 'PUBLISHED'
};

exports.RedirectType = exports.$Enums.RedirectType = {
  PERMANENT: 'PERMANENT',
  TEMPORARY: 'TEMPORARY'
};

exports.ScheduledPublishStatus = exports.$Enums.ScheduledPublishStatus = {
  PENDING: 'PENDING',
  RUNNING: 'RUNNING',
  DONE: 'DONE',
  FAILED: 'FAILED'
};

exports.Prisma.ModelName = {
  Plan: 'Plan',
  Template: 'Template',
  SectionType: 'SectionType',
  Tenant: 'Tenant',
  User: 'User',
  AuthToken: 'AuthToken',
  Invitation: 'Invitation',
  SiteAccess: 'SiteAccess',
  AuditLog: 'AuditLog',
  Website: 'Website',
  Page: 'Page',
  PageLock: 'PageLock',
  PageTemplate: 'PageTemplate',
  Section: 'Section',
  SavedSection: 'SavedSection',
  Theme: 'Theme',
  Menu: 'Menu',
  MenuItem: 'MenuItem',
  MediaFolder: 'MediaFolder',
  MediaAsset: 'MediaAsset',
  Post: 'Post',
  Category: 'Category',
  Tag: 'Tag',
  PostCategory: 'PostCategory',
  PostTag: 'PostTag',
  Location: 'Location',
  Form: 'Form',
  FormSubmission: 'FormSubmission',
  SeoSettings: 'SeoSettings',
  Redirect: 'Redirect',
  PublishVersion: 'PublishVersion',
  ScheduledPublish: 'ScheduledPublish',
  PreviewLink: 'PreviewLink',
  ApiKey: 'ApiKey',
  WebhookDelivery: 'WebhookDelivery'
};

/**
 * This is a stub Prisma Client that will error at runtime if called.
 */
class PrismaClient {
  constructor() {
    return new Proxy(this, {
      get(target, prop) {
        let message
        const runtime = getRuntime()
        if (runtime.isEdge) {
          message = `PrismaClient is not configured to run in ${runtime.prettyName}. In order to run Prisma Client on edge runtime, either:
- Use Prisma Accelerate: https://pris.ly/d/accelerate
- Use Driver Adapters: https://pris.ly/d/driver-adapters
`;
        } else {
          message = 'PrismaClient is unable to run in this browser environment, or has been bundled for the browser (running in `' + runtime.prettyName + '`).'
        }
        
        message += `
If this is unexpected, please open an issue: https://pris.ly/prisma-prisma-bug-report`

        throw new Error(message)
      }
    })
  }
}

exports.PrismaClient = PrismaClient

Object.assign(exports, Prisma)
