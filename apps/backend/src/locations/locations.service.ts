import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
type LocationFilter={warehouseId?:string;type?:string;status?:string;search?:string;page:number;pageSize:number};
@Injectable()
export class LocationsService{
 constructor(private readonly prisma:PrismaService){}
 async findAll(filter:LocationFilter){const page=Math.max(1,filter.page),pageSize=Math.min(200,Math.max(1,filter.pageSize)),term=filter.search?.trim();const where={...(filter.warehouseId?{warehouseId:filter.warehouseId}:{}),...(filter.type?{type:filter.type as never}:{}),...(filter.status==='active'?{isActive:true}:filter.status==='inactive'?{isActive:false}:{}),...(term?{OR:[{code:{contains:term,mode:'insensitive' as const}},{name:{contains:term,mode:'insensitive' as const}},{zone:{contains:term,mode:'insensitive' as const}},{aisle:{contains:term,mode:'insensitive' as const}},{rack:{contains:term,mode:'insensitive' as const}},{shelf:{contains:term,mode:'insensitive' as const}},{bin:{contains:term,mode:'insensitive' as const}},{warehouse:{is:{name:{contains:term,mode:'insensitive' as const}}}},{warehouse:{is:{code:{contains:term,mode:'insensitive' as const}}}}]}:{})};const[data,total]=await Promise.all([this.prisma.warehouseLocation.findMany({where,skip:(page-1)*pageSize,take:pageSize,orderBy:[{warehouse:{name:'asc'}},{code:'asc'}],include:{warehouse:{select:{id:true,code:true,name:true}},inventory:{select:{id:true,quantity:true,reserved:true,product:{select:{id:true,sku:true,name:true,unit:true}}}},_count:{select:{inventory:true,outgoing:true,incoming:true}}}}),this.prisma.warehouseLocation.count({where})]);return{data,total,page,pageSize,pageCount:Math.ceil(total/pageSize)}}
 async summary(){const locations=await this.prisma.warehouseLocation.findMany({select:{id:true,isActive:true,capacity:true,inventory:{select:{quantity:true}}}});const occupied=locations.filter(l=>l.inventory.some(i=>new Prisma.Decimal(i.quantity).gt(0))).length;const capacity=locations.reduce((a,l)=>a+(l.capacity?Number(l.capacity):0),0);const current=locations.reduce((a,l)=>a+l.inventory.reduce((n,i)=>n+Number(i.quantity),0),0);return{total:locations.length,active:locations.filter(l=>l.isActive).length,occupied,available:locations.length-occupied,capacity,occupancy:current,utilization:capacity?Math.min(100,current/capacity*100):null}}
 async findOne(id:string){const row=await this.prisma.warehouseLocation.findUnique({where:{id},include:{warehouse:true,inventory:{include:{product:true}},_count:{select:{outgoing:true,incoming:true}}}});if(!row)throw new NotFoundException('Location not found');return row}
 async create(data:Prisma.WarehouseLocationCreateInput){try{return await this.prisma.warehouseLocation.create({data,include:{warehouse:true}})}catch(e){this.handle(e)}}
 async update(id:string,data:Prisma.WarehouseLocationUpdateInput,requestedWarehouseId?:string){
  try{
   return await this.prisma.$transaction(async tx=>{
    const current=await tx.warehouseLocation.findUnique({where:{id},select:{id:true,warehouseId:true}});
    if(!current)throw new NotFoundException('Location not found');
    if(requestedWarehouseId&&requestedWarehouseId!==current.warehouseId){
     const [inventoryReferences,movementReferences]=await Promise.all([
      tx.inventory.count({where:{locationId:id}}),
      tx.stockMovement.count({where:{OR:[{fromLocationId:id},{toLocationId:id}]}}),
     ]);
     const references=[];
     if(inventoryReferences)references.push('inventory records');
     if(movementReferences)references.push('stock movement history');
     if(references.length)throw new ConflictException(`Cannot reassign warehouse: this location is referenced by ${references.join(' and ')}.`);
    }
    return tx.warehouseLocation.update({where:{id},data,include:{warehouse:true}});
   },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});
  }catch(e){this.handle(e)}
 }
 async remove(id:string){await this.findOne(id);try{return await this.prisma.warehouseLocation.delete({where:{id}})}catch(e){this.handle(e)}}
 private handle(e:unknown):never{if(typeof e==='object'&&e!==null&&'code'in e){if(e.code==='P2002')throw new ConflictException('Location code must be unique within its warehouse');if(e.code==='P2003')throw new ConflictException('This location is referenced by inventory or stock movements and cannot be deleted');if(e.code==='P2025')throw new NotFoundException('Warehouse or location not found');if(e.code==='P2034')throw new ConflictException('Location changed concurrently; retry the update')}throw e}
}
