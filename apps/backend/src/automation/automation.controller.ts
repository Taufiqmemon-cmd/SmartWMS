import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { AutomationService } from './automation.service.js';
import { Roles } from '../auth/roles.decorator.js';

@Controller('automation')
export class AutomationController {
  constructor(private readonly automation: AutomationService) {}

  @Get('events')
  @Roles('ADMIN', 'MANAGER', 'SUPERVISOR')
  listEvents(@Query('type') type?: string, @Query('status') status?: string, @Query('warehouseId') warehouseId?: string, @Query('limit') limit?: string) {
    return this.automation.listEvents(type, status, warehouseId, limit ? Number(limit) : 50);
  }

  @Get('events/:id')
  @Roles('ADMIN', 'MANAGER', 'SUPERVISOR')
  getEvent(@Param('id') id: string) {
    return this.automation.getEvent(id);
  }

  @Post('events')
  @Roles('ADMIN', 'MANAGER')
  createEvent(@Body() body: { type: string; payload?: unknown; warehouseId?: string }) {
    return this.automation.createEvent(body.type, body.payload, body.warehouseId);
  }

  @Post('events/:id/status')
  @Roles('ADMIN', 'MANAGER')
  updateEventStatus(@Param('id') id: string, @Body() body: { status: string }) {
    return this.automation.updateEventStatus(id, body.status);
  }

  @Get('executions')
  @Roles('ADMIN', 'MANAGER', 'SUPERVISOR')
  listExecutions(@Query('eventId') eventId?: string, @Query('status') status?: string, @Query('limit') limit?: string) {
    return this.automation.listExecutions(eventId, status, limit ? Number(limit) : 50);
  }

  @Post('executions')
  @Roles('ADMIN', 'MANAGER')
  createExecution(@Body() body: { eventId?: string; workflowId?: string }) {
    return this.automation.createExecution(body.eventId, body.workflowId);
  }

  @Post('executions/:id/status')
  @Roles('ADMIN', 'MANAGER')
  updateExecution(@Param('id') id: string, @Body() body: { status: string; result?: unknown; error?: string }) {
    return this.automation.updateExecution(id, body.status, body.result, body.error);
  }

  @Get('approvals')
  @Roles('ADMIN', 'MANAGER', 'SUPERVISOR')
  listApprovals(@Query('status') status?: string, @Query('limit') limit?: string) {
    return this.automation.listApprovals(status, limit ? Number(limit) : 50);
  }

  @Post('approvals')
  @Roles('ADMIN', 'MANAGER')
  createApproval(@Body() body: { eventId?: string; type: string; requesterId?: string; notes?: string }) {
    return this.automation.createApproval(body.eventId, body.type, body.requesterId, body.notes);
  }

  @Post('approvals/:id/resolve')
  @Roles('ADMIN', 'MANAGER')
  resolveApproval(@Param('id') id: string, @Body() body: { status: string; approverId: string; notes?: string }) {
    return this.automation.resolveApproval(id, body.status, body.approverId, body.notes);
  }

  @Get('integrations')
  @Roles('ADMIN')
  listIntegrations(@Query('type') type?: string) {
    return this.automation.listIntegrations(type);
  }

  @Post('integrations')
  @Roles('ADMIN')
  upsertIntegration(@Body() body: { type: string; name: string; config?: unknown; isEnabled: boolean }) {
    return this.automation.upsertIntegration(body.type, body.name, body.config, body.isEnabled);
  }

  @Get('cameras')
  @Roles('ADMIN', 'MANAGER', 'SUPERVISOR')
  listCameras(@Query('warehouseId') warehouseId?: string) {
    return this.automation.listCameras(warehouseId);
  }

  @Post('cameras')
  @Roles('ADMIN', 'MANAGER')
  createCamera(@Body() body: { name: string; type: string; url: string; warehouseId?: string; locationId?: string; config?: unknown }) {
    return this.automation.createCamera(body);
  }

  @Get('vision-detections')
  @Roles('ADMIN', 'MANAGER', 'SUPERVISOR')
  listVisionDetections(@Query('cameraId') cameraId?: string, @Query('type') type?: string, @Query('limit') limit?: string) {
    return this.automation.listVisionDetections(cameraId, type, limit ? Number(limit) : 50);
  }

  @Post('vision-detections')
  @Roles('ADMIN', 'MANAGER')
  createVisionDetection(@Body() body: { cameraId?: string; type: string; entityType?: string; entityId?: string; confidence?: number; imageUrl?: string; metadata?: unknown }) {
    return this.automation.createVisionDetection(body);
  }

  @Get('discrepancies')
  @Roles('ADMIN', 'MANAGER', 'SUPERVISOR')
  listDiscrepancies(@Query('status') status?: string, @Query('limit') limit?: string) {
    return this.automation.listDiscrepancies(status, limit ? Number(limit) : 50);
  }

  @Post('discrepancies')
  @Roles('ADMIN', 'MANAGER')
  createDiscrepancy(@Body() body: { productId?: string; locationId?: string; expectedQty: number; detectedQty: number; confidence?: number }) {
    return this.automation.createDiscrepancy(body);
  }
}
