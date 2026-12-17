import {describe,expect,it,vi} from 'vitest';
import type {SqliteExecutor} from './sqlite-database';
import {ExpenseRepository} from './expenses';
function dbMock(openDayCash?:number|null,failInsert=false):SqliteExecutor {
 return {execute:vi.fn(async()=>undefined),query:vi.fn(async(sql:string)=>sql.includes('FROM vehicle_day_sessions')?{values:openDayCash==null?[]:[{id:'day1',expected_cash_minor:openDayCash}]}:{values:[]}),run:vi.fn(async(sql:string)=>{if(failInsert&&sql.includes('INSERT INTO expenses'))throw new Error('expense insert failed');}),
 beginTransaction:vi.fn(async()=>undefined),commitTransaction:vi.fn(async()=>undefined),rollbackTransaction:vi.fn(async()=>undefined)};
}
describe('ExpenseRepository',()=>{
 it('records a positive operating expense in integer centimes',async()=>{
  const db=dbMock(),repo=new ExpenseRepository(db,()=> '2026-11-20T12:00:00Z');
  await repo.create({id:'e1',expenseNumber:'EXP-1',category:'نقل',amountMinor:2500,paymentMethod:'cash',paidBy:'local-owner',note:'وقود'});
  expect(db.run).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO expenses'),['e1','EXP-1','نقل',2500,'cash','local-owner','2026-11-20T12:00:00Z','وقود','2026-11-20T12:00:00Z',null]);
  expect(db.commitTransaction).toHaveBeenCalledOnce();
 });
 it('deducts a cash expense from the open personal vehicle day',async()=>{
  const db=dbMock(5000),repo=new ExpenseRepository(db,()=> '2026-11-20T12:00:00Z');
  await repo.create({id:'e2',expenseNumber:'EXP-2',category:'وقود',amountMinor:2500,paymentMethod:'cash',paidBy:'local-owner',vehicleId:'vehicle-1'});
  expect(db.run).toHaveBeenCalledWith(expect.stringContaining('expected_cash_minor=expected_cash_minor-?'),[2500,'day1']);
  expect(db.commitTransaction).toHaveBeenCalledOnce();
 });

 it('rejects a vehicle cash expense without an open day or enough cash',async()=>{
  const noDay=dbMock(null),insufficient=dbMock(1000);
  const input={id:'e3',expenseNumber:'EXP-3',category:'وقود',amountMinor:2500,paymentMethod:'cash' as const,paidBy:'local-owner',vehicleId:'vehicle-1'};
  await expect(new ExpenseRepository(noDay).create(input)).rejects.toThrow('خاصك تفتح جلسة السيارة');
  await expect(new ExpenseRepository(insufficient).create(input)).rejects.toThrow('ما كافيش');
  expect(noDay.rollbackTransaction).toHaveBeenCalledOnce();
  expect(insufficient.rollbackTransaction).toHaveBeenCalledOnce();
 });

 it('rolls back the vehicle cash ledger when expense insertion fails',async()=>{
  const db=dbMock(5000,true);
  await expect(new ExpenseRepository(db).create({id:'e4',expenseNumber:'EXP-4',category:'وقود',amountMinor:2500,paymentMethod:'cash',paidBy:'local-owner',vehicleId:'vehicle-1'})).rejects.toThrow('expense insert failed');
  expect(db.rollbackTransaction).toHaveBeenCalledOnce();
  expect(db.commitTransaction).not.toHaveBeenCalled();
 });

 it('rejects zero and fractional cent amounts',async()=>{
  const db=dbMock(),repo=new ExpenseRepository(db);
  await expect(repo.create({id:'e1',expenseNumber:'EXP-1',category:'نقل',amountMinor:0,paymentMethod:'cash',paidBy:'local-owner'})).rejects.toThrow(RangeError);
  await expect(repo.create({id:'e1',expenseNumber:'EXP-1',category:'نقل',amountMinor:1.5,paymentMethod:'cash',paidBy:'local-owner'})).rejects.toThrow(RangeError);
  expect(db.run).not.toHaveBeenCalled();
 });
 it('requires category and actor',async()=>{
  const repo=new ExpenseRepository(dbMock());
  await expect(repo.create({id:'e1',expenseNumber:'EXP-1',category:' ',amountMinor:100,paymentMethod:'cash',paidBy:'local-owner'})).rejects.toThrow('تصنيف المصروف');
 });
});
