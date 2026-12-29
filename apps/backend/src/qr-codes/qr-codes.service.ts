import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Prisma, QrScanStatus } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

type QrEntityType = 'PRODUCT' | 'LOCATION';

@Injectable()
export class QrCodesService {
  private readonly logger = new Logger(QrCodesService.name);
  constructor(private readonly prisma: PrismaService) {}

  async register(type: QrEntityType, entityId: string, createdById: string, requestId = 'unavailable') {
    let stage = 'entity_lookup';
    try {
      this.logger.log(JSON.stringify({ event: 'qr.registration.stage', requestId, type, stage, outcome: 'started' }));
      if (type === 'PRODUCT') {
        const entity = await this.prisma.product.findUnique({ where: { id: entityId }, select: { id: true, isActive: true } });
        if (!entity || !entity.isActive) throw new NotFoundException('Active product not found');
      } else {
        const entity = await this.prisma.warehouseLocation.findUnique({ where: { id: entityId }, select: { id: true, isActive: true } });
        if (!entity || !entity.isActive) throw new NotFoundException('Active location not found');
      }
      this.logger.log(JSON.stringify({ event: 'qr.registration.stage', requestId, type, stage, outcome: 'passed' }));

      stage = 'duplicate_lookup';
      const where = type === 'PRODUCT' ? { productId: entityId } : { locationId: entityId };
      const existing = await this.prisma.qrCode.findFirst({ where });
      if (existing) {
        if (!existing.isActive) throw new ConflictException('This entity has a deactivated QR. Ask an administrator to review it.');
        this.logger.log(JSON.stringify({ event: 'qr.registration.completed', requestId, type, outcome: 'existing_active_record' }));
        return existing;
      }
      this.logger.log(JSON.stringify({ event: 'qr.registration.stage', requestId, type, stage, outcome: 'passed_no_duplicate' }));

      stage = 'qr_create';
      const payload = `SMARTWMS:${type}:${entityId}`;
      try {
        const record = await this.prisma.qrCode.create({ data: { ...where, payload, createdById } });
        this.logger.log(JSON.stringify({ event: 'qr.registration.completed', requestId, type, stage, outcome: 'created' }));
        return record;
      } catch (error) {
        if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') {
          this.logger.warn(JSON.stringify({ event: 'qr.registration.unique_conflict', requestId, type, stage, dbCode: 'P2002' }));
          const raced = await this.prisma.qrCode.findFirst({ where });
          if (raced?.isActive) return raced;
          throw new ConflictException('QR already exists for this entity');
        }
        throw error;
      }
    } catch (error) {
      const dbCode = typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string' ? error.code : undefined;
      this.logger.error(JSON.stringify({ event: 'qr.registration.failed', requestId, type, stage, errorClass: error instanceof Error ? error.name : 'unknown', ...(dbCode ? { dbCode } : {}) }));
      throw error;
    }
  }

  async registerMany(type: QrEntityType, entityIds: string[], createdById: string, requestId = 'unavailable') {
    const results = await Promise.all(entityIds.map(async (entityId) => {
      try { return { entityId, status: 'SUCCESS', qrCode: await this.register(type, entityId.trim(), createdById, requestId) }; }
      catch (error) { return { entityId, status: 'FAILED', error: error instanceof Error ? error.message : 'QR registration failed' }; }
    }));
    return { total: results.length, succeeded: results.filter((item) => item.status === 'SUCCESS').length, failed: results.filter((item) => item.status === 'FAILED').length, results };
  }

  async list(input: { search?: string; type?: string; status?: string; sort?: 'createdAt' | 'scanCount'; page: number; pageSize: number }) {
    const page = Math.max(1, input.page);
    const pageSize = Math.min(100, Math.max(1, input.pageSize));
    const term = input.search?.trim();
    const where: Prisma.QrCodeWhereInput = {
      ...(input.status ? { isActive: input.status === 'active' } : {}),
      ...(input.type === 'PRODUCT' ? { productId: { not: null } } : input.type === 'LOCATION' ? { locationId: { not: null } } : {}),
      ...(term ? { OR: [{ payload: { contains: term, mode: 'insensitive' } }, { product: { is: { sku: { contains: term, mode: 'insensitive' } } } }, { product: { is: { name: { contains: term, mode: 'insensitive' } } } }, { location: { is: { code: { contains: term, mode: 'insensitive' } } } }] } : {}),
    };
    const [data, total] = await Promise.all([
      this.prisma.qrCode.findMany({ where, include: { product: { select: { id: true, sku: true, name: true } }, location: { select: { id: true, code: true, name: true, warehouse: { select: { id: true, code: true, name: true } } } }, createdBy: { select: { id: true, name: true } }, _count: { select: { scans: true } } }, orderBy: input.sort === 'scanCount' ? [{ scanCount: 'desc' }, { createdAt: 'desc' }] : { createdAt: 'desc' }, skip: (page - 1) * pageSize, take: pageSize }),
      this.prisma.qrCode.count({ where }),
    ]);
    return { data, total, page, pageSize, pageCount: Math.ceil(total / pageSize) };
  }

  async stats() {
    const [total, active, products, locations, scanCount, recent] = await Promise.all([
      this.prisma.qrCode.count(), this.prisma.qrCode.count({ where: { isActive: true } }),
      this.prisma.qrCode.count({ where: { productId: { not: null } } }), this.prisma.qrCode.count({ where: { locationId: { not: null } } }),
      this.prisma.qrScanLog.count(), this.prisma.qrCode.findMany({ take: 5, orderBy: { createdAt: 'desc' }, include: { product: { select: { sku: true, name: true } }, location: { select: { code: true, name: true } } } }),
    ]);
    return { total, active, inactive: total - active, products, locations, scans: scanCount, recent };
  }

  async resolve(payload: string, actorId: string, workflowReference?: string, requestId = 'unavailable') {
    const match = /^SMARTWMS:(PRODUCT|LOCATION):([A-Za-z0-9_-]{1,128})$/i.exec(payload.trim());
    if (!match) {
      await this.prisma.qrScanLog.create({ data: { actorId, status: QrScanStatus.INVALID, workflowReference } });
      this.logger.warn(JSON.stringify({ event: 'qr.scan.completed', requestId, status: 'INVALID' }));
      throw new BadRequestException('Unsupported or invalid SmartWMS QR payload');
    }
    const type = match[1].toUpperCase() as QrEntityType;
    const entityId = match[2];
    const qrCode = type === 'PRODUCT'
      ? await this.prisma.qrCode.findUnique({ where: { productId: entityId }, include: { product: { include: { inventory: { include: { location: { include: { warehouse: true } } } } } } } })
      : await this.prisma.qrCode.findUnique({ where: { locationId: entityId }, include: { location: { include: { warehouse: true, inventory: { include: { product: true } } } } } });
    if (qrCode && !qrCode.isActive) {
      const scan = await this.prisma.qrScanLog.create({ data: { qrCodeId: qrCode.id, actorId, status: QrScanStatus.INACTIVE, workflowReference } });
      const entity = type === 'PRODUCT'
        ? (qrCode as { product?: unknown }).product ?? null
        : (qrCode as { location?: unknown }).location ?? null;
      this.logger.warn(JSON.stringify({ event: 'qr.scan.completed', requestId, type, status: 'INACTIVE', registered: true }));
      return { status: 'INACTIVE', type, registered: true, entity, scannedAt: scan.scannedAt.toISOString(), message: 'This QR code has been deactivated.' };
    }
    const entity: any = type === 'PRODUCT'
      ? (qrCode as { product?: unknown } | null)?.product ?? await this.prisma.product.findUnique({ where: { id: entityId }, include: { inventory: { include: { location: { include: { warehouse: true } } } } } })
      : (qrCode as { location?: unknown } | null)?.location ?? await this.prisma.warehouseLocation.findUnique({ where: { id: entityId }, include: { warehouse: true, inventory: { include: { product: true } } } });
    if (!entity || ('isActive' in entity && !entity.isActive)) {
      if (entity) {
        const scan = await this.prisma.qrScanLog.create({ data: { ...(qrCode ? { qrCodeId: qrCode.id } : {}), actorId, status: QrScanStatus.INACTIVE, workflowReference } });
        this.logger.warn(JSON.stringify({ event: 'qr.scan.completed', requestId, type, status: 'INACTIVE', registered: Boolean(qrCode) }));
        return { status: 'INACTIVE', type, registered: Boolean(qrCode), entity, scannedAt: scan.scannedAt.toISOString(), message: 'The referenced entity is inactive.' };
      }
      await this.prisma.qrScanLog.create({ data: { ...(qrCode ? { qrCodeId: qrCode.id } : {}), actorId, status: QrScanStatus.UNKNOWN, workflowReference } });
      this.logger.warn(JSON.stringify({ event: 'qr.scan.completed', requestId, type, status: 'UNKNOWN', registered: Boolean(qrCode) }));
      throw new NotFoundException('ENTITY NOT FOUND');
    }
    const scan = await this.prisma.$transaction(async (tx) => {
      const createdScan = await tx.qrScanLog.create({ data: { ...(qrCode ? { qrCodeId: qrCode.id } : {}), actorId, status: QrScanStatus.SUCCESS, workflowReference } });
      if (qrCode) await tx.qrCode.update({ where: { id: qrCode.id }, data: { scanCount: { increment: 1 }, lastScanAt: createdScan.scannedAt } });
      return createdScan;
    });
    this.logger.log(JSON.stringify({ event: 'qr.scan.completed', requestId, type, status: 'SUCCESS', registered: Boolean(qrCode) }));
    return { status: 'SUCCESS', type, registered: Boolean(qrCode), entity, scannedAt: scan.scannedAt.toISOString() };
  }

  async deactivate(id: string) {
    const row = await this.prisma.qrCode.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('QR code not found');
    if (!row.isActive) return row;
    return this.prisma.qrCode.update({ where: { id }, data: { isActive: false } });
  }

  async scans(input: { qrCodeId?: string; search?: string; status?: string; page: number; pageSize: number }) {
    const page = Math.max(1, input.page); const pageSize = Math.min(100, Math.max(1, input.pageSize));
    const where: Prisma.QrScanLogWhereInput = {
      ...(input.qrCodeId ? { qrCodeId: input.qrCodeId } : {}),
      ...(input.status ? { status: input.status as QrScanStatus } : {}),
      ...(input.search ? { OR: [{ qrCode: { is: { payload: { contains: input.search.trim(), mode: 'insensitive' } } } }, { actor: { is: { name: { contains: input.search.trim(), mode: 'insensitive' } } } }] } : {}),
    };
    const [data, total] = await Promise.all([
      this.prisma.qrScanLog.findMany({ where, include: { qrCode: { select: { id: true, payload: true, product: { select: { id: true, sku: true, name: true } }, location: { select: { id: true, code: true } } } }, actor: { select: { id: true, name: true } } }, orderBy: { scannedAt: 'desc' }, skip: (page - 1) * pageSize, take: pageSize }),
      this.prisma.qrScanLog.count({ where }),
    ]);
    return { data, total, page, pageSize, pageCount: Math.ceil(total / pageSize) };
  }
}
