// Centavos enteros; ningún saldo desconocido se convierte en cero.
// No ejecuta pagos, no usa credenciales y no mezcla entidades comerciales.
export const METHODS = ['yappy','ach','efectivo','bac'];
export function cents(value) {
  if (value === '' || value == null) return null;
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  const normalized = String(value).trim();
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null;
  const result = Math.round(Number(normalized) * 100);
  return Number.isSafeInteger(result) && result >= 0 ? result : null;
}
export function netTransfer({gross, fees, tax, transferred}) {
  const fields = [gross, fees, tax, transferred].map(cents);
  if (fields.includes(null)) return {pending:null, difference:null, status:'DATOS PENDIENTES'};
  const [g,f,t,p] = fields;
  if (f+t>g) return {pending:null,difference:null,status:'DEDUCCIONES INCONSISTENTES'};
  const difference = g-f-t-p;
  return {pending:Math.max(0,difference), difference, status:difference<0?'EXCEDENTE POR REVISAR':difference===0?'CUADRADO':'PENDIENTE'};
}
export function creditNote({received, credits}) {
  const [r,c]=[received,credits].map(cents);
  if(r===null||c===null) return {difference:null,status:'DATOS PENDIENTES'};
  return {difference:r-c,status:r===c?'CUADRADO':r<c?'CRÉDITO EXCEDENTE POR REVISAR':'NOTA DE CRÉDITO PENDIENTE'};
}
export function cardReplenishment({purchases, refunds, repayments}) {
  const [p,r,a]=[purchases,refunds,repayments].map(cents);
  if([p,r,a].includes(null)) return {pending:null,status:'DATOS PENDIENTES'};
  if(r>p||a>p-r) return {pending:null,status:'EXCEDENTE POR REVISAR'};
  return {pending:p-r-a,status:p-r-a===0?'REPUESTA':'PENDIENTE'};
}
export function davidAlert(result,verified) {
  return verified===true && result.status==='PENDIENTE' && result.pending>15000;
}
export const money = value => value===null?'Sin verificar':'B/. '+(value/100).toFixed(2);
