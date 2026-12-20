-- v5.0 theme layout possibilities (additive, defaults keep existing sites unchanged)
ALTER TABLE "Theme" ADD COLUMN IF NOT EXISTS "layoutWidth" TEXT NOT NULL DEFAULT 'boxed';
ALTER TABLE "Theme" ADD COLUMN IF NOT EXISTS "headerLayout" TEXT NOT NULL DEFAULT 'logo-left';
ALTER TABLE "Theme" ADD COLUMN IF NOT EXISTS "headerSticky" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "Theme" ADD COLUMN IF NOT EXISTS "footerLayout" TEXT NOT NULL DEFAULT 'columns';
