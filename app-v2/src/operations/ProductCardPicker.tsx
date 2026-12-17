import {useState} from 'react';
type ProductOption={id:string;name:string;sale_price_minor:number;image_local_uri:string|null;total_stock:number};
type Props={products:ProductOption[];value:string;onChange:(id:string)=>void;};
export function ProductCardPicker({products,value,onChange}:Props){
 const [columns,setColumns]=useState<1|2|3>(2);
 return <div className="field-product-picker">
  <div className="field-product-toolbar"><strong>اختيار المنتج</strong><div role="group" aria-label="عدد البطاقات في الصف" className="field-product-columns">
   {([1,2,3] as const).map(count=><button type="button" key={count} className={columns===count?'active':''} aria-pressed={columns===count} onClick={()=>setColumns(count)}>{count}</button>)}
  </div></div>
  <div className="field-product-grid" role="group" aria-label="اختيار المنتج" style={{gridTemplateColumns:`repeat(${columns},minmax(0,1fr))`}}>
   {products.map(product=><button type="button" key={product.id} className={'field-product-card'+(value===product.id?' selected':'')} aria-pressed={value===product.id} onClick={()=>onChange(product.id)}>
    <span className="field-product-image">{product.image_local_uri?<img src={product.image_local_uri} alt={product.name}/>:<span>📦</span>}</span>
    <span className="field-product-details"><strong>{product.name}</strong><small>{(product.sale_price_minor/100).toFixed(2)} DH · {product.total_stock>0?'متوفر':'غير متوفر'}</small></span>
   </button>)}
  </div>
 </div>;
}
