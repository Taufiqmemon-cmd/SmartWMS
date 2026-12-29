import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';

@Injectable()
export class AutomationService {
  constructor(private readonly prisma: PrismaService) {}

  async listEvents(type?: string, status?: string, warehouseId?: string, limit = 50) {
    return this.prisma.automationEvent.findMany({
      where: {
        ...(type ? { type: type as any } : {}),
        ...(status ? { status: status as any } : {}),
        ...(warehouseId ? { warehouseId } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
      include: { executions: true, approvals: true },
    });
  }

  async getEvent(id: string) {
    return this.prisma.automationEvent.findUnique({
      where: { id },
      include: { executions: true, approvals: true },
    });
  }

  async createEvent(type: string, payload: unknown, warehouseId?: string) {
    return this.prisma.automationEvent.create({
      data: {
        type: type as any,
        payload: (payload ?? {}) as any,
        warehouseId,
        status: 'PENDING',
      },
    });
  }

  async updateEventStatus(id: string, status: string) {
    return this.prisma.automationEvent.update({
      where: { id },
      data: { status: status as any, processedAt: new Date() },
    });
  }

  async listExecutions(eventId?: string, status?: string, limit = 50) {
    return this.prisma.automationExecution.findMany({
      where: {
        ...(eventId ? { eventId } : {}),
        ...(status ? { status: status as any } : {}),
      },
      orderBy: { startedAt: 'desc' },
      take: limit,
    });
  }

  async createExecution(eventId: string | undefined, workflowId: string | undefined) {
    return this.prisma.automationExecution.create({
      data: { eventId, workflowId, status: 'PENDING' },
    });
  }

  async updateExecution(id: string, status: string, result?: unknown, error?: string) {
    return this.prisma.automationExecution.update({
      where: { id },
      data: {
        status: status as any,
        completedAt: new Date(),
        ...(result !== undefined ? { result: result as any } : {}),
        ...(error !== undefined ? { error } : {}),
      },
    });
  }

  async listApprovals(status?: string, limit = 50) {
    return this.prisma.automationApproval.findMany({
      where: status ? { status: status as any } : {},
      orderBy: { createdAt: 'desc' },
      take: limit,
      include: { event: true, requester: true, approver: true },
    });
  }

  async createApproval(eventId: string | undefined, type: string, requesterId?: string, notes?: string) {
    return this.prisma.automationApproval.create({
      data: { eventId, type, requesterId, status: 'PENDING', notes },
    });
  }

  async resolveApproval(id: string, status: string, approverId: string, notes?: string) {
    return this.prisma.automationApproval.update({
      where: { id },
      data: { status: status as any, approverId, resolvedAt: new Date(), notes },
    });
  }

  async listIntegrations(type?: string) {
    return this.prisma.automationIntegration.findMany({
      where: type ? { type: type as any } : {},
      orderBy: { createdAt: 'desc' },
    });
  }

  async upsertIntegration(type: string, name: string, config: unknown, isEnabled: boolean) {
    const existing = await this.prisma.automationIntegration.findFirst({ where: { type: type as any, name } });
    if (existing) {
      return this.prisma.automationIntegration.update({
        where: { id: existing.id },
        data: { config: config as any, isEnabled },
      });
    }
    return this.prisma.automationIntegration.create({
      data: { type: type as any, name, config: config as any, isEnabled },
    });
  }

  async listCameras(warehouseId?: string) {
    return this.prisma.cameraConfiguration.findMany({
      where: warehouseId ? { warehouseId } : {},
      orderBy: { createdAt: 'desc' },
    });
  }

  async createCamera(data: { name: string; type: string; url: string; warehouseId?: string; locationId?: string; config?: unknown }) {
    return this.prisma.cameraConfiguration.create({
      data: {
        name: data.name,
        type: data.type as any,
        url: data.url,
        warehouseId: data.warehouseId,
        locationId: data.locationId,
        config: (data.config ?? {}) as any,
        status: 'INACTIVE',
      },
    });
  }

  async listVisionDetections(cameraId?: string, type?: string, limit = 50) {
    return this.prisma.visionDetection.findMany({
      where: {
        ...(cameraId ? { cameraId } : {}),
        ...(type ? { type: type as any } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
  }

  async createVisionDetection(data: { cameraId?: string; type: string; entityType?: string; entityId?: string; confidence?: number; imageUrl?: string; metadata?: unknown }) {
    return this.prisma.visionDetection.create({
      data: {
        cameraId: data.cameraId,
        type: data.type as any,
        entityType: data.entityType,
        entityId: data.entityId,
        confidence: data.confidence ?? 0,
        imageUrl: data.imageUrl,
        metadata: (data.metadata ?? {}) as any,
      },
    });
  }

  async listDiscrepancies(status?: string, limit = 50) {
    return this.prisma.inventoryDiscrepancy.findMany({
      where: status ? { status: status as any } : {},
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
  }

  async createDiscrepancy(data: { productId?: string; locationId?: string; expectedQty: number; detectedQty: number; confidence?: number }) {
    return this.prisma.inventoryDiscrepancy.create({
      data: {
        productId: data.productId,
        locationId: data.locationId,
        expectedQty: data.expectedQty,
        detectedQty: data.detectedQty,
        confidence: data.confidence ?? 0,
        status: 'DETECTED',
      },
    });
  }
}
