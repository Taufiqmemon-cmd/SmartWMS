import { IsOptional, IsString, IsUUID, IsEnum, IsNumber, Min, Max, IsBoolean } from 'class-validator';
import { Type } from 'class-transformer';

export enum ReplenishmentStatus {
  OUT_OF_STOCK = 'OUT_OF_STOCK',
  LOW_STOCK = 'LOW_STOCK',
  AT_MINIMUM = 'AT_MINIMUM',
  ABOVE_MINIMUM = 'ABOVE_MINIMUM',
}

export enum ReplenishmentActionStatus {
  PENDING = 'PENDING',
  APPROVED = 'APPROVED',
  ORDERED = 'ORDERED',
  RECEIVED = 'RECEIVED',
  CANCELLED = 'CANCELLED',
}

export class ReplenishmentFilterDto {
  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @IsUUID()
  warehouseId?: string;

  @IsOptional()
  @IsUUID()
  supplierId?: string;

  @IsOptional()
  @IsEnum(ReplenishmentStatus)
  status?: ReplenishmentStatus;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  page?: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  @Max(100)
  pageSize?: number = 20;
}

export class ReplenishmentRecommendationDto {
  product: {
    id: string;
    name: string;
    sku: string;
    unit: string;
    costPrice: string | number | null;
    minimumStock: string | number | null;
    maximumStock: string | number | null;
  };
  warehouse: {
    id: string;
    name: string;
    code: string;
  } | null;
  supplier: {
    id: string;
    name: string;
    code: string;
  } | null;
  grossQuantity: string;
  totalQuantity: string;
  reservedQuantity: string;
  availableQuantity: string;
  minimumStock: string;
  maximumStock: string | number | null;
  targetStock: string | number | null;
  minimumTopUp: string;
  recommendedQuantity: string;
  suggestedQuantity: string;
  status: ReplenishmentStatus;
}

export class ReplenishmentSummaryDto {
  totalProducts: number;
  lowStockProducts: number;
  outOfStockProducts: number;
  atMinimumProducts: number;
  aboveMinimumProducts: number;
  totalRecommendedValue: string | null;
  totalRecommendedQuantity: string;
}

export class CreateReplenishmentOrderDto {
  @IsUUID()
  supplierId: string;

  @IsUUID()
  warehouseId: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsBoolean()
  skipDraft?: boolean = false;

  items: Array<{
    productId: string;
    quantity: number;
    unitCost: number;
  }>;
}

export class ReplenishmentActionDto {
  @IsUUID()
  productId: string;

  @IsUUID()
  warehouseId: string;

  @IsUUID()
  supplierId: string;

  @Type(() => Number)
  @IsNumber()
  @Min(0.001)
  quantity: number;

  @Type(() => Number)
  @IsNumber()
  @Min(0)
  unitCost: number;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class ReplenishmentHistoryFilterDto {
  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @IsUUID()
  warehouseId?: string;

  @IsOptional()
  @IsUUID()
  supplierId?: string;

  @IsOptional()
  @IsEnum(ReplenishmentActionStatus)
  status?: ReplenishmentActionStatus;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  page?: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  @Max(100)
  pageSize?: number = 20;
}

export class ReplenishmentHistoryItemDto {
  id: string;
  product: {
    id: string;
    name: string;
    sku: string;
    unit: string;
  };
  warehouse: {
    id: string;
    name: string;
    code: string;
  };
  supplier: {
    id: string;
    name: string;
    code: string;
  };
  quantity: string;
  unitCost: string;
  totalCost: string;
  status: ReplenishmentActionStatus;
  purchaseOrderId: string | null;
  purchaseOrderNumber: string | null;
  createdAt: string;
  orderedAt: string | null;
  receivedAt: string | null;
}