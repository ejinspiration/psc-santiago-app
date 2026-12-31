import {dateOnly,panamaDay} from './dailyClose2027.mjs'
const kinds=['operativo','compra_asistida','reposicion_tarjeta','pago_alvin','traslado_interno','comision_bancaria','revisar']
const validCents=n=>Number.isSafeInteger(n)&&n>0
export function expenseBrief(snapshot,today=panamaDay()){
 const unavailable={state:'SIN VERIFICAR',operating:null,paid:null,pending:null,assisted:null,repayments:null,provider:null,transfers:null,review:null,fees:null,items:[],observedAt:null}
 if(!snapshot||snapshot.branch!=='Santiago'||snapshot.complete!==true||!Array.isArray(snapshot.entries)||!dateOnly(snapshot.period_start)||!dateOnly(snapshot.period_end)||snapshot.period_start>snapshot.period_end||snapshot.period_end>today||!snapshot.observed_at||!Number.isFinite(Date.parse(snapshot.observed_at)))return unavailable
 const consulted=panamaDay(new Date(snapshot.observed_at))
 if(consulted>today||consulted<snapshot.period_end)return unavailable
 const totals={operating:0,paid:0,pending:0,assisted:0,repayments:0,provider:0,transfers:0,review:0,fees:0}
 const keys=new Set()
 for(const i of snapshot.entries){
   if(!i||typeof i.source_key!=='string'||!i.source_key.trim()||keys.has(i.source_key)||!dateOnly(i.day)||i.day<snapshot.period_start||i.day>snapshot.period_end||!validCents(i.amount_cents)||!kinds.includes(i.kind)||!['pagado','pendiente','sin_verificar'].includes(i.status)||typeof i.description!=='string'||!i.description.trim())return unavailable
   keys.add(i.source_key)
   const n=i.amount_cents
   if(i.status==='sin_verificar'||i.kind==='revisar'){totals.review+=n;continue}
   if(['operativo','comision_bancaria'].includes(i.kind)){totals.operating+=n;totals[i.status==='pagado'?'paid':'pending']+=n;if(i.kind==='comision_bancaria')totals.fees+=n}
   else if(i.kind==='compra_asistida')totals.assisted+=n
   else if(i.kind==='reposicion_tarjeta')totals.repayments+=n
   else if(i.kind==='pago_alvin')totals.provider+=n
   else if(i.kind==='traslado_interno')totals.transfers+=n
 }
 if(Object.values(totals).some(n=>!Number.isSafeInteger(n)))return unavailable
 return {state:consulted===today&&snapshot.period_end===today?'CONSULTADO HOY':'DESACTUALIZADO',...totals,items:[...snapshot.entries].sort((a,b)=>b.day.localeCompare(a.day)),observedAt:snapshot.observed_at,periodStart:snapshot.period_start,periodEnd:snapshot.period_end}
}
