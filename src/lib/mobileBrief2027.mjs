import {dateOnly,panamaDay} from './dailyClose2027.mjs'
const validCents=n=>Number.isSafeInteger(n)&&n>=0
export function invoiceBrief(snapshot,today=panamaDay()){
 const unavailable={status:'SIN VERIFICAR',count:null,total:null,items:[],observedAt:null}
 if(!snapshot||snapshot.branch!=='Santiago'||snapshot.complete!==true||!Array.isArray(snapshot.invoices)||!snapshot.observed_at||!Number.isFinite(Date.parse(snapshot.observed_at)))return unavailable
 const day=panamaDay(new Date(snapshot.observed_at))
 if(day>today)return unavailable
 const ids=new Set();let total=0
 for(const i of snapshot.invoices){
  if(!i||typeof i.invoice_number!=='string'||!i.invoice_number.trim()||ids.has(i.invoice_number)||!dateOnly(i.invoice_date)||!validCents(i.original_cents)||!validCents(i.applied_cents)||!validCents(i.balance_cents)||i.balance_cents<=0||i.original_cents-i.applied_cents!==i.balance_cents||!Number.isSafeInteger(total+i.balance_cents))return unavailable
  ids.add(i.invoice_number);total+=i.balance_cents
 }
 return {status:day===today?'CONSULTADO HOY':'DESACTUALIZADO',count:snapshot.invoices.length,total,items:[...snapshot.invoices].sort((a,b)=>a.invoice_date.localeCompare(b.invoice_date)),observedAt:snapshot.observed_at}
}
export function whatsappForDavid(phone,message){
 if(typeof phone!=='string'||typeof message!=='string'||!message.trim())return null
 let digits=phone.replace(/[ +()-]/g,'')
 if(/^\d{8}$/.test(digits))digits='507'+digits
 return /^507\d{8}$/.test(digits)?'https://wa.me/'+digits+'?text='+encodeURIComponent(message):null
}
