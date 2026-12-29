CREATE TYPE "ImportJobStatus" AS ENUM (
    'QUEUED',
    'PROCESSING',
    'CANCEL_REQUESTED',
    'COMPLETED',
    'PARTIAL',
    'FAILED',
    'CANCELLED'
);

CREATE TABLE "ImportJob" (
    "id" TEXT NOT NULL,
    "module" TEXT NOT NULL,
    "sourceSystem" TEXT,
    "fileName" TEXT NOT NULL,
    "objectKey" TEXT NOT NULL,
    "fileSha256" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "fileSizeBytes" BIGINT NOT NULL,
    "mapping" JSONB NOT NULL DEFAULT '{}',
    "warehouseId" TEXT,
    "status" "ImportJobStatus" NOT NULL DEFAULT 'QUEUED',
    "totalRows" INTEGER NOT NULL DEFAULT 0,
    "processedRows" INTEGER NOT NULL DEFAULT 0,
    "successfulRows" INTEGER NOT NULL DEFAULT 0,
    "failedRows" INTEGER NOT NULL DEFAULT 0,
    "skippedRows" INTEGER NOT NULL DEFAULT 0,
    "errors" JSONB NOT NULL DEFAULT '[]',
    "errorReportKey" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 3,
    "workerId" TEXT,
    "lastError" TEXT,
    "queuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "heartbeatAt" TIMESTAMP(3),
    "cancelRequestedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ImportJob_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ImportJob_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "ImportJob_objectKey_key" ON "ImportJob"("objectKey");
CREATE UNIQUE INDEX "ImportJob_requestHash_key" ON "ImportJob"("requestHash");
CREATE INDEX "ImportJob_status_queuedAt_idx" ON "ImportJob"("status", "queuedAt");
CREATE INDEX "ImportJob_createdById_createdAt_idx" ON "ImportJob"("createdById", "createdAt");
CREATE INDEX "ImportJob_heartbeatAt_idx" ON "ImportJob"("heartbeatAt");
CREATE INDEX "ImportJob_expiresAt_idx" ON "ImportJob"("expiresAt");
