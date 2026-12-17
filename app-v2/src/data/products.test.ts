import { describe, expect, it, vi } from 'vitest';
import type { SqliteExecutor } from './sqlite-database';
import { ProductRepository } from './products';

function fakeDb(failOnBarcode = false, stockQuantity = 0) {
  const db: SqliteExecutor = {
    execute: vi.fn(async () => undefined),
    query: vi.fn(async (sql: string) => sql.includes('FROM product_images') ? ({ values: [] }) : sql.includes('SUM(quantity)') ? ({ values: [{ quantity: stockQuantity }] }) : ({ values: [{ id: 'p1', name: 'ماء', total_stock: 12, barcode: '6110001', image_local_uri: null }] })),
    run: vi.fn(async (sql: string) => { if (failOnBarcode && sql.includes('INSERT INTO barcodes')) throw new Error('barcode exists'); }),
    beginTransaction: vi.fn(async () => undefined),
    commitTransaction: vi.fn(async () => undefined),
    rollbackTransaction: vi.fn(async () => undefined),
  };
  return db;
}

describe('ProductRepository', () => {
  it('creates a piece product and barcode atomically', async () => {
    const db = fakeDb();
    const repo = new ProductRepository(db, () => '2026-11-20T12:00:00.000Z');
    await repo.create({ id: 'p1', name: ' ماء ', purchaseCostMinor: 250, salePriceMinor: 350, barcode: '6110001' });
    expect(db.beginTransaction).toHaveBeenCalledOnce();
    expect(db.run).toHaveBeenCalledTimes(2);
    expect(db.commitTransaction).toHaveBeenCalledOnce();
    expect(db.rollbackTransaction).not.toHaveBeenCalled();
  });
  it('persists a local product photo URI without changing product identity or stock',async()=>{
    const db=fakeDb(),repo=new ProductRepository(db);
    const photo='data:image/jpeg;base64,ZmFrZQ==';
    await repo.create({id:'p-photo',name:'عصير',purchaseCostMinor:100,salePriceMinor:150,imageLocalUri:photo});
    expect(db.run).toHaveBeenCalledWith(expect.stringContaining('image_local_uri'),expect.arrayContaining([photo]));
    expect(db.run).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO product_images'),expect.arrayContaining(['p-photo',photo,0]));
    expect(db.commitTransaction).toHaveBeenCalledOnce();
  });

  it('stores five ordered local photos and mirrors the first photo for compatibility',async()=>{
    const db=fakeDb(),repo=new ProductRepository(db);
    const photos=Array.from({length:5},(_,i)=>'data:image/jpeg;base64,photo'+i);
    await repo.create({id:'p-five',name:'منتج مصور',purchaseCostMinor:100,salePriceMinor:150,imageLocalUris:photos});
    const inserts=vi.mocked(db.run).mock.calls.filter(call=>String(call[0]).includes('INSERT INTO product_images'));
    expect(inserts).toHaveLength(5);
    expect(inserts.map(call=>call[1]?.[3])).toEqual([0,1,2,3,4]);
    expect(db.run).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO products'),expect.arrayContaining([photos[0]]));
    expect(db.commitTransaction).toHaveBeenCalledOnce();
  });
  it('rejects a sixth product photo before opening a transaction',async()=>{
    const db=fakeDb(),repo=new ProductRepository(db);
    const photos=Array.from({length:6},(_,i)=>'data:image/jpeg;base64,photo'+i);
    await expect(repo.create({id:'p-six',name:'منتج',purchaseCostMinor:1,salePriceMinor:2,imageLocalUris:photos})).rejects.toThrow('خمس صور');
    expect(db.beginTransaction).not.toHaveBeenCalled();
  });

  it('rolls back product creation if barcode insertion fails', async () => {
    const db = fakeDb(true);
    const repo = new ProductRepository(db);
    await expect(repo.create({ id: 'p1', name: 'ماء', purchaseCostMinor: 1, salePriceMinor: 2, barcode: '6110001' })).rejects.toThrow('barcode exists');
    expect(db.rollbackTransaction).toHaveBeenCalledOnce();
    expect(db.commitTransaction).not.toHaveBeenCalled();
  });
  it('validates carton conversion and non-negative prices', async () => {
    const repo = new ProductRepository(fakeDb());
    await expect(repo.create({ id: 'p1', name: 'ماء', baseUnit: 'carton', piecesPerCarton: 0, purchaseCostMinor: 1, salePriceMinor: 2 })).rejects.toThrow('عدد القطع');
    await expect(repo.create({ id: 'p2', name: 'ماء', purchaseCostMinor: -1, salePriceMinor: 2 })).rejects.toThrow(RangeError);
  });
  it('lists products with stock totals and barcode', async () => {
    const db = fakeDb();
    const rows = await new ProductRepository(db).list();
    expect(rows[0]).toMatchObject({ id: 'p1', total_stock: 12, barcode: '6110001', image_local_uris: [] });
    expect(db.query).toHaveBeenCalledTimes(2);
  });
  it('returns the five-photo gallery in saved order',async()=>{
    const db=fakeDb();
    db.query=vi.fn(async(sql:string)=>sql.includes('FROM product_images')
      ? {values:[
        {product_id:'p1',image_local_uri:'data:image/jpeg;base64,first',sort_order:0},
        {product_id:'p1',image_local_uri:'data:image/jpeg;base64,second',sort_order:1},
      ].sort((left,right)=>left.sort_order-right.sort_order)}
      : {values:[{id:'p1',name:'ماء',total_stock:12,barcode:'6110001',image_local_uri:'data:image/jpeg;base64,legacy'}]});
    const rows=await new ProductRepository(db).list();
    expect(db.query).toHaveBeenCalledWith(expect.stringContaining('ORDER BY product_id,sort_order'));
    expect(rows[0].image_local_uris).toEqual(['data:image/jpeg;base64,first','data:image/jpeg;base64,second']);
  });

  it('keeps the legacy primary image visible when no gallery rows exist',async()=>{
    const db=fakeDb();
    db.query=vi.fn(async(sql:string)=>sql.includes('FROM product_images')
      ? {values:[]}
      : {values:[{id:'p1',name:'ماء',total_stock:12,barcode:null,image_local_uri:'data:image/jpeg;base64,legacy'}]});
    const rows=await new ProductRepository(db).list();
    expect(rows[0].image_local_uris).toEqual(['data:image/jpeg;base64,legacy']);
  });

  it('rejects non-image and oversized photo data before opening a transaction',async()=>{
    const db=fakeDb(),repo=new ProductRepository(db);
    await expect(repo.create({id:'bad-type',name:'منتج',purchaseCostMinor:1,salePriceMinor:2,imageLocalUris:['https://example.com/photo.jpg']})).rejects.toThrow('صيغة صورة');
    await expect(repo.create({id:'large',name:'منتج',purchaseCostMinor:1,salePriceMinor:2,imageLocalUris:['data:image/jpeg;base64,'+'a'.repeat(4_200_001)]})).rejects.toThrow('3 ميغابايت');
    expect(db.beginTransaction).not.toHaveBeenCalled();
  });

  it('updates catalog details and replaces the barcode without touching stock history',async()=>{
    const db=fakeDb(),repo=new ProductRepository(db,()=> '2026-11-21T12:00:00.000Z');
    await repo.update({id:'p1',name:'ماء جديد',purchaseCostMinor:260,salePriceMinor:400,barcode:'6119999'});
    expect(db.run).toHaveBeenCalledWith(expect.stringContaining('UPDATE products'),expect.arrayContaining(['ماء جديد']));
    expect(db.run).toHaveBeenCalledWith(expect.stringContaining('DELETE FROM barcodes WHERE product_id=? AND variant_id IS NULL'),['p1']);
    expect(db.run).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO barcodes'),['p1:barcode','p1','6119999','piece',1]);
    expect(db.commitTransaction).toHaveBeenCalledOnce();
  });

  it('replaces a product gallery atomically and updates the legacy primary image',async()=>{
    const db=fakeDb(),repo=new ProductRepository(db);
    const photos=['data:image/jpeg;base64,first','data:image/png;base64,second'];
    await repo.update({id:'p1',name:'ماء',purchaseCostMinor:100,salePriceMinor:150,imageLocalUris:photos});
    expect(db.run).toHaveBeenCalledWith(expect.stringContaining('DELETE FROM product_images'),['p1']);
    const inserts=vi.mocked(db.run).mock.calls.filter(call=>String(call[0]).includes('INSERT INTO product_images'));
    expect(inserts).toHaveLength(2);
    expect(inserts.map(call=>call[1]?.[3])).toEqual([0,1]);
    expect(db.run).toHaveBeenCalledWith(expect.stringContaining('UPDATE products'),expect.arrayContaining([photos[0]]));
    expect(db.commitTransaction).toHaveBeenCalledOnce();
  });

  it('rolls back product edits when a replacement barcode conflicts',async()=>{
    const db=fakeDb(true),repo=new ProductRepository(db);
    await expect(repo.update({id:'p1',name:'ماء',purchaseCostMinor:1,salePriceMinor:2,barcode:'duplicate'})).rejects.toThrow('barcode exists');
    expect(db.rollbackTransaction).toHaveBeenCalledOnce();
    expect(db.commitTransaction).not.toHaveBeenCalled();
  });
  it('archives rather than deleting a product',async()=>{
    const db=fakeDb(),repo=new ProductRepository(db);
    await repo.archive('p1','owner');
    expect(db.run).toHaveBeenCalledWith(expect.stringContaining('UPDATE products SET is_active=0'),expect.any(Array));
    expect(db.run).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO audit_events'),expect.arrayContaining(['product.archived']));
    expect(db.commitTransaction).toHaveBeenCalledOnce();
  });

  it('refuses to archive a product that still has stock',async()=>{
    const db=fakeDb(false,5),repo=new ProductRepository(db);
    await expect(repo.archive('p1','owner')).rejects.toThrow('ما يمكنش أرشفة');
    expect(db.rollbackTransaction).toHaveBeenCalledOnce();
    expect(db.commitTransaction).not.toHaveBeenCalled();
  });

});
