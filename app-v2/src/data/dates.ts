/** Formats a business date in the device's local timezone (not UTC). */
export function localBusinessDate(value:Date|string=new Date()):string{
 const date=value instanceof Date?value:new Date(value);
 if(!Number.isFinite(date.getTime()))throw new RangeError('تاريخ العمل غير صالح.');
 const year=date.getFullYear(),month=String(date.getMonth()+1).padStart(2,'0'),day=String(date.getDate()).padStart(2,'0');
 return year+'-'+month+'-'+day;
}
