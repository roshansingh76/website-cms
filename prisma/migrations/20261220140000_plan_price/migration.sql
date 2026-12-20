-- v7.1 fix: Plan.price was referenced by the admin clients page
-- (prisma.plan.findMany select price + AdminClients Pick<Plan,'price'>)
-- but the column never existed, so the query threw
-- "Invalid prisma.plan.findMany() invocation: Unknown field `price`".
-- Additive only: existing plans default to 0 (free).
ALTER TABLE "Plan" ADD COLUMN IF NOT EXISTS "price" INTEGER NOT NULL DEFAULT 0;
