import {useCallback,useEffect,useMemo,useState,type FormEvent} from 'react';
import {openAppDatabase} from '../data/sqlite-database';
import {StockRepository} from '../data/stock';
import {StockLocationRepository} from '../data/stock-locations';

type Location={id:string;label:string;location_type:'depot'|'vehicle';vehicle_id:string|null;vehicle_type:'van_sales'|'delivery'|null;assigned_user_id:string|null};
type Balance={product_id:string;product_name:string;location_id:string;location_label:string;variant_id:string|null;batch_id:string|null;batch_code:string|null;quantity:number};
type Props={ownerId:string;onLocationCreated?:(locationId:string)=>void;onStockChanged?:()=>void};

export function PersonalStockPanel({ownerId,onLocationCreated,onStockChanged}:Props){
 const [locations,setLocations]=useState<Location[]>([]);
 const [balances,setBalances]=useState<Balance[]>([]);
 const [sourceId,setSourceId]=useState('');
 const [targetId,setTargetId]=useState('');
 const [balanceKey,setBalanceKey]=useState('');
 const [quantity,setQuantity]=useState('1');
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [notice,setNotice]=useState('');

 const load=useCallback(async()=>{
  const db=await openAppDatabase();
  const [l,b]=await Promise.all([
   db.query("SELECT sl.id,sl.label,sl.location_type,sl.vehicle_id,v.vehicle_type,v.assigned_user_id FROM stock_locations sl LEFT JOIN vehicles v ON v.id=sl.vehicle_id WHERE sl.is_active=1 AND (sl.location_type='depot' OR sl.id=(SELECT sl2.id FROM stock_locations sl2 JOIN vehicles v2 ON v2.id=sl2.vehicle_id WHERE sl2.location_type='vehicle' AND sl2.is_active=1 AND v2.is_active=1 AND v2.vehicle_type='van_sales' AND (v2.assigned_user_id IS NULL OR v2.assigned_user_id=?) ORDER BY CASE WHEN v2.assigned_user_id=? THEN 0 ELSE 1 END,v2.created_at LIMIT 1)) ORDER BY CASE sl.location_type WHEN 'depot' THEN 0 ELSE 1 END,sl.label",[ownerId,ownerId]),
   db.query(`SELECT sb.product_id,p.name AS product_name,sb.location_id,sl.label AS location_label,sb.variant_id,sb.batch_id,pb.batch_code,sb.quantity
    FROM stock_balances sb JOIN products p ON p.id=sb.product_id JOIN stock_locations sl ON sl.id=sb.location_id
    LEFT JOIN product_batches pb ON pb.id=sb.batch_id
    WHERE sb.quantity>0 AND sl.is_active=1 AND (sl.location_type='depot' OR sl.id=(
      SELECT sl2.id FROM stock_locations sl2 JOIN vehicles v2 ON v2.id=sl2.vehicle_id
      WHERE sl2.location_type='vehicle' AND sl2.is_active=1 AND v2.is_active=1 AND v2.vehicle_type='van_sales'
        AND (v2.assigned_user_id IS NULL OR v2.assigned_user_id=?)
      ORDER BY CASE WHEN v2.assigned_user_id=? THEN 0 ELSE 1 END,v2.created_at LIMIT 1
    )) ORDER BY sl.label,p.name,pb.batch_code`,[ownerId,ownerId])
  ]);
  const nextLocations=(l.values??[]) as unknown as Location[];
  const nextBalances=(b.values??[]) as unknown as Balance[];
  setLocations(nextLocations);setBalances(nextBalances);
  const depot=nextLocations.find(x=>x.location_type==='depot');
  const car=nextLocations.find(x=>x.location_type==='vehicle'&&x.vehicle_type==='van_sales');
  setSourceId(current=>current||depot?.id||'');
  setTargetId(current=>current||car?.id||'');
 },[ownerId]);
 useEffect(()=>{void load().catch(e=>setError(e instanceof Error?e.message:'تعذر تحميل مواقع المخزون.'));},[load]);

 const sourceBalances=useMemo(()=>balances.filter(x=>x.location_id===sourceId),[balances,sourceId]);
 const selected=sourceBalances.find(x=>[x.product_id,x.variant_id??'',x.batch_id??''].join('|')===balanceKey);
 async function createCar(){
  const db=await openAppDatabase();
  const existing=await db.query("SELECT sl.id FROM stock_locations sl JOIN vehicles v ON v.id=sl.vehicle_id WHERE sl.location_type='vehicle' AND sl.is_active=1 AND v.is_active=1 AND v.vehicle_type='van_sales' AND (v.assigned_user_id IS NULL OR v.assigned_user_id=?) ORDER BY CASE WHEN v.assigned_user_id=? THEN 0 ELSE 1 END,v.created_at LIMIT 1",[ownerId,ownerId]);
  if(existing.values?.[0]){setTargetId(String(existing.values[0].id));await load();return;}
  const id='loc-personal-car-'+crypto.randomUUID();
  await new StockLocationRepository(db).create({id,label:'سيارتي',kind:'vehicle',vehicleCode:'CAR-PERSONAL-'+crypto.randomUUID().slice(0,8).toUpperCase(),vehicleType:'van_sales',createdBy:ownerId});
  setTargetId(id);
  await load();
  onLocationCreated?.(id);
  setNotice('تسجلات السيارة ومخزنها بنجاح.');
 }
 async function transfer(e:FormEvent){
  e.preventDefault();setError('');setNotice('');
  setBusy(true);
  try{
   if(!selected)throw new Error('اختار منتجاً متوفراً فالمستودع.');
   const amount=Number(quantity);
   if(!Number.isFinite(amount)||amount<=0||amount>selected.quantity)throw new Error('الكمية خاصها تكون موجبة وما تفوتش المتوفر.');
   if(!sourceId||!targetId||sourceId===targetId)throw new Error('اختار المستودع والسيارة بشكل صحيح.');
   const db=await openAppDatabase();
   await new StockRepository(db).record({id:crypto.randomUUID(),productId:selected.product_id,variantId:selected.variant_id,batchId:selected.batch_id,fromLocationId:sourceId,toLocationId:targetId,quantity:amount,movementType:'load_vehicle',referenceType:'personal_vehicle_load',performedBy:ownerId,responsibleUserId:ownerId,note:'تحميل من المستودع إلى السيارة'});
   setQuantity('1');setBalanceKey('');await load();onStockChanged?.();setNotice('تحولت الكمية للسيارة بلا ما تتسجل كعملية بيع.');
  }catch(e){setError(e instanceof Error?e.message:'تعذر تحميل السيارة.');}
  finally{setBusy(false);}
 }
 return <section data-section="distribution" className="panel personal-stock-panel">
  <div className="panel-heading"><div><h3>مخزون المستودع والسيارة</h3><p>حمّل السلع من المستودع إلى السيارة؛ التحويل داخلي وما كيحسبش بيع.</p></div><span className="step-mark">مخزوني</span></div>
  {error&&<p className="message error" role="alert">{error}</p>}{notice&&<p className="message success" role="status">{notice}</p>}
  <div className="distribution-subpanel"><h4>مواقع التخزين</h4>
   {locations.map(location=><article className="customer-row" key={location.id}><strong>{location.label}</strong><span>{location.location_type==='depot'?'مستودع':'مخزن سيارة'}</span></article>)}
   {!locations.some(x=>x.location_type==='vehicle'&&x.vehicle_type==='van_sales')&&<button type="button" className="secondary-button" disabled={busy} onClick={()=>{setBusy(true);void createCar().catch(e=>setError(e instanceof Error?e.message:'تعذر إنشاء السيارة.')).finally(()=>setBusy(false));}}>إنشاء مخزن سيارتي</button>}
  </div>
  <form className="distribution-subpanel" onSubmit={transfer}>
   <h4>تحميل السيارة من المستودع</h4>
   <label>المستودع<select required value={sourceId} onChange={e=>{setSourceId(e.target.value);setBalanceKey('');}}><option value="">اختار المستودع</option>{locations.filter(x=>x.location_type==='depot').map(x=><option key={x.id} value={x.id}>{x.label}</option>)}</select></label>
   <label>السيارة<select required value={targetId} onChange={e=>setTargetId(e.target.value)}><option value="">اختار السيارة</option>{locations.filter(x=>x.location_type==='vehicle').map(x=><option key={x.id} value={x.id}>{x.label}</option>)}</select></label>
   <label>المنتج والدفعة<select required value={balanceKey} onChange={e=>setBalanceKey(e.target.value)}><option value="">اختار المخزون المتوفر</option>{sourceBalances.map(x=>{const key=[x.product_id,x.variant_id??'',x.batch_id??''].join('|');return <option key={key} value={key}>{x.product_name}{x.batch_code?' · '+x.batch_code:''} · متوفر {x.quantity}</option>;})}</select></label>
   <label>الكمية<input type="number" min="0.01" step="0.01" required max={selected?.quantity??undefined} value={quantity} onChange={e=>setQuantity(e.target.value)}/></label>
   <button className="primary-button" disabled={busy||!selected||!targetId||!sourceId||sourceId===targetId}>{busy?'كيتم التحويل...':'تحميل السيارة'}</button>
  </form>
  <div className="distribution-subpanel"><h4>المخزون حسب الموقع</h4>
   {balances.length===0?<p className="hint">مازال ما كاين حتى مخزون مسجل.</p>:balances.map((x,i)=><article className="customer-row" key={x.product_id+'|'+x.location_id+'|'+x.variant_id+'|'+x.batch_id+'|'+i}><div><strong>{x.product_name}</strong><span>{x.location_label}{x.batch_code?' · '+x.batch_code:''}</span></div><strong>{x.quantity}</strong></article>)}
  </div>
 </section>;
}
