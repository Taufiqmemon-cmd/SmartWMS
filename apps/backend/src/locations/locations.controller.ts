import { BadRequestException, Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { LocationType, Prisma } from '../generated/prisma/client.js';
import { LocationsService } from './locations.service.js';
import { Roles } from '../auth/roles.decorator.js';
const types=new Set(Object.values(LocationType));
const fields=['warehouseId','code','name','type','zone','aisle','rack','shelf','bin','capacity','isActive'];
function validate(body:unknown,partial=false):asserts body is Record<string,unknown>{if(!body||typeof body!=='object'||Array.isArray(body))throw new BadRequestException('Request body must be a JSON object');const d=body as Record<string,unknown>;const bad=Object.keys(d).filter(k=>!fields.includes(k));if(bad.length)throw new BadRequestException(`Unsupported field(s): ${bad.join(', ')}`);if(!partial&&(!('warehouseId'in d)||!('code'in d)))throw new BadRequestException('Warehouse and location code are required');if(partial&&!Object.keys(d).length)throw new BadRequestException('At least one field is required for update');for(const f of ['warehouseId','code'])if(f in d&&(typeof d[f]!=='string'||!(d[f] as string).trim()))throw new BadRequestException(`${f} must be a non-empty string`);for(const f of ['name','zone','aisle','rack','shelf','bin'])if(f in d&&d[f]!==null&&typeof d[f]!=='string')throw new BadRequestException(`${f} must be a string or null`);if('type'in d&&(typeof d.type!=='string'||!types.has(d.type as LocationType)))throw new BadRequestException('Invalid location type');if('capacity'in d&&d.capacity!==null&&(!Number.isFinite(Number(d.capacity))||Number(d.capacity)<0))throw new BadRequestException('capacity must be zero or greater');if('isActive'in d&&typeof d.isActive!=='boolean')throw new BadRequestException('isActive must be a boolean');for(const f of ['warehouseId','code','name','zone','aisle','rack','shelf','bin'])if(typeof d[f]==='string')d[f]=(d[f] as string).trim()}
@Controller('locations')
export class LocationsController{
 constructor(private readonly service:LocationsService){}
 @Get('summary') summary(){return this.service.summary()}
 @Get() findAll(@Query('warehouseId') warehouseId?:string,@Query('type') type?:string,@Query('status') status?:string,@Query('search') search?:string,@Query('page') page?:string,@Query('pageSize') pageSize?:string){return this.service.findAll({warehouseId,type,status,search,page:Number(page)||1,pageSize:Number(pageSize)||100})}
 @Get(':id') findOne(@Param('id') id:string){return this.service.findOne(id)}
 @Post() @Roles('ADMIN','MANAGER','SUPERVISOR') create(@Body() body:unknown){validate(body);const d=body as Record<string,unknown>;const data:Prisma.WarehouseLocationCreateInput={warehouse:{connect:{id:d.warehouseId as string}},code:d.code as string,...(d.name!==undefined?{name:d.name as string|null}:{}),...(d.type?{type:d.type as LocationType}:{}),...(d.zone!==undefined?{zone:d.zone as string|null}:{}),...(d.aisle!==undefined?{aisle:d.aisle as string|null}:{}),...(d.rack!==undefined?{rack:d.rack as string|null}:{}),...(d.shelf!==undefined?{shelf:d.shelf as string|null}:{}),...(d.bin!==undefined?{bin:d.bin as string|null}:{}),...(d.capacity!==undefined?{capacity:d.capacity===null?null:new Prisma.Decimal(d.capacity as number|string)}:{}),...(d.isActive!==undefined?{isActive:d.isActive as boolean}:{})};return this.service.create(data)}
 @Patch(':id') @Roles('ADMIN','MANAGER','SUPERVISOR') update(@Param('id') id:string,@Body() body:unknown){
  validate(body,true);
  const d=body as Record<string,unknown>;
  const data:Prisma.WarehouseLocationUpdateInput={
   ...(d.warehouseId?{warehouse:{connect:{id:d.warehouseId as string}}}:{}),
   ...(d.code?{code:d.code as string}:{}),
   ...(d.name!==undefined?{name:d.name as string|null}:{}),
   ...(d.type?{type:d.type as LocationType}:{}),
   ...(d.zone!==undefined?{zone:d.zone as string|null}:{}),
   ...(d.aisle!==undefined?{aisle:d.aisle as string|null}:{}),
   ...(d.rack!==undefined?{rack:d.rack as string|null}:{}),
   ...(d.shelf!==undefined?{shelf:d.shelf as string|null}:{}),
   ...(d.bin!==undefined?{bin:d.bin as string|null}:{}),
   ...(d.capacity!==undefined?{capacity:d.capacity===null?null:new Prisma.Decimal(d.capacity as number|string)}:{}),
   ...(d.isActive!==undefined?{isActive:d.isActive as boolean}:{}),
  };
  return this.service.update(id,data,typeof d.warehouseId==='string'?d.warehouseId:undefined);
 }
 @Delete(':id') @Roles('ADMIN','MANAGER') remove(@Param('id') id:string){return this.service.remove(id)}
}
