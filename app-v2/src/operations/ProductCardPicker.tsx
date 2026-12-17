import {useState} from 'react';
type ProductOption={id:string;name:string;sale_price_minor:number;image_local_uri:string|null;image_local_uris?:string[];total_stock:number};
type Props={
 products:ProductOption[];
 value:string;
 onChange:(id:string)=>void;
 quantity?:number;
 onQuantityChange?:(quantity:number)=>void;
 onImagesClick?:(images:string[],name:string)=>void;
 stockByProduct?:Record<string,number>;
};
export function ProductCardPicker({products,value,onChange,quantity=1,onQuantityChange,onImagesClick,stockByProduct}:Props){
 const [columns,setColumns]=useState<1|2|3>(2);
 const changeQuantity=(delta:number,max=Number.POSITIVE_INFINITY)=>{
  if(!onQuantityChange)return;
  const next=Math.min(max,Math.max(0.01,Math.round((quantity+delta)*100)/100));
  onQuantityChange(next);
 };
 return <div className="field-product-picker">
  <div className="field-product-toolbar"><strong>اختيار المنتج</strong><div role="group" aria-label="عدد البطاقات في الصف" className="field-product-columns">
   {([1,2,3] as const).map(count=><button type="button" key={count} className={columns===count?'active':''} aria-pressed={columns===count} onClick={()=>setColumns(count)}>{count}</button>)}
  </div></div>
  <div className="field-product-grid" role="group" aria-label="اختيار المنتج" style={{gridTemplateColumns:`repeat(${columns},minmax(0,1fr))`}}>
   {products.map(product=>{const availableStock=stockByProduct?Number(stockByProduct[product.id]??0):product.total_stock;return <article key={product.id} className={'field-product-card'+(value===product.id?' selected':'')}>
    <button type="button" className="field-product-image-button" aria-label={'عرض صور '+product.name} onClick={()=>onImagesClick?.(product.image_local_uris?.length?product.image_local_uris:(product.image_local_uri?[product.image_local_uri]:[]),product.name)}>
     <span className="field-product-image">{product.image_local_uri?<img src={product.image_local_uri} alt={product.name}/>:<span>📦</span>}{(product.image_local_uris?.length??0)>1&&<small className="field-product-photo-count">{product.image_local_uris!.length} صور</small>}</span>
    </button>
    <button type="button" className="field-product-select" aria-pressed={value===product.id} disabled={stockByProduct!==undefined&&availableStock<=0} onClick={()=>onChange(product.id)}>
     <span className="field-product-details"><strong>{product.name}</strong><small>{(product.sale_price_minor/100).toFixed(2)} DH · {availableStock>0?'متوفر':'غير متوفر'}</small></span>
    </button>
    {value===product.id&&onQuantityChange&&availableStock>0&&<div className="field-product-quantity" aria-label={'كمية '+product.name}>
     <button type="button" aria-label="إنقاص الكمية" disabled={quantity<=0.01} onClick={()=>changeQuantity(-1,stockByProduct===undefined?Number.POSITIVE_INFINITY:availableStock)}>−</button>
     <output aria-live="polite">{quantity}</output>
     <button type="button" aria-label="زيادة الكمية" disabled={stockByProduct!==undefined&&quantity>=availableStock} onClick={()=>changeQuantity(1,stockByProduct===undefined?Number.POSITIVE_INFINITY:availableStock)}>+</button>
    </div>}
   </article>;})}
  </div>
 </div>;
}
