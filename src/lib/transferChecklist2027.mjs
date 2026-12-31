import {money} from './treasury2027.mjs'
import {dateOnly} from './dailyClose2027.mjs'
export const routeLabels={
 yappy:{from:'Yappy PSC · Banco General',to:'Banesco PSC',action:'Transferir'},
 ach:{from:'ACH PSC · Banco General',to:'Banesco PSC',action:'Transferir'},
 efectivo:{from:'Efectivo de PSC',to:'Banco General → Banesco PSC',action:'Depositar y trasladar'},
 bac:{from:'BAC · David',to:'Banesco PSC',action:'Solicitar traslado'}
}
// No amount is considered pending unless a trusted ingestion source created a task.
export function checklist(rows){
 const result={pending:[],awaitingBank:[],confirmed:[],review:[]}
 const ids=new Set(),keys=new Set()
 for(const row of rows??[]){
   if(!row||!row.id||!row.source_key||!routeLabels[row.route]||!Number.isSafeInteger(row.net_cents)||row.net_cents<=0||row.net_verified!==true||!row.day||dateOnly(row.day)!==row.day||ids.has(row.id)||keys.has(row.source_key)){
     result.review.push(row);continue
   }
   ids.add(row.id);keys.add(row.source_key)
   if(row.superseded_at)continue
   if(row.bank_verified_at)result.confirmed.push(row)
   else if(row.latest_action==='reported_done')result.awaitingBank.push(row)
   else if(row.latest_action===null||row.latest_action===undefined||row.latest_action==='reopened')result.pending.push(row)
   else result.review.push(row)
 }
 // A duplicated row makes reconciliation ambiguous: do not emit actionable totals.
 if(!Number.isSafeInteger(result.pending.reduce((t,r)=>t+r.net_cents,0)))result.review.push({reason:'Importe fuera de rango'})
 if(result.review.length){result.review.push(...result.pending);result.pending=[]}
 for(const list of [result.pending,result.awaitingBank,result.confirmed])list.sort((a,b)=>a.day.localeCompare(b.day)||a.id.localeCompare(b.id))
 result.totalCents=result.pending.reduce((t,r)=>t+r.net_cents,0)
 result.bacCents=result.pending.filter(r=>r.route==='bac').reduce((t,r)=>t+r.net_cents,0)
 result.groups=groupPending(result.pending)
 result.davidMessage=result.bacCents>15000?'Hola David, recuerda transferir '+money(result.bacCents)+' a la cuenta de PSC Santiago en Banesco. Gracias.':null
 return result
}
export function localAction(rows,id,action){
 if(!['reported_done','reopened'].includes(action))throw new Error('Acción inválida')
 return rows.map(row=>row.id===id&&!row.bank_verified_at&&!row.superseded_at?{...row,latest_action:action}:row)
}

export const groupLabels={
 banco_general:'Banco General → Banesco PSC',
 efectivo:'Efectivo → Banco General → Banesco PSC',
 bac:'BAC de David → Banesco PSC'
}
const groupKey=route=>route==='yappy'||route==='ach'?'banco_general':route
// Carry all dates forward. Only verified pending tasks enter these groups.
// Cash remains separate until physically deposited; no combining David's BAC with Stephany.
export function groupPending(rows){
 const groups=new Map()
 for(const r of rows){
  const key=groupKey(r.route)
  if(!groups.has(key))groups.set(key,{key,label:groupLabels[key],totalCents:0,rows:[],dates:[]})
  const g=groups.get(key)
  g.rows.push(r); g.totalCents+=r.net_cents
 }
 return [...groups.values()].map(g=>{
  const byDay=new Map()
  for(const r of g.rows){const day=byDay.get(r.day)||{day:r.day,totalCents:0,items:[]};day.totalCents+=r.net_cents;day.items.push(r);byDay.set(r.day,day)}
  return {...g,dates:[...byDay.values()].sort((a,b)=>a.day.localeCompare(b.day))}
 }).sort((a,b)=>Object.keys(groupLabels).indexOf(a.key)-Object.keys(groupLabels).indexOf(b.key))
}
// Compare a displayed batch against a fresh read. A new task remains pending, a changed
// or already reported task makes the displayed confirmation stale.
export function batchActions(displayed,currentRows){
 if(!Array.isArray(displayed)||!displayed.length)return null
 const pending=checklist(currentRows).pending
 const seen=new Set()
 for(const row of displayed){
  if(seen.has(row.id))return null
  seen.add(row.id)
  const live=pending.find(r=>r.id===row.id)
  if(!live||['source_key','route','day','net_cents','latest_action','latest_action_at'].some(k=>(live[k]??null)!==(row[k]??null)))return null
 }
 return displayed.map(r=>({task_id:r.id,action:'reported_done'}))
}
