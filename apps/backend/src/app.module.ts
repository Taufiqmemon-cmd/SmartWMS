import { Module } from '@nestjs/common';
import { ThrottlerModule, ThrottlerGuard } from '@nestjs/throttler';
import { createObserveModule } from '@nestjs/observe';
import { APP_GUARD } from '@nestjs/core';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { WarehousesController } from './warehouses/warehouses.controller.js';
import { WarehousesService } from './warehouses/warehouses.service.js';
import { LocationsController } from './locations/locations.controller.js';
import { LocationsService } from './locations/locations.service.js';
import { ProductsController } from './products/products.controller.js';
import { ProductsService } from './products/products.service.js';
import { InventoryController } from './inventory/inventory.controller.js';
import { InventoryService } from './inventory/inventory.service.js';
import { SuppliersController } from './suppliers/suppliers.controller.js';
import { SuppliersService } from './suppliers/suppliers.service.js';
import { ReportsController } from './reports/reports.controller.js';
import { ReportsService } from './reports/reports.service.js';
import { OrdersController } from './orders/orders.controller.js';
import { OrdersService } from './orders/orders.service.js';
import { CustomersController } from './customers/customers.controller.js';
import { CustomersService } from './customers/customers.service.js';
import { ShipmentsController } from './shipments/shipments.controller.js';
import { ShipmentsService } from './shipments/shipments.service.js';
import { StockAuditsModule } from './stock-audits/stock-audits.module.js';
import { ImportsModule } from './imports/imports.module.js';
import { ReplenishmentModule } from './replenishment/replenishment.module.js';
import { AuthModule } from './auth/auth.module.js';
import { AuthGuard } from './auth/auth.guard.js';
import { AdminController } from './admin/admin.controller.js';
import { AssistantModule } from './assistant/assistant.module.js';
import { SettingsModule } from './settings/settings.module.js';
import { ProfileModule } from './profile/profile.module.js';
import { InventoryValuationService } from './inventory/inventory-valuation.service.js';
import { getObserveConfig, getNodeEnv } from './common/env.validation.js';
import { QrCodesModule } from './qr-codes/qr-codes.module.js';
import { AutomationModule } from './automation/automation.module.js';

export const { ObserveModule, ObserveInstrument } = createObserveModule();

const observeConfig = getObserveConfig();
const isProd = getNodeEnv() === 'production';

@Module({
  imports: [
    PrismaModule,
    AuthModule,
    AssistantModule,
    StockAuditsModule,
    ImportsModule,
    ReplenishmentModule,
    SettingsModule,
    ProfileModule,
    QrCodesModule,
    AutomationModule,
    // Global rate limiting
    ThrottlerModule.forRoot([{
      ttl: isProd ? 60000 : 10000, // 1 minute in prod, 10 seconds in dev
      limit: isProd ? 100 : 1000,  // 100 req/min in prod, 1000 in dev
    }]),
    // Distributed tracing, auto-correlated logs, request/job metrics, error
    // telemetry, alarms, and more — out of the box. Sign up at https://observe.nestjs.com,
    // then run `npx @nestjs/observe link` to write your key pair into .env.
    ...(observeConfig
      ? [ObserveModule.forRoot({ appKey: observeConfig.appKey, appSecret: observeConfig.appSecret, serviceId: 'api' })]
      : []),
  ],
  controllers: [AppController, WarehousesController, LocationsController, ProductsController, InventoryController, SuppliersController, ReportsController, OrdersController, CustomersController, ShipmentsController, AdminController],
  providers: [
    AppService,
    WarehousesService,
    LocationsService,
    ProductsService,
    InventoryService,
    SuppliersService,
    ReportsService,
    OrdersService,
    CustomersService,
    ShipmentsService,
    InventoryValuationService,
    { provide: APP_GUARD, useExisting: AuthGuard },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
  ],
})
export class AppModule {}
