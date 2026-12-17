import { describe, expect, it, vi } from 'vitest';
import type { SqliteExecutor } from './sqlite-database';
import { SalesRepository } from './sales';

function fakeDb(stock: number[] = [10], failMovement = false, creditLimit = 0, existingDebt = 0, failCashSession = false, activeCashSession = false, openVehicleDay = true, expiredOnly = false) {
  const balances = stock.map((quantity,index)=>({id:'b'+index,batch_id:'batch'+index,quantity,expiry_date:index===0?'2027-01-01':'2027-06-01',unit_cost_minor:index===0?100:300}));
  const calls: Array<{sql:string;values?:unknown[]}> = [];
  const queryCalls: Array<{sql:string;values?:unknown[]}> = [];
  const db: SqliteExecutor = {
    execute: vi.fn(async () => undefined),
    query: vi.fn(async (sql: string, values?: unknown[]) => {
      queryCalls.push({sql,values});
      if (sql.includes('FROM products')) return {values:[{id:'p1',name:'ماء',base_unit:'piece',purchase_cost_minor:200,sale_price_minor:350}]};
      if (sql.includes('SELECT credit_limit_minor FROM customers')) return {values:[{credit_limit_minor:creditLimit}]};
      if (sql.includes('AS due_minor')) return {values:[{due_minor:existingDebt}]};
      if (sql.includes('FROM vehicle_day_sessions')) return {values:openVehicleDay?[{id:'day-1'}]:[]};
      if (sql.includes('FROM cash_sessions')) return {values:activeCashSession?[{id:'cash-1'}]:[]};
      if (sql.includes('FROM stock_balances')) return {values:expiredOnly?[]:balances.filter(x=>x.quantity>0).map(x=>({...x}))};
      return {values:[]};
    }),
    run: vi.fn(async (sql:string,values?:unknown[]) => {
      calls.push({sql,values});
      if (failMovement && sql.includes('INSERT INTO stock_movements')) throw new Error('movement insert failed');
      if (failCashSession && sql.includes('INSERT INTO cash_sessions')) throw new Error('cash session insert failed');
      if (sql.includes('UPDATE stock_balances')) {
        const row=balances.find(x=>x.id===values?.[2]); if(row) row.quantity=Number(values?.[0]);
      }
    }),
    beginTransaction: vi.fn(async()=>undefined),
    commitTransaction: vi.fn(async()=>undefined),
    rollbackTransaction: vi.fn(async()=>undefined),
  };
  return {db,calls,balances,queryCalls};
}
const base = {
  id:'inv1',invoiceNumber:'F-0001',customerId:'c1',sellerUserId:'u1',locationId:'loc-depot-main',
  lines:[{productId:'p1',quantity:3}],collectedMinor:500,paymentMethod:'cash' as const,
};

describe('SalesRepository',()=>{
  it('creates invoice, snapshots lines, collects partial payment and deducts stock atomically',async()=>{
    const {db,calls,balances,queryCalls}=fakeDb([2,5]);
    const repo=new SalesRepository(db,()=> '2026-11-20T12:00:00.000Z',()=> 'generated-id');
    const result=await repo.create(base);
    expect(result).toMatchObject({subtotalMinor:1050,discountMinor:0,totalMinor:1050,collectedMinor:500,dueMinor:550,lineCount:1});
    expect(balances.map(x=>x.quantity)).toEqual([0,4]);
    const stockQuery=queryCalls.find(x=>x.sql.includes('FROM stock_balances'));
    expect(stockQuery?.values).toEqual([200,'p1',null,'loc-depot-main']);
    expect(calls.some(x=>x.sql.includes('INSERT INTO invoices'))).toBe(true);
    expect(calls.some(x=>x.sql.includes('INSERT INTO invoice_lines'))).toBe(true);
    expect(calls.filter(x=>x.sql.includes('INSERT INTO invoice_line_batch_allocations'))).toHaveLength(2);
    const invoiceLine = calls.find(x=>x.sql.includes('INSERT INTO invoice_lines'));
    expect(invoiceLine?.values?.[6]).toBe(167);
    expect(calls.filter(x=>x.sql.includes('INSERT INTO invoice_line_batch_allocations')).map(x=>x.values?.[4])).toEqual([100,300]);
    expect(calls.some(x=>x.sql.includes('INSERT INTO payments'))).toBe(true);
    expect(db.query).toHaveBeenCalledWith(expect.stringContaining("pb.expiry_date>=date('now','localtime')"),expect.any(Array));
    expect(db.commitTransaction).toHaveBeenCalledOnce();
    expect(db.rollbackTransaction).not.toHaveBeenCalled();
  });

  it('records a vehicle sale and collected cash in one transaction',async()=>{
    const {db,calls}=fakeDb([10]);
    const result=await new SalesRepository(db,()=> '2026-11-20T12:00:00.000Z',()=> 'generated-id')
      .createWithVehicleCashSession({...base,vehicleId:'vehicle-1',collectedMinor:500});
    expect(result.dueMinor).toBe(550);
    expect(calls.some(call=>call.sql.includes('INSERT INTO cash_sessions'))).toBe(true);
    expect(calls.some(call=>call.sql.includes('UPDATE vehicle_day_sessions SET expected_cash_minor=expected_cash_minor+?')&&call.values?.[0]===500)).toBe(true);
    expect(db.query).toHaveBeenCalledWith(expect.stringContaining('FROM vehicle_day_sessions'),['vehicle-1','u1','2026-11-20']);
    expect(db.query).toHaveBeenCalledWith(expect.stringContaining("date(opened_at,'localtime')=?"),['u1','vehicle-1','2026-11-20']);
    expect(db.beginTransaction).toHaveBeenCalledOnce();
    expect(db.commitTransaction).toHaveBeenCalledOnce();
    expect(db.rollbackTransaction).not.toHaveBeenCalled();
  });

  it('refuses vehicle sales after the daily vehicle session has been closed',async()=>{
    const {db,calls}=fakeDb([10],false,0,0,false,false,false);
    await expect(new SalesRepository(db,()=> '2026-11-20T12:00:00.000Z',()=> 'generated-id')
      .createWithVehicleCashSession({...base,vehicleId:'vehicle-1',collectedMinor:500}))
      .rejects.toThrow('خاصك تفتح جلسة السيارة');
    expect(calls.some(call=>call.sql.includes('INSERT INTO invoices'))).toBe(false);
    expect(db.rollbackTransaction).toHaveBeenCalledOnce();
    expect(db.commitTransaction).not.toHaveBeenCalled();
  });

  it('updates the existing open vehicle cash session instead of creating another',async()=>{
    const {db,calls}=fakeDb([10],false,0,0,false,true);
    await new SalesRepository(db).createWithVehicleCashSession({...base,vehicleId:'vehicle-1',collectedMinor:500});
    expect(calls.some(call=>call.sql.includes('UPDATE cash_sessions')&&call.values?.[0]===500)).toBe(true);
    expect(calls.some(call=>call.sql.includes('INSERT INTO cash_sessions'))).toBe(false);
    expect(db.commitTransaction).toHaveBeenCalledOnce();
  });

  it('rolls back invoice and stock if vehicle cash tracking fails',async()=>{
    const {db}=fakeDb([10],false,0,0,true);
    await expect(new SalesRepository(db).createWithVehicleCashSession({...base,vehicleId:'vehicle-1',collectedMinor:500}))
      .rejects.toThrow('cash session insert failed');
    expect(db.rollbackTransaction).toHaveBeenCalledOnce();
    expect(db.commitTransaction).not.toHaveBeenCalled();
  });

  it('rejects sale when the selected location has only expired batches',async()=>{
    const {db,queryCalls}=fakeDb([10],false,0,0,false,false,true,true);
    await expect(new SalesRepository(db).create(base)).rejects.toThrow('المخزون غير كافٍ');
    const stockQuery=queryCalls.find(call=>call.sql.includes('FROM stock_balances'));
    expect(stockQuery?.sql).toContain("pb.expiry_date>=date('now','localtime')");
    expect(db.rollbackTransaction).toHaveBeenCalledOnce();
    expect(db.commitTransaction).not.toHaveBeenCalled();
  });

  it('rejects insufficient stock and rolls back the whole sale',async()=>{
    const {db}=fakeDb([2]);
    await expect(new SalesRepository(db).create({...base,lines:[{productId:'p1',quantity:3}]})).rejects.toThrow('المخزون غير كافٍ');
    expect(db.rollbackTransaction).toHaveBeenCalledOnce();
    expect(db.commitTransaction).not.toHaveBeenCalled();
  });

  it('rejects a discount greater than subtotal before opening a transaction',async()=>{
    const {db}=fakeDb();
    await expect(new SalesRepository(db).create({...base,discountMinor:1051})).rejects.toThrow('التخفيض');
    expect(db.beginTransaction).not.toHaveBeenCalled();
  });

  it('rejects collection above invoice total',async()=>{
    const {db}=fakeDb();
    await expect(new SalesRepository(db).create({...base,collectedMinor:351*3})).rejects.toThrow('المبلغ المؤدى');
    expect(db.beginTransaction).not.toHaveBeenCalled();
  });

  it('rolls back invoice and stock work if a movement cannot be recorded',async()=>{
    const {db}=fakeDb([10],true);
    await expect(new SalesRepository(db).create(base)).rejects.toThrow('movement insert failed');
    expect(db.rollbackTransaction).toHaveBeenCalledOnce();
    expect(db.commitTransaction).not.toHaveBeenCalled();
  });

  it('can participate in a caller-owned transaction without committing or rolling it back',async()=>{
    const {db}=fakeDb([10]);
    const repo=new SalesRepository(db);
    await repo.create(base,'external');
    expect(db.beginTransaction).not.toHaveBeenCalled();
    expect(db.commitTransaction).not.toHaveBeenCalled();
    expect(db.rollbackTransaction).not.toHaveBeenCalled();
  });

  it('does not roll back a caller-owned transaction when sale work fails',async()=>{
    const {db}=fakeDb([2]);
    await expect(new SalesRepository(db).create({...base,lines:[{productId:'p1',quantity:3}]},'external')).rejects.toThrow('المخزون غير كافٍ');
    expect(db.beginTransaction).not.toHaveBeenCalled();
    expect(db.rollbackTransaction).not.toHaveBeenCalled();
  });

  it('rejects empty and non-positive invoice lines',async()=>{
    const {db}=fakeDb();
    await expect(new SalesRepository(db).create({...base,lines:[]})).rejects.toThrow('منتج واحد');
    await expect(new SalesRepository(db).create({...base,lines:[{productId:'p1',quantity:0}]})).rejects.toThrow('الكمية');
  });
});
