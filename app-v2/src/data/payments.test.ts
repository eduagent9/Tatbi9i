import { describe, expect, it, vi } from 'vitest';
import type { SqliteExecutor } from './sqlite-database';
import { PaymentRepository } from './payments';

function fakeDb(collected=200,failPayment=false,openVehicleDay=true,failCashSession=false,activeCashSession=false) {
  const invoice={id:'i1',customer_id:'c1',total_minor:1000,collected_minor:collected,status:'confirmed',confirmed_at:'2026-11-20T10:00:00Z'};
  const db:SqliteExecutor={
    execute:vi.fn(async()=>undefined),
    query:vi.fn(async(sql:string)=>sql.includes('FROM vehicle_day_sessions')?{values:openVehicleDay?[{id:'day-1'}]:[]}:sql.includes('FROM cash_sessions')?{values:activeCashSession?[{id:'cash-1'}]:[]}:{values:[{...invoice}]}),
    run:vi.fn(async(sql:string,values?:unknown[])=>{
      if(sql.includes('UPDATE invoices')) invoice.collected_minor=Number(values?.[0]);
      if(failPayment&&sql.includes('INSERT INTO payments')) throw new Error('payment insert failed');
      if(failCashSession&&sql.includes('INSERT INTO cash_sessions')) throw new Error('cash session insert failed');
    }),
    beginTransaction:vi.fn(async()=>undefined),commitTransaction:vi.fn(async()=>undefined),rollbackTransaction:vi.fn(async()=>undefined),
  };
  return {db,invoice};
}
const input={id:'pay1',invoiceId:'i1',amountMinor:300,method:'cash' as const,receivedBy:'u1'};

describe('PaymentRepository',()=>{
  it('records a partial debt payment and updates invoice balance',async()=>{
    const {db,invoice}=fakeDb(200);
    const result=await new PaymentRepository(db,()=> '2026-11-20T12:00:00Z',()=> 'audit1').collect(input);
    expect(invoice.collected_minor).toBe(500);
    expect(result).toMatchObject({totalMinor:1000,collectedMinor:500,dueMinor:500});
    expect(db.commitTransaction).toHaveBeenCalledOnce();
  });
  it('adds a cash debt collection from the car to the open vehicle-day cash total',async()=>{
    const {db,invoice}=fakeDb(200);
    const result=await new PaymentRepository(db,()=> '2026-11-20T12:00:00Z',()=> 'audit1').collect({...input,vehicleId:'vehicle-1'});
    expect(invoice.collected_minor).toBe(500);
    expect(result.dueMinor).toBe(500);
    expect(db.run).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO cash_sessions'),expect.arrayContaining(['u1','vehicle-1']));
    expect(db.run).toHaveBeenCalledWith(expect.stringContaining('UPDATE vehicle_day_sessions SET expected_cash_minor=expected_cash_minor+?'),[300,'vehicle-1','u1','2026-11-20']);
    expect(db.commitTransaction).toHaveBeenCalledOnce();
  });

  it('rejects cash debt collection from a car when its vehicle day is closed',async()=>{
    const {db}=fakeDb(200,false,false);
    await expect(new PaymentRepository(db).collect({...input,vehicleId:'vehicle-1'})).rejects.toThrow('خاصك تفتح جلسة السيارة');
    expect(db.rollbackTransaction).toHaveBeenCalledOnce();
    expect(db.commitTransaction).not.toHaveBeenCalled();
  });

  it('rolls back debt payment if vehicle cash-session tracking fails',async()=>{
    const {db}=fakeDb(200,false,true,true);
    await expect(new PaymentRepository(db).collect({...input,vehicleId:'vehicle-1'})).rejects.toThrow('cash session insert failed');
    expect(db.rollbackTransaction).toHaveBeenCalledOnce();
    expect(db.commitTransaction).not.toHaveBeenCalled();
  });

  it('rejects payment greater than remaining debt',async()=>{
    const {db}=fakeDb(900);
    await expect(new PaymentRepository(db).collect(input)).rejects.toThrow('أكبر من الدين');
    expect(db.rollbackTransaction).toHaveBeenCalledOnce();
  });
  it('rolls back if payment history cannot be inserted',async()=>{
    const {db}=fakeDb(200,true);
    await expect(new PaymentRepository(db).collect(input)).rejects.toThrow('payment insert failed');
    expect(db.rollbackTransaction).toHaveBeenCalledOnce();
    expect(db.commitTransaction).not.toHaveBeenCalled();
  });

  it('lists only outstanding confirmed invoices with their customer and due balance',async()=>{
    const {db}=fakeDb(200);
    db.query=vi.fn(async(sql:string)=>sql.includes('JOIN customers')
      ? {values:[{invoiceId:'i1',invoiceNumber:'F-001',customerId:'c1',customerName:'متجر',totalMinor:1000,collectedMinor:200,dueMinor:800}]}
      : {values:[{id:'i1',customer_id:'c1',total_minor:1000,collected_minor:200,status:'confirmed',confirmed_at:'2026-11-20T10:00:00Z'}]});
    const rows=await new PaymentRepository(db).listOutstanding();
    expect(rows).toEqual([{invoiceId:'i1',invoiceNumber:'F-001',customerId:'c1',customerName:'متجر',totalMinor:1000,collectedMinor:200,dueMinor:800}]);
    expect(db.query).toHaveBeenCalledWith(expect.stringContaining("i.confirmed_at IS NOT NULL"));
  });

  it('rejects zero and fractional-cent payments',async()=>{
    const {db}=fakeDb();
    const repo=new PaymentRepository(db);
    await expect(repo.collect({...input,amountMinor:0})).rejects.toThrow(RangeError);
    await expect(repo.collect({...input,amountMinor:1.5})).rejects.toThrow(RangeError);
    expect(db.beginTransaction).not.toHaveBeenCalled();
  });
});
