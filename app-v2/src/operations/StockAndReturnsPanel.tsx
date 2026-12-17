import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { openAppDatabase, type SqliteExecutor } from '../data/sqlite-database';
import { StockCountRepository } from '../data/stock-counts';
import { ReturnsRepository, type ReturnCondition } from '../data/returns';
import { StockRepository } from '../data/stock';
import { StockLocationRepository, type StockLocationKind } from '../data/stock-locations';

type CountRow={product_id:string;product_name:string;variant_id:string|null;variant_name:string|null;batch_id:string|null;batch_code:string|null;expected:number;counted:string};
type InvoiceOption={id:string;invoice_number:string;customer_name:string;created_at:string};
type InvoiceLine={id:string;product_id:string;product_name:string;variant_id:string|null;quantity:number;unit_price_minor:number;remaining:number};
type LocationOption={id:string;label:string;location_type:'depot'|'vehicle';vehicle_id:string|null};
type ReturnBatchOption={batchId:string|null;label:string;quantity:number};
type TransferBalance={balance_id:string;product_id:string;product_name:string;variant_id:string|null;variant_name:string|null;batch_id:string|null;batch_code:string|null;location_id:string;location_label:string;quantity:number};
const owner='local-owner',depot='loc-depot-main';
const uid=()=>crypto.randomUUID();

export function StockAndReturnsPanel({onStockChanged,refreshKey}:{onStockChanged?:()=>void;refreshKey?:number}){
 const [db,setDb]=useState<SqliteExecutor|null>(null);
 const [counts,setCounts]=useState<CountRow[]>([]);
 const [invoices,setInvoices]=useState<InvoiceOption[]>([]);
 const [invoiceId,setInvoiceId]=useState('');
 const [invoiceLines,setInvoiceLines]=useState<InvoiceLine[]>([]);
 const [returnQty,setReturnQty]=useState<Record<string,string>>({});
 const [returnCondition,setReturnCondition]=useState<Record<string,ReturnCondition>>({});
 const [returnBatch,setReturnBatch]=useState<Record<string,string>>({});
 const [returnBatchOptions,setReturnBatchOptions]=useState<Record<string,ReturnBatchOption[]>>({});
 const [countNote,setCountNote]=useState('');
 const [returnReason,setReturnReason]=useState('');
 const [locations,setLocations]=useState<LocationOption[]>([]);
 const [refundLocationId,setRefundLocationId]=useState('loc-depot-main');
 const [transferBalances,setTransferBalances]=useState<TransferBalance[]>([]);
 const [transferBalanceId,setTransferBalanceId]=useState('');
 const [transferDestination,setTransferDestination]=useState('');
 const [transferQuantity,setTransferQuantity]=useState('');
 const [newLocationLabel,setNewLocationLabel]=useState('');
 const [newLocationKind,setNewLocationKind]=useState<StockLocationKind>('depot');
 const [newVehicleCode,setNewVehicleCode]=useState('');
 const [newVehicleType,setNewVehicleType]=useState<'van_sales'|'delivery'>('van_sales');
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState('');
 const [error,setError]=useState('');
 const selectedInvoice=useMemo(()=>invoices.find(x=>x.id===invoiceId),[invoices,invoiceId]);

 async function loadCounts(connection:SqliteExecutor){
  const result=await connection.query(`SELECT p.id AS product_id,p.name AS product_name,
    b.variant_id,v.variant_name,b.batch_id,pb.batch_code,COALESCE(b.quantity,0) AS expected
    FROM products p
    LEFT JOIN stock_balances b ON b.product_id=p.id AND b.location_id=?
    LEFT JOIN product_variants v ON v.id=b.variant_id
    LEFT JOIN product_batches pb ON pb.id=b.batch_id
    WHERE p.is_active=1
    ORDER BY p.name,pb.expiry_date,pb.batch_code`,[depot]);
  const rows=(result.values??[]) as unknown as Array<Omit<CountRow,'counted'>>;
  setCounts(rows.map(r=>({...r,counted:''})));
 }
 async function loadTransferOptions(connection:SqliteExecutor){
  const [loc,bal]=await Promise.all([
   connection.query("SELECT sl.id,sl.label,sl.location_type,sl.vehicle_id FROM stock_locations sl LEFT JOIN vehicles v ON v.id=sl.vehicle_id WHERE sl.is_active=1 AND (sl.location_type='depot' OR sl.id=(SELECT sl2.id FROM stock_locations sl2 JOIN vehicles v2 ON v2.id=sl2.vehicle_id WHERE sl2.location_type='vehicle' AND sl2.is_active=1 AND v2.is_active=1 AND v2.vehicle_type='van_sales' AND (v2.assigned_user_id IS NULL OR v2.assigned_user_id=?) ORDER BY CASE WHEN v2.assigned_user_id=? THEN 0 ELSE 1 END,v2.created_at LIMIT 1)) ORDER BY sl.location_type,sl.label",[owner,owner]),
   connection.query(`SELECT sb.id AS balance_id,sb.product_id,p.name AS product_name,sb.variant_id,v.variant_name,
    sb.batch_id,pb.batch_code,sb.location_id,sl.label AS location_label,sb.quantity
    FROM stock_balances sb JOIN products p ON p.id=sb.product_id
    JOIN stock_locations sl ON sl.id=sb.location_id
    LEFT JOIN product_variants v ON v.id=sb.variant_id LEFT JOIN product_batches pb ON pb.id=sb.batch_id
    WHERE sb.quantity>0 AND p.is_active=1 AND sl.is_active=1 AND (sl.location_type='depot' OR sl.id=(SELECT sl2.id FROM stock_locations sl2 JOIN vehicles v2 ON v2.id=sl2.vehicle_id WHERE sl2.location_type='vehicle' AND sl2.is_active=1 AND v2.is_active=1 AND v2.vehicle_type='van_sales' AND (v2.assigned_user_id IS NULL OR v2.assigned_user_id=?) ORDER BY CASE WHEN v2.assigned_user_id=? THEN 0 ELSE 1 END,v2.created_at LIMIT 1)) ORDER BY p.name,sl.label,pb.expiry_date`,[owner,owner])
  ]);
  const nextLocations=(loc.values??[]) as unknown as LocationOption[];setLocations(nextLocations);setRefundLocationId(current=>nextLocations.some(x=>x.id===current)?current:(nextLocations.find(x=>x.location_type==='depot')?.id??nextLocations[0]?.id??''));
  setTransferBalances((bal.values??[]) as unknown as TransferBalance[]);
 }
 async function loadInvoices(connection:SqliteExecutor){
  const result=await connection.query(`SELECT i.id,i.invoice_number,c.name AS customer_name,i.created_at
    FROM invoices i JOIN customers c ON c.id=i.customer_id
    WHERE i.confirmed_at IS NOT NULL AND i.status IN ('confirmed','partially_returned')
    ORDER BY i.created_at DESC`);
  setInvoices((result.values??[]) as unknown as InvoiceOption[]);
 }
 useEffect(()=>{let live=true;openAppDatabase().then(async connection=>{if(!live)return;setDb(connection);await Promise.all([loadCounts(connection),loadInvoices(connection),loadTransferOptions(connection)]);})
  .catch(e=>{if(live)setError(e instanceof Error?e.message:'تعذر تحميل بيانات الجرد والمرتجعات.');});
  return()=>{live=false;};},[refreshKey]);
 useEffect(()=>{if(!db||!invoiceId){setInvoiceLines([]);return;}let live=true;
  Promise.all([
   db.query(`SELECT il.id,il.product_id,il.product_name_snapshot AS product_name,il.variant_id,il.quantity,il.unit_price_minor,
    il.quantity-COALESCE((SELECT SUM(rl.quantity) FROM product_return_lines rl JOIN product_returns r ON r.id=rl.return_id
      WHERE rl.invoice_line_id=il.id AND r.status='completed'),0) AS remaining
    FROM invoice_lines il WHERE il.invoice_id=? ORDER BY il.rowid`,[invoiceId]),
   db.query(`SELECT a.invoice_line_id,a.batch_id,pb.batch_code,SUM(a.quantity) AS quantity
    FROM invoice_line_batch_allocations a LEFT JOIN product_batches pb ON pb.id=a.batch_id
    WHERE a.invoice_line_id IN (SELECT id FROM invoice_lines WHERE invoice_id=?)
    GROUP BY a.invoice_line_id,a.batch_id,pb.batch_code ORDER BY pb.expiry_date,pb.batch_code`,[invoiceId])
  ]).then(([linesResult,batchesResult])=>{
   if(!live)return;
   setInvoiceLines((linesResult.values??[]) as unknown as InvoiceLine[]);
   const grouped:Record<string,ReturnBatchOption[]>={};
   for(const row of (batchesResult.values??[]) as unknown as Array<{invoice_line_id:string;batch_id:string|null;batch_code:string|null;quantity:number}>){
    (grouped[row.invoice_line_id]??=[]).push({batchId:row.batch_id,label:row.batch_code?('دفعة '+row.batch_code):'مخزون بدون رقم دفعة',quantity:Number(row.quantity)});
   }
   setReturnBatchOptions(grouped);
  }).catch(e=>{if(live)setError(e instanceof Error?e.message:'تعذر تحميل تفاصيل الفاتورة والدفعات الأصلية.');});
  return()=>{live=false;};
 },[db,invoiceId]);

 async function submitLocation(event:FormEvent<HTMLFormElement>){
  event.preventDefault();if(!db)return;setError('');setMessage('');setBusy(true);
  try{
   const result=await new StockLocationRepository(db).create({id:uid(),label:newLocationLabel,kind:newLocationKind,
    vehicleCode:newLocationKind==='vehicle'?newVehicleCode:undefined,vehicleType:newVehicleType,createdBy:owner});
   await loadTransferOptions(db);setNewLocationLabel('');setNewVehicleCode('');
   setMessage('تزادت الوجهة '+result.label+' بنجاح، وولات متاحة لتحويل المخزون.');
  }catch(e){setError(e instanceof Error?e.message:'تعذر إنشاء موقع المخزون.');}finally{setBusy(false);}
 }
 async function submitTransfer(event:FormEvent<HTMLFormElement>){
  event.preventDefault();if(!db)return;setError('');setMessage('');
  const source=transferBalances.find(x=>x.balance_id===transferBalanceId);
  const quantity=Number(transferQuantity);
  if(!source){setError('اختار رصيداً متوفراً للتحويل.');return;}
  if(!transferDestination||transferDestination===source.location_id){setError('اختار وجهة مختلفة عن موقع المصدر.');return;}
  if(!Number.isFinite(quantity)||quantity<=0||quantity>source.quantity){setError('كمية التحويل خاصها تكون أكبر من صفر وما تفوتش الرصيد المتوفر.');return;}
  setBusy(true);
  try{
   await new StockRepository(db).record({id:uid(),productId:source.product_id,variantId:source.variant_id,batchId:source.batch_id,
    fromLocationId:source.location_id,toLocationId:transferDestination,quantity,movementType:'transfer',performedBy:owner,
    referenceType:'stock_transfer',referenceId:uid(),note:'تحويل مخزون بين المواقع'});
   await Promise.all([loadCounts(db),loadTransferOptions(db)]);
   setTransferQuantity('');setTransferBalanceId('');setTransferDestination('');
   onStockChanged?.();setMessage('تم تحويل '+quantity+' من '+source.product_name+' من '+source.location_label+' بنجاح.');
  }catch(e){setError(e instanceof Error?e.message:'تعذر تحويل المخزون.');}finally{setBusy(false);}
 }
 async function submitCount(event:FormEvent<HTMLFormElement>){
  event.preventDefault();if(!db)return;setError('');setMessage('');
  const lines=counts.filter(x=>x.counted.trim()!=='');
  if(!lines.length){setError('دخل الكمية الفعلية لمنتج واحد على الأقل.');return;}
  if(lines.some(x=>!Number.isFinite(Number(x.counted))||Number(x.counted)<0)){setError('تأكد أن كميات الجرد أرقام صحيحة أو صفر.');return;}
  setBusy(true);
  try{
   const result=await new StockCountRepository(db).complete({id:uid(),countNumber:'JRD-'+Date.now(),locationId:depot,countedBy:owner,note:countNote,
    lines:lines.map(x=>({id:uid(),productId:x.product_id,variantId:x.variant_id,batchId:x.batch_id,countedQuantity:Number(x.counted)}))});
   await loadCounts(db);onStockChanged?.();setCountNote('');setMessage('تسجل الجرد '+result.countNumber+'؛ تمت تسوية '+result.changedLineCount+' سطر.');
  }catch(e){setError(e instanceof Error?e.message:'تعذر إتمام الجرد.');}finally{setBusy(false);}
 }
 async function submitReturn(event:FormEvent<HTMLFormElement>){
  event.preventDefault();if(!db||!selectedInvoice)return;setError('');setMessage('');
  const lines=invoiceLines.filter(x=>Number(returnQty[x.id]||0)>0);
  if(!lines.length){setError('حدد كمية مرتجعة واحدة على الأقل.');return;}
  if(lines.some(x=>returnBatch[x.id]===undefined)){setError('اختار الدفعة الأصلية لكل منتج مرتجع.');return;}
  if(lines.some(x=>Number(returnQty[x.id])>x.remaining)){setError('كمية المرتجع أكبر من الكمية المتبقية في الفاتورة.');return;}
  if(!returnReason.trim()){setError('كتب سبب الإرجاع.');return;}
  const refundLocation=locations.find(location=>location.id===refundLocationId);
  if(!refundLocation){setError('اختار مصدر رد المبلغ.');return;}
  if(refundLocation.location_type==='vehicle'&&!refundLocation.vehicle_id){setError('السيارة المختارة ما مربوطةش بسيارة نشيطة.');return;}
  setBusy(true);
  try{
   const result=await new ReturnsRepository(db).complete({id:uid(),returnNumber:'RET-'+Date.now(),invoiceId,processedBy:owner,
    destinationLocationId:depot,reason:returnReason,refundMethod:'cash',
    refundVehicleId:refundLocation.location_type==='vehicle'?refundLocation.vehicle_id:null,
    lines:lines.map(x=>({id:uid(),invoiceLineId:x.id,quantity:Number(returnQty[x.id]),condition:returnCondition[x.id]??'sellable',
     batchId:returnBatch[x.id]==='__none__'?null:returnBatch[x.id]}))});
   await loadCounts(db);await loadInvoices(db);onStockChanged?.();setInvoiceId('');setReturnQty({});setReturnCondition({});setReturnBatch({});setReturnBatchOptions({});setReturnReason('');
   setMessage('تسجل المرتجع '+result.returnNumber+' بقيمة '+(result.returnedValueMinor/100).toFixed(2)+' DH. المبلغ المسترجع نقداً: '+(result.refundMinor/100).toFixed(2)+' DH.');
  }catch(e){setError(e instanceof Error?e.message:'تعذر تسجيل المرتجع.');}finally{setBusy(false);}
 }
 return <section data-section="inventory" className="panel operations-panel">
  <div className="panel-heading"><div><h3>الجرد والمرتجعات</h3><p>تسوية المخزون وإرجاع السلع من فواتير البيع</p></div><span className="step-mark">12</span></div>
  {error&&<p className="hint" role="alert">{error}</p>}{message&&<p className="hint" role="status">{message}</p>}
  <div hidden>
  <div className="section-divider"></div>
  <h4>إضافة مستودع أو سيارة توزيع</h4>
  <p className="hint">زيد وجهة جديدة باش تقدر تحول ليها السلع. إنشاء السيارة والموقع ديال مخزونها كيتسجل بجوج داخل معاملة واحدة.</p>
  <form onSubmit={submitLocation}>
   <div className="two-cols"><label>نوع الموقع<select value={newLocationKind} onChange={e=>setNewLocationKind(e.target.value as StockLocationKind)}><option value="depot">مستودع / فرع</option><option value="vehicle">سيارة توزيع</option></select></label>
   <label>اسم الموقع<input required value={newLocationLabel} onChange={e=>setNewLocationLabel(e.target.value)} placeholder="مثلاً: مستودع الفرع 2"/></label></div>
   {newLocationKind==='vehicle'&&<div className="two-cols"><label>رمز السيارة<input required value={newVehicleCode} onChange={e=>setNewVehicleCode(e.target.value)} placeholder="VAN-01"/></label>
    <label>نوع السيارة<select value={newVehicleType} onChange={e=>setNewVehicleType(e.target.value as 'van_sales'|'delivery')}><option value="van_sales">سيارتي للبيع المباشر</option></select></label></div>}
   <button className="primary-button" disabled={busy||!newLocationLabel.trim()||(newLocationKind==='vehicle'&&!newVehicleCode.trim())}>{busy?'كيتم إنشاء الموقع...':'إضافة الموقع'}</button>
  </form>
  </div>
  <div className="section-divider"></div>
  <h4>تحويل المخزون بين المواقع</h4>
  <p className="hint">اختار دفعة ورصيد المصدر والوجهة. التحويل كيتسجل كحركة واحدة داخل معاملة، وكيحافظ على رقم الدفعة والصلاحية.</p>
  <form onSubmit={submitTransfer}>
   <label>المنتج والدفعة وموقع المصدر<select required value={transferBalanceId} onChange={e=>{setTransferBalanceId(e.target.value);setTransferQuantity('');}}><option value="">اختار الرصيد المتوفر</option>
    {transferBalances.map(x => <option key={x.balance_id} value={x.balance_id}>{[x.product_name,x.variant_name,x.batch_code ? 'دفعة '+x.batch_code : null,x.location_label,'متوفر '+x.quantity].filter(Boolean).join(' · ')}</option>)}
   </select></label>
   <div className="two-cols"><label>الوجهة<select required value={transferDestination} onChange={e=>setTransferDestination(e.target.value)}><option value="">اختار الوجهة</option>{locations.filter(x=>x.id!==transferBalances.find(b=>b.balance_id===transferBalanceId)?.location_id).map(x=><option key={x.id} value={x.id}>{x.label}</option>)}</select></label>
   <label>الكمية<input type="number" min="0.001" step="0.001" max={transferBalances.find(x=>x.balance_id===transferBalanceId)?.quantity??undefined} value={transferQuantity} onChange={e=>setTransferQuantity(e.target.value)} placeholder="0"/></label></div>
   <button className="primary-button" disabled={busy||!transferBalanceId||!transferDestination||!transferQuantity}>{busy?'كيتم تحويل المخزون...':'تأكيد تحويل المخزون'}</button>
  </form>
  <div className="section-divider"></div>
  <h4>جرد المستودع الرئيسي</h4>
  <p className="hint">دخل الكمية اللي لقيتي فعلياً. خانات فارغة ما كتدخلش فعملية الجرد؛ كل سطر مؤكد كيتسجل مع الرصيد والفرق وحركة التسوية.</p>
  <form onSubmit={submitCount}>
   {counts.length===0?<p className="hint">ما كايناش منتجات نشيطة للجرد.</p>:<div className="movement-list">
    {counts.map((x,i)=><div className="movement-row" key={x.product_id+'|'+(x.variant_id??'')+'|'+(x.batch_id??'')+'|'+i}>
     <div><strong>{x.product_name}</strong><span>النظام: {x.expected}{x.batch_code?' · دفعة '+x.batch_code:''}{x.variant_name?' · '+x.variant_name:''}</span></div>
     <label className="count-input-label">الفعلي<input aria-label={'الكمية الفعلية '+x.product_name} type="number" min="0" step="0.001" value={x.counted} onChange={e=>setCounts(current=>current.map((row,index)=>index===i?{...row,counted:e.target.value}:row))} placeholder="—"/></label>
    </div>)}
   </div>}
   <label>ملاحظة الجرد<input value={countNote} onChange={e=>setCountNote(e.target.value)} placeholder="اختياري"/></label>
   <button className="primary-button" disabled={busy||counts.every(x=>!x.counted.trim())}>{busy?'كيتم تسجيل الجرد...':'تأكيد الجرد وتسوية المخزون'}</button>
  </form>
  <div className="section-divider"></div>
  <h4>تسجيل مرتجع زبون</h4>
  <p className="hint">المرتجع خاصو يكون من فاتورة مؤكدة. الكمية اللي سبق ترجعَت ما يمكنش ترجع مرة ثانية. السلع القابلة للبيع فقط كترجع للمخزون.</p>
  <form onSubmit={submitReturn}>
   <label>الفاتورة<select required value={invoiceId} onChange={e=>{setInvoiceId(e.target.value);setReturnQty({});setReturnCondition({});setReturnBatch({});setReturnBatchOptions({});}}><option value="">اختار فاتورة</option>
    {invoices.map(x=><option key={x.id} value={x.id}>{x.invoice_number} · {x.customer_name} · {new Date(x.created_at).toLocaleDateString('ar-MA')}</option>)}
   </select></label>
   {selectedInvoice&&invoiceLines.map(line=><div className="purchase-line" key={line.id}>
    <strong>{line.product_name}</strong><span className="hint">المتبقي للإرجاع: {line.remaining} · ثمن الوحدة: {(line.unit_price_minor/100).toFixed(2)} DH</span>
    <div className="two-cols"><label>الكمية<input type="number" min="0" max={line.remaining} step="0.001" value={returnQty[line.id]??''} onChange={e=>setReturnQty(current=>({...current,[line.id]:e.target.value}))} placeholder="0"/></label>
    <label>الدفعة الأصلية<select required value={returnBatch[line.id]??''} onChange={e=>setReturnBatch(current=>({...current,[line.id]:e.target.value}))}><option value="">اختار الدفعة</option>{(returnBatchOptions[line.id]??[]).map((b,i)=><option key={b.batchId??'none-'+i} value={b.batchId??'__none__'}>{b.label} · المباع {b.quantity}</option>)}</select></label>
    <label>حالة السلعة<select value={returnCondition[line.id]??'sellable'} onChange={e=>setReturnCondition(current=>({...current,[line.id]:e.target.value as ReturnCondition}))}><option value="sellable">صالحة للبيع</option><option value="damaged">تالفة</option><option value="expired">منتهية الصلاحية</option><option value="shortage">ناقصة / غير مسترجعة للمخزون</option></select></label></div>
   </div>)}
   <label>سبب الإرجاع<input required value={returnReason} onChange={e=>setReturnReason(e.target.value)} placeholder="مثلاً: منتج معيب أو خطأ في الطلب"/></label>
   <label>مصدر رد المبلغ نقداً<select required value={refundLocationId} onChange={e=>setRefundLocationId(e.target.value)}><option value="">اختار المستودع أو السيارة</option>{locations.map(location=><option key={location.id} value={location.id}>{location.location_type==='depot'?'المستودع · ':'السيارة · '}{location.label}</option>)}</select></label>
   <button className="primary-button" disabled={busy||!invoiceId||invoiceLines.length===0||!invoiceLines.some(x=>Number(returnQty[x.id]||0)>0)}>{busy?'كيتسجل المرتجع...':'تأكيد المرتجع وتحديث الفاتورة'}</button>
  </form>
 </section>;
}
