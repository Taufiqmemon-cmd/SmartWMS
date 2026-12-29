CREATE TYPE "QrScanStatus" AS ENUM ('SUCCESS', 'INACTIVE', 'UNKNOWN', 'INVALID');

CREATE TABLE "QrCode" (
  "id" TEXT NOT NULL,
  "productId" TEXT,
  "locationId" TEXT,
  "payload" TEXT NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdById" TEXT NOT NULL,
  "scanCount" INTEGER NOT NULL DEFAULT 0,
  "lastScanAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "QrCode_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "QrScanLog" (
  "id" TEXT NOT NULL,
  "qrCodeId" TEXT,
  "actorId" TEXT NOT NULL,
  "status" "QrScanStatus" NOT NULL,
  "workflowReference" TEXT,
  "scannedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "QrScanLog_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "QrCode_productId_key" ON "QrCode"("productId");
CREATE UNIQUE INDEX "QrCode_locationId_key" ON "QrCode"("locationId");
CREATE UNIQUE INDEX "QrCode_payload_key" ON "QrCode"("payload");
CREATE INDEX "QrCode_isActive_createdAt_idx" ON "QrCode"("isActive", "createdAt");
CREATE INDEX "QrCode_lastScanAt_idx" ON "QrCode"("lastScanAt");
CREATE INDEX "QrScanLog_qrCodeId_scannedAt_idx" ON "QrScanLog"("qrCodeId", "scannedAt");
CREATE INDEX "QrScanLog_actorId_scannedAt_idx" ON "QrScanLog"("actorId", "scannedAt");
CREATE INDEX "QrScanLog_status_scannedAt_idx" ON "QrScanLog"("status", "scannedAt");

ALTER TABLE "QrCode" ADD CONSTRAINT "QrCode_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "QrCode" ADD CONSTRAINT "QrCode_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "WarehouseLocation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "QrCode" ADD CONSTRAINT "QrCode_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "QrScanLog" ADD CONSTRAINT "QrScanLog_qrCodeId_fkey" FOREIGN KEY ("qrCodeId") REFERENCES "QrCode"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "QrScanLog" ADD CONSTRAINT "QrScanLog_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
