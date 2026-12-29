import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { SettingsService } from '../settings/settings.service.js';
type CreateData=Record<string,any>;

function fulfillmentPayloadHash(mode:'pick'|'pack',items:Array<{shipmentItemId:string;quantity:number|string}>){
 const normalized=items.map(item=>{
  const quantity=new Prisma.Decimal(item.quantity);
  if(!quantity.isFinite()||quantity.lte(0))throw new ConflictException('Fulfillment quantities must be positive finite values');
  return{shipmentItemId:item.shipmentItemId,quantity:quantity.toString()};
 }).sort((a,b)=>a.shipmentItemId.localeCompare(b.shipmentItemId));
 return createHash('sha256').update(JSON.stringify({mode,items:normalized})).digest('hex');
}

@Injectable()
export class ShipmentsService{
 constructor(
  private readonly prisma:PrismaService,
  private readonly settings:SettingsService,
 ){}
 async eligibleOrders(){
  const orders=await this.prisma.salesOrder.findMany({
   where:{status:{in:['CONFIRMED','PARTIALLY_SHIPPED']}},
   orderBy:{createdAt:'desc'},
   include:{
    customer:{select:{name:true}},
    warehouse:{select:{name:true}},
    items:{include:{
     product:{select:{id:true,name:true,sku:true}},
     reservations:{where:{releasedAt:null},include:{inventory:{include:{location:{include:{warehouse:{select:{name:true}}}}}}}},
    }},
   },
  });
  const lineIds=orders.flatMap(order=>order.items.map(item=>item.id));
  if(!lineIds.length)return [];
  const pendingItems=await this.prisma.shipmentItem.findMany({
   where:{salesOrderItemId:{in:lineIds},shipment:{status:{in:['READY','PICKING','PACKED']}}},
   select:{salesOrderItemId:true,locationId:true,quantity:true},
  });
  const pendingByLineLocation=new Map<string,Prisma.Decimal>();
  for(const item of pendingItems){
   const key=`${item.salesOrderItemId}:${item.locationId}`;
   pendingByLineLocation.set(key,(pendingByLineLocation.get(key)??new Prisma.Decimal(0)).plus(item.quantity));
  }
  return orders.map(order=>{
   const items=order.items.map(item=>{
    const locations=new Map<string,{
     locationId:string;code:string;warehouseName:string;reservedQuantity:Prisma.Decimal;remainingReserved:Prisma.Decimal;
    }>();
    for(const reservation of item.reservations){
     const {inventory}=reservation;
     const {location}=inventory;
     if(reservation.releasedAt||inventory.productId!==item.productId||!location.isActive||location.warehouseId!==order.warehouseId)continue;
     const row=locations.get(location.id)??{
      locationId:location.id,
      code:location.code,
      warehouseName:location.warehouse.name,
      reservedQuantity:new Prisma.Decimal(0),
      remainingReserved:new Prisma.Decimal(0),
     };
     const remainingReserved=Prisma.Decimal.max(new Prisma.Decimal(reservation.quantity).minus(reservation.fulfilledQuantity),0);
     row.reservedQuantity=row.reservedQuantity.plus(remainingReserved);
     row.remainingReserved=row.remainingReserved.plus(remainingReserved);
     locations.set(location.id,row);
    }
    const pendingForLine=pendingItems.filter(pending=>pending.salesOrderItemId===item.id)
     .reduce((sum,pending)=>sum.plus(pending.quantity),new Prisma.Decimal(0));
    let lineBudget=Prisma.Decimal.max(new Prisma.Decimal(item.quantity).minus(item.shippedQuantity).minus(pendingForLine),0);
    const reservations=[...locations.values()].sort((a,b)=>a.code.localeCompare(b.code)).map(location=>{
     const pending=pendingByLineLocation.get(`${item.id}:${location.locationId}`)??new Prisma.Decimal(0);
     const remaining=Prisma.Decimal.max(location.remainingReserved.minus(pending),0);
     const eligible=Prisma.Decimal.min(remaining,lineBudget);
     lineBudget=lineBudget.minus(eligible);
     return{
      locationId:location.locationId,
      code:location.code,
      warehouseName:location.warehouseName,
      reservedQuantity:location.reservedQuantity.toString(),
      remainingEligibleQuantity:eligible.toString(),
     };
    }).filter(location=>new Prisma.Decimal(location.remainingEligibleQuantity).gt(0));
    const alreadyReservedQuantity=[...locations.values()]
     .reduce((sum,location)=>sum.plus(location.reservedQuantity),new Prisma.Decimal(0));
    const remainingEligibleQuantity=reservations.reduce((sum,location)=>sum.plus(location.remainingEligibleQuantity),new Prisma.Decimal(0));
    return{
     id:item.id,
     product:item.product,
     orderedQuantity:item.quantity.toString(),
     alreadyReservedQuantity:alreadyReservedQuantity.toString(),
     remainingEligibleQuantity:remainingEligibleQuantity.toString(),
     reservations,
    };
   }).filter(item=>new Prisma.Decimal(item.remainingEligibleQuantity).gt(0));
   return{
    id:order.id,
    orderNumber:order.orderNumber,
    status:order.status,
    warehouseId:order.warehouseId,
    customer:order.customer,
    warehouse:order.warehouse,
    items,
   };
  }).filter(order=>order.items.length>0);
 }
 async list(f:{status?:string;search?:string;page:number;pageSize:number}){const page=Math.max(1,f.page),pageSize=Math.min(100,Math.max(1,f.pageSize)),search=f.search?.trim();const where={...(f.status?{status:f.status as never}:{}),...(search?{OR:[{shipmentNumber:{contains:search,mode:'insensitive' as const}},{trackingNumber:{contains:search,mode:'insensitive' as const}},{salesOrder:{orderNumber:{contains:search,mode:'insensitive' as const} }},{salesOrder:{customer:{name:{contains:search,mode:'insensitive' as const}}}}]}:{})};const[data,total]=await Promise.all([this.prisma.shipment.findMany({where,skip:(page-1)*pageSize,take:pageSize,orderBy:{createdAt:'desc'},include:{salesOrder:{include:{customer:true,warehouse:true}},items:{include:{salesOrderItem:{include:{product:true}},location:true}}}}),this.prisma.shipment.count({where})]);return{data,total,page,pageSize,pageCount:Math.ceil(total/pageSize)}}
 async actors(){return this.prisma.user.findMany({where:{isActive:true},select:{id:true,name:true,role:true},orderBy:{name:'asc'}})}
 async get(id:string){const row=await this.prisma.shipment.findUnique({where:{id},include:{salesOrder:{include:{customer:true,warehouse:true,items:{include:{product:true}}}},items:{include:{salesOrderItem:{include:{product:true}},location:true}},events:{orderBy:{createdAt:'asc'},include:{createdBy:{select:{name:true}}}}}});if(!row)throw new NotFoundException('Shipment not found');return row}
 async create(data:CreateData){
  try{
   return await this.prisma.$transaction(async tx=>{
    const order=await tx.salesOrder.findUnique({where:{id:data.salesOrderId},include:{items:{include:{reservations:{where:{releasedAt:null}}}}}});
    if(!order)throw new NotFoundException('Sales order not found');
    if(!['CONFIRMED','PARTIALLY_SHIPPED'].includes(order.status))throw new ConflictException('Shipments can only be created for confirmed, unfulfilled sales orders');
    const requestedByLine = new Map<string, Prisma.Decimal>();
    const requestedByLocation = new Map<string, Prisma.Decimal>();
    const uniqueShipmentLines=new Set<string>();
    for (const line of data.items) {
     const quantity = new Prisma.Decimal(line.quantity);
     if (!quantity.isFinite() || quantity.lte(0)) throw new ConflictException('Shipment quantities must be positive finite values');
     const uniqueKey=`${line.salesOrderItemId}:${line.locationId}`;
     if(uniqueShipmentLines.has(uniqueKey))throw new ConflictException('A shipment line and reserved location may only be added once');
     uniqueShipmentLines.add(uniqueKey);
     const lineTotal = requestedByLine.get(line.salesOrderItemId) ?? new Prisma.Decimal(0);
     requestedByLine.set(line.salesOrderItemId, lineTotal.plus(quantity));
     const locationKey = `${line.salesOrderItemId}:${line.locationId}`;
     const locationTotal = requestedByLocation.get(locationKey) ?? new Prisma.Decimal(0);
     requestedByLocation.set(locationKey, locationTotal.plus(quantity));
    }
    const items=[];
    for(const line of data.items){
     const orderItem=order.items.find(i=>i.id===line.salesOrderItemId);
     if(!orderItem)throw new ConflictException('Shipment line does not belong to the selected order');
     const location=await tx.warehouseLocation.findFirst({where:{id:line.locationId,warehouseId:order.warehouseId,isActive:true}});
     if(!location)throw new ConflictException('Shipment location must be active and belong to the sales order warehouse');
     const pending=await tx.shipmentItem.aggregate({where:{salesOrderItemId:orderItem.id,shipment:{status:{in:['READY','PICKING','PACKED']}}},_sum:{quantity:true}});
     const outstanding=new Prisma.Decimal(orderItem.quantity).minus(orderItem.shippedQuantity).minus(pending._sum.quantity||0);
     const requested=requestedByLine.get(orderItem.id)!;
     if(requested.gt(outstanding))throw new ConflictException('Shipment quantity exceeds the unshipped order quantity');
     const inventory=await tx.inventory.findUnique({where:{productId_locationId:{productId:orderItem.productId,locationId:location.id}}});
     const reserved=orderItem.reservations.filter(r=>!r.releasedAt&&r.inventoryId===inventory?.id).reduce((sum,r)=>sum.plus(new Prisma.Decimal(r.quantity).minus(r.fulfilledQuantity)),new Prisma.Decimal(0));
     const alreadyInReady=await tx.shipmentItem.aggregate({where:{salesOrderItemId:orderItem.id,locationId:location.id,shipment:{status:{in:['READY','PICKING','PACKED']}}},_sum:{quantity:true}});
     const requestedAtLocation=requestedByLocation.get(`${orderItem.id}:${location.id}`)!;
     if(requestedAtLocation.plus(alreadyInReady._sum.quantity||0).gt(reserved))throw new ConflictException('Shipment quantity is not covered by this order reservation at the selected location');
     items.push({salesOrderItemId:orderItem.id,locationId:location.id,quantity:new Prisma.Decimal(line.quantity)});
    }
    const shipment=await tx.shipment.create({data:{shipmentNumber:`SHP-${new Date().toISOString().slice(0,10).replaceAll('-','')}-${crypto.randomUUID().slice(0,8).toUpperCase()}`,salesOrderId:order.id,fulfillmentRequired:true,packageCount:data.packageCount||1,carrier:data.carrier||undefined,trackingNumber:data.trackingNumber||undefined,expectedDelivery:data.expectedDelivery?new Date(data.expectedDelivery):undefined,shippingAddress:data.shippingAddress||undefined,items:{create:items}},include:{items:true}});
    await tx.shipmentEvent.create({data:{shipmentId:shipment.id,toStatus:'READY',note:'Shipment created'}});
    return shipment;
   },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});
  }catch(error){this.handle(error)}
 }
 async pick(id:string,data:{createdById:string;idempotencyKey:string;items:Array<{shipmentItemId:string;quantity:number|string}>}){return this.fulfill(id,'pick',data)}
 async pack(id:string,data:{createdById:string;idempotencyKey:string;items:Array<{shipmentItemId:string;quantity:number|string}>}){return this.fulfill(id,'pack',data)}
 private async fulfill(id:string,mode:'pick'|'pack',data:{createdById:string;idempotencyKey:string;items:Array<{shipmentItemId:string;quantity:number|string}>}){
  if(!data.items.length||new Set(data.items.map(item=>item.shipmentItemId)).size!==data.items.length)throw new ConflictException('Provide distinct shipment lines to process');
  const payloadHash=fulfillmentPayloadHash(mode,data.items);
  try{return await this.prisma.$transaction(async tx=>{
   const replay=await tx.shipmentEvent.findUnique({where:{operationKey:data.idempotencyKey}});
   if(replay){
    if(replay.shipmentId!==id)throw new ConflictException('Operation key belongs to another shipment');
    const savedHash=replay.note?.match(/\[payload-sha256:([a-f0-9]{64})\]$/)?.[1];
    if(savedHash!==payloadHash)throw new ConflictException('Operation key was already used for a different or unverifiable shipment action payload');
    return tx.shipment.findUniqueOrThrow({where:{id},include:{items:true,events:{orderBy:{createdAt:'asc'}}}});
   }
   const user=await tx.user.findFirst({where:{id:data.createdById,isActive:true},select:{id:true}});if(!user)throw new ConflictException('An active operator is required');
   const shipment=await tx.shipment.findUnique({where:{id},include:{items:true}});if(!shipment)throw new NotFoundException('Shipment not found');
   if(!shipment.fulfillmentRequired)throw new ConflictException('This legacy shipment does not require pick/pack processing');
   if(mode==='pick'&&!['READY','PICKING'].includes(shipment.status))throw new ConflictException('Only ready or picking shipments can be picked');
   if(mode==='pack'&&!['PICKING','PACKED'].includes(shipment.status))throw new ConflictException('Shipment must be in picking or packed status');
   for(const input of data.items){const line=shipment.items.find(item=>item.id===input.shipmentItemId);if(!line)throw new ConflictException('Shipment item does not belong to this shipment');const quantity=new Prisma.Decimal(input.quantity);const available=mode==='pick'?new Prisma.Decimal(line.quantity).minus(line.pickedQuantity):new Prisma.Decimal(line.pickedQuantity).minus(line.packedQuantity);if(quantity.lte(0)||quantity.gt(available))throw new ConflictException(mode==='pick'?'Pick quantity exceeds the remaining shipment quantity':'Pack quantity exceeds the un-packed picked quantity');const changed=await tx.shipmentItem.updateMany({where:{id:line.id,pickedQuantity:line.pickedQuantity,packedQuantity:line.packedQuantity},data:mode==='pick'?{pickedQuantity:{increment:quantity}}:{packedQuantity:{increment:quantity}}});if(changed.count!==1)throw new ConflictException('Shipment quantities changed concurrently; retry');}
   const updatedItems=await tx.shipmentItem.findMany({where:{shipmentId:id}});const allPacked=updatedItems.every(item=>new Prisma.Decimal(item.packedQuantity).gte(item.quantity));const next=mode==='pick'?'PICKING':allPacked?'PACKED':'PICKING';
   const updated=await tx.shipment.update({where:{id},data:{status:next}});await tx.shipmentEvent.create({data:{shipmentId:id,fromStatus:shipment.status,toStatus:next,createdById:user.id,operationKey:data.idempotencyKey,note:`${mode==='pick'?'Picked':'Packed'} ${data.items.length} shipment line(s) [payload-sha256:${payloadHash}]`}});
   return updated;
  },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable})}catch(error){this.handle(error)}
 }
 async dispatch(id:string,createdById:string){
  const {negativeStockPolicy}=await this.settings.getSettings();
  try{return await this.prisma.$transaction(async tx=>{
   const user=await tx.user.findFirst({where:{id:createdById,isActive:true},select:{id:true}});
   if(!user)throw new ConflictException('An active user is required to record dispatch');
   const shipment=await tx.shipment.findUnique({where:{id},include:{salesOrder:{include:{items:true}},items:{include:{salesOrderItem:true,location:true}}}});
   if(!shipment)throw new NotFoundException('Shipment not found');
   if(shipment.fulfillmentRequired?shipment.status!=='PACKED':shipment.status!=='READY')throw new ConflictException(shipment.fulfillmentRequired?'Shipment must be fully picked and packed before dispatch':'Only a ready shipment can be dispatched');
   for(const line of shipment.items){
    if(line.location&&!line.location.isActive)throw new ConflictException('Shipment location must be active at dispatch');
    let remaining=new Prisma.Decimal(line.quantity);
    const inventory=await tx.inventory.findUnique({where:{productId_locationId:{productId:line.salesOrderItem.productId,locationId:line.locationId}}});
    if(!inventory)throw new ConflictException('Reserved inventory is missing from the shipment location');
    const reservations=await tx.inventoryReservation.findMany({where:{salesOrderItemId:line.salesOrderItemId,inventoryId:inventory.id,releasedAt:null},orderBy:{createdAt:'asc'}});
    for(const reservation of reservations){
     const unfulfilled=new Prisma.Decimal(reservation.quantity).minus(reservation.fulfilledQuantity);
     if(unfulfilled.lte(0))continue;
     const take=unfulfilled.gte(remaining)?remaining:unfulfilled;
     const where={id:inventory.id,reserved:{gte:take},...(negativeStockPolicy?{}:{quantity:{gte:take}})};
     const updated=await tx.inventory.updateMany({where,data:{quantity:{decrement:take},reserved:{decrement:take}}});
     if(updated.count!==1)throw new ConflictException('Stock changed during dispatch; transaction rolled back');
     await tx.inventoryReservation.update({where:{id:reservation.id},data:{fulfilledQuantity:{increment:take}}});
     remaining=remaining.minus(take);
     if(remaining.lte(0))break;
    }
    if(remaining.gt(0))throw new ConflictException('Reserved stock is insufficient; transaction rolled back');
    await tx.stockMovement.create({data:{productId:line.salesOrderItem.productId,warehouseId:shipment.salesOrder.warehouseId,fromLocationId:line.locationId,createdById,type:'OUTBOUND',quantity:line.quantity,reference:shipment.shipmentNumber,operationKey:`${shipment.id}:${line.id}`,note:'Shipment dispatch'}});
    await tx.salesOrderItem.update({where:{id:line.salesOrderItemId},data:{shippedQuantity:{increment:line.quantity}}});
   }
   const orderItems=await tx.salesOrderItem.findMany({where:{salesOrderId:shipment.salesOrderId}});
   const fullyShipped=orderItems.every(i=>new Prisma.Decimal(i.shippedQuantity).gte(i.quantity));
   await tx.salesOrder.update({where:{id:shipment.salesOrderId},data:{status:fullyShipped?'SHIPPED':'PARTIALLY_SHIPPED'}});
   const result=await tx.shipment.update({where:{id},data:{status:'DISPATCHED',dispatchedAt:new Date()}});
   await tx.shipmentEvent.create({data:{shipmentId:id,fromStatus:shipment.status,toStatus:'DISPATCHED',createdById,note:'Shipment dispatched'}});
   return result;
  },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable})}catch(error){this.handle(error)}
 }
 async action(id:string,action:string,note?:string){const shipment=await this.get(id);let next:'IN_TRANSIT'|'DELIVERED'|'CANCELLED';if(action==='transit'&&shipment.status==='DISPATCHED')next='IN_TRANSIT';else if(action==='deliver'&&['DISPATCHED','IN_TRANSIT'].includes(shipment.status))next='DELIVERED';else if(action==='cancel'&&['READY','PICKING','PACKED'].includes(shipment.status))next='CANCELLED';else throw new ConflictException(`Cannot ${action} a shipment in ${shipment.status} status`);return this.prisma.$transaction(async tx=>{const updated=await tx.shipment.update({where:{id},data:{status:next,...(next==='DELIVERED'?{deliveredAt:new Date()}:{})}});await tx.shipmentEvent.create({data:{shipmentId:id,fromStatus:shipment.status,toStatus:next,note}});return updated})}
 async update(id:string,data:Record<string,unknown>){const shipment=await this.get(id);if(!['READY','PICKING','PACKED','DISPATCHED','IN_TRANSIT'].includes(shipment.status))throw new ConflictException('Shipment details cannot be edited after delivery or cancellation');return this.prisma.shipment.update({where:{id},data:{...data,expectedDelivery:data.expectedDelivery?new Date(data.expectedDelivery as string):undefined} as never})}
 private handle(error:unknown):never{if(typeof error==='object'&&error!==null&&'code'in error){if(error.code==='P2002')throw new ConflictException('Shipment number or movement key already exists');if(error.code==='P2003')throw new ConflictException('Referenced record does not exist');if(error.code==='P2025')throw new NotFoundException('Shipment or reference not found');if(error.code==='P2034')throw new ConflictException('Concurrent stock operation detected; retry')}throw error}
}
