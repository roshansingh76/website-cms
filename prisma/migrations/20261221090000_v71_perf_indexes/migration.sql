-- v7.1 performance indexes (match @@index additions in prisma/schema.prisma):
-- cron due-scan, media list sort, website list sort, team list, unread filter.
CREATE INDEX IF NOT EXISTS "ScheduledPublish_status_runAt_idx" ON "ScheduledPublish"("status", "runAt");
CREATE INDEX IF NOT EXISTS "MediaAsset_websiteId_createdAt_idx" ON "MediaAsset"("websiteId", "createdAt");
CREATE INDEX IF NOT EXISTS "Website_tenantId_updatedAt_idx" ON "Website"("tenantId", "updatedAt");
CREATE INDEX IF NOT EXISTS "User_tenantId_role_idx" ON "User"("tenantId", "role");
CREATE INDEX IF NOT EXISTS "FormSubmission_formId_isRead_submittedAt_idx" ON "FormSubmission"("formId", "isRead", "submittedAt");
