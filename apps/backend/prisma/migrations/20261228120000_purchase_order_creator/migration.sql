ALTER TABLE "PurchaseOrder"
ADD COLUMN "createdById" TEXT;

CREATE INDEX "PurchaseOrder_createdById_createdAt_idx"
ON "PurchaseOrder"("createdById", "createdAt");

ALTER TABLE "PurchaseOrder"
ADD CONSTRAINT "PurchaseOrder_createdById_fkey"
FOREIGN KEY ("createdById") REFERENCES "User"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
