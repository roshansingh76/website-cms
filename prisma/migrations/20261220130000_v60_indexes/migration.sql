-- v6.0 indexes: every foreign-key / hot lookup path gets an index.
-- Previously only @unique fields were indexed, so editor lists, snapshot
-- builds and headless reads seq-scanned increasingly large tables.
-- Matches the @@index declarations added to schema.prisma in this release.

CREATE INDEX IF NOT EXISTS "Tenant_planId_idx" ON "Tenant"("planId");
CREATE INDEX IF NOT EXISTS "User_tenantId_idx" ON "User"("tenantId");
CREATE INDEX IF NOT EXISTS "Invitation_tenantId_idx" ON "Invitation"("tenantId");
CREATE INDEX IF NOT EXISTS "SiteAccess_websiteId_idx" ON "SiteAccess"("websiteId");
CREATE INDEX IF NOT EXISTS "AuditLog_tenantId_timestamp_idx" ON "AuditLog"("tenantId", "timestamp");
CREATE INDEX IF NOT EXISTS "AuditLog_userId_idx" ON "AuditLog"("userId");
CREATE INDEX IF NOT EXISTS "Website_tenantId_idx" ON "Website"("tenantId");
CREATE INDEX IF NOT EXISTS "Website_status_idx" ON "Website"("status");
CREATE INDEX IF NOT EXISTS "Page_websiteId_order_idx" ON "Page"("websiteId", "order");
CREATE INDEX IF NOT EXISTS "Page_websiteId_status_idx" ON "Page"("websiteId", "status");
CREATE INDEX IF NOT EXISTS "Page_tenantId_idx" ON "Page"("tenantId");
CREATE INDEX IF NOT EXISTS "Page_parentPageId_idx" ON "Page"("parentPageId");
CREATE INDEX IF NOT EXISTS "PageLock_tenantId_expiresAt_idx" ON "PageLock"("tenantId", "expiresAt");
CREATE INDEX IF NOT EXISTS "PageTemplate_websiteId_idx" ON "PageTemplate"("websiteId");
CREATE INDEX IF NOT EXISTS "Section_pageId_order_idx" ON "Section"("pageId", "order");
CREATE INDEX IF NOT EXISTS "Section_websiteId_idx" ON "Section"("websiteId");
CREATE INDEX IF NOT EXISTS "Section_tenantId_idx" ON "Section"("tenantId");
CREATE INDEX IF NOT EXISTS "Section_savedSectionId_idx" ON "Section"("savedSectionId");
CREATE INDEX IF NOT EXISTS "SavedSection_websiteId_idx" ON "SavedSection"("websiteId");
CREATE INDEX IF NOT EXISTS "Menu_websiteId_location_idx" ON "Menu"("websiteId", "location");
CREATE INDEX IF NOT EXISTS "MenuItem_menuId_order_idx" ON "MenuItem"("menuId", "order");
CREATE INDEX IF NOT EXISTS "MenuItem_tenantId_idx" ON "MenuItem"("tenantId");
CREATE INDEX IF NOT EXISTS "MenuItem_parentItemId_idx" ON "MenuItem"("parentItemId");
CREATE INDEX IF NOT EXISTS "MediaFolder_websiteId_idx" ON "MediaFolder"("websiteId");
CREATE INDEX IF NOT EXISTS "MediaFolder_parentFolderId_idx" ON "MediaFolder"("parentFolderId");
CREATE INDEX IF NOT EXISTS "MediaAsset_websiteId_idx" ON "MediaAsset"("websiteId");
CREATE INDEX IF NOT EXISTS "MediaAsset_tenantId_idx" ON "MediaAsset"("tenantId");
CREATE INDEX IF NOT EXISTS "MediaAsset_folderId_idx" ON "MediaAsset"("folderId");
CREATE INDEX IF NOT EXISTS "Post_websiteId_status_publishedAt_idx" ON "Post"("websiteId", "status", "publishedAt");
CREATE INDEX IF NOT EXISTS "Post_tenantId_idx" ON "Post"("tenantId");
CREATE INDEX IF NOT EXISTS "Post_authorUserId_idx" ON "Post"("authorUserId");
CREATE INDEX IF NOT EXISTS "Post_featuredImageId_idx" ON "Post"("featuredImageId");
CREATE INDEX IF NOT EXISTS "Category_websiteId_idx" ON "Category"("websiteId");
CREATE INDEX IF NOT EXISTS "Tag_websiteId_idx" ON "Tag"("websiteId");
CREATE INDEX IF NOT EXISTS "PostCategory_categoryId_idx" ON "PostCategory"("categoryId");
CREATE INDEX IF NOT EXISTS "PostTag_tagId_idx" ON "PostTag"("tagId");
CREATE INDEX IF NOT EXISTS "Location_websiteId_order_idx" ON "Location"("websiteId", "order");
CREATE INDEX IF NOT EXISTS "Form_websiteId_idx" ON "Form"("websiteId");
CREATE INDEX IF NOT EXISTS "FormSubmission_formId_submittedAt_idx" ON "FormSubmission"("formId", "submittedAt");
CREATE INDEX IF NOT EXISTS "FormSubmission_tenantId_idx" ON "FormSubmission"("tenantId");
CREATE INDEX IF NOT EXISTS "FormSubmission_pageId_idx" ON "FormSubmission"("pageId");
CREATE INDEX IF NOT EXISTS "SeoSettings_tenantId_idx" ON "SeoSettings"("tenantId");
CREATE INDEX IF NOT EXISTS "Redirect_websiteId_fromPath_idx" ON "Redirect"("websiteId", "fromPath");
CREATE INDEX IF NOT EXISTS "PublishVersion_websiteId_versionNumber_idx" ON "PublishVersion"("websiteId", "versionNumber");
CREATE INDEX IF NOT EXISTS "ScheduledPublish_websiteId_status_runAt_idx" ON "ScheduledPublish"("websiteId", "status", "runAt");
CREATE INDEX IF NOT EXISTS "PreviewLink_websiteId_expiresAt_idx" ON "PreviewLink"("websiteId", "expiresAt");
