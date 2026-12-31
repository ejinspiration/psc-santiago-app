import {useEffect,useMemo,useRef,useState} from 'react'
import {supabase} from './lib/supabase'
import {checklist,routeLabels,localAction,batchActions} from './lib/transferChecklist2027.mjs'
import {money} from './lib/treasury2027.mjs'
import {whatsappForDavid} from './lib/mobileBrief2027.mjs'

const examples=[
 {id:'demo-1',source_key:'demo-1',route:'yappy',day:'2027-01-04',net_cents:5010,net_verified:true},
 {id:'demo-2',source_key:'demo-2',route:'efectivo',day:'2027-01-04',net_cents:3000,net_verified:true},
 {id:'demo-3',source_key:'demo-3',route:'bac',day:'2027-01-03',net_cents:17250,net_verified:true}
]
export default function TransferChecklist2027({compact=false,davidPhone=''}){
 const [rows,setRows]=useState([]),[demo,setDemo]=useState(false),[demoRows,setDemoRows]=useState(examples)
 const busy=useRef(false)
 const [shareStatus,setShareStatus]=useState('')
 const [loading,setLoading]=useState(true),[error,setError]=useState(''),[saving,setSaving]=useState(null),[history,setHistory]=useState(false)
 async function fetchRows(){
     let all=[],from=0, page=500
     while(true){
       const {data,error}=await supabase.from('psc_transfer_task_status').select('id,source_key,route,day,net_cents,net_verified,bank_verified_at,superseded_at,latest_action,latest_action_at').order('id').range(from,from+page-1)
       if(error)throw error
       all.push(...(data||[]))
       if((data||[]).length<page)break
       from+=page
       if(from>=20000)throw new Error('Consulta incompleta')
     }
     return all
 }
 async function refresh(){
   setLoading(true);setError('')
   try{setRows(await fetchRows())}
   catch{setError('La lista de traslados todavía no está disponible o no pudo consultarse. Ningún importe se dará por pendiente.');setRows([])}
   finally{setLoading(false)}
 }
 useEffect(()=>{refresh(); const onReturn=()=>{if(document.visibilityState==='visible'&&!busy.current)refresh()};document.addEventListener('visibilitychange',onReturn);return()=>document.removeEventListener('visibilitychange',onReturn)},[])
 const data=useMemo(()=>checklist(demo?demoRows:rows),[demo,demoRows,rows])
 const mine=data.pending.filter(r=>r.route!=='bac'), myTotal=mine.reduce((v,r)=>v+r.net_cents,0)
 const davidUrl=!demo&&data.davidMessage?whatsappForDavid(davidPhone,data.davidMessage):null
 async function act(row,action){
   if(busy.current)return
   if(demo){setDemoRows(prev=>localAction(prev,row.id,action));return}
   if(error||loading)return
   busy.current=true;setSaving(row.id)
   try{
      const {error}=await supabase.from('psc_transfer_task_actions').insert({task_id:row.id,action})
      if(error)throw error
      await refresh()
   }catch{setError('No se pudo guardar la confirmación. Actualiza antes de volver a marcar.')}
   finally{busy.current=false;setSaving(null)}
 }
 async function actBatch(group){
   if(busy.current||!group.rows.length)return
   if(demo){setDemoRows(prev=>group.rows.reduce((acc,row)=>localAction(acc,row.id,'reported_done'),prev));return}
   if(error||loading)return
   busy.current=true;setSaving('group:'+group.key);setShareStatus('')
   try{
     const fresh=await fetchRows(), actions=batchActions(group.rows,fresh)
     if(!actions){setRows(fresh);setShareStatus('Cambió el saldo o una fecha; revisa el total actualizado antes de marcar.');return}
     // One bulk insert: all selected tasks or none. The existing RLS checks current eligibility.
     const {error}=await supabase.from('psc_transfer_task_actions').insert(actions)
     if(error)throw error
     await refresh();setShareStatus('Lote registrado como realizado; pendiente de verificar en Banesco.')
   }catch{setError('No se pudo comprobar o guardar el lote. Actualiza antes de marcar otra vez.')}
   finally{busy.current=false;setSaving(null)}
 }
 const item=(row,mode)=>{const r=routeLabels[row.route];return <article key={row.id} className="audit-card">
   <span>{r.from} → {r.to}</span><strong>{money(row.net_cents)}</strong><small>Origen: {row.day} · {mode==='pending'?'Neto verificado':mode==='awaitingBank'?'Realizado por ti · pendiente de cotejo bancario':'Confirmado por el banco'}</small>
   {mode==='pending'&&<button className="primary-button" disabled={!!saving||(!demo&&(loading||!!error))} onClick={()=>act(row,'reported_done')}>{saving===row.id?'Guardando…':row.route==='bac'?'David confirmó traslado':'Ya lo hice'}</button>}
   {mode==='awaitingBank'&&<button className="small-action" disabled={!!saving||(!demo&&(loading||!!error))} onClick={()=>act(row,'reopened')}>Volver a pendientes</button>}
 </article>}
 return <section className={'panel transfer-checklist '+(compact?'compact-transfer':'')} aria-label="Depósitos pendientes">
  <div className="panel-heading"><div><h2>Traspasos a Banesco</h2><p>Solo cifras aprobadas para traslado; marcar no mueve dinero.</p></div>
    <div className="summary-pills"><button className="small-action" disabled={loading||!!saving} onClick={refresh}>Actualizar</button>{!compact&&<button className="small-action" disabled={!!saving} onClick={()=>{setDemo(!demo);setDemoRows(examples)}}>{demo?'Salir de demostración':'Probar demostración'}</button>}</div>
  </div>
  {demo?<div className="notice info">Demostración con montos ficticios. No guarda movimientos ni genera solicitudes de depósito.</div>:error?<div className="notice warning" role="alert">{error}</div>:loading?<p>Consultando pendientes…</p>:null}
  {(demo||(!error&&!loading))&&<>
  {data.review.length>0&&<div className="notice warning">Hay registros inconsistentes. No se ofrecen solicitudes hasta revisar los datos.</div>}
  <div className="audit-grid" aria-live="polite"><article className="audit-card"><span>Te corresponde trasladar</span><strong>{mine.length?money(myTotal):'Sin monto verificado'}</strong><small>Yappy, ACH y efectivo · {mine.length} tareas</small></article><article className="audit-card"><span>David debe trasladar</span><strong>{data.bacCents?money(data.bacCents):'Sin monto verificado'}</strong><small>Tarjetas BAC · {data.davidMessage?'Recordatorio disponible':'No hay solicitud habilitada'}</small></article></div>
  {!data.pending.length&&<p className="mobile-caption">Sin tareas pendientes verificadas; esto no demuestra saldo bancario cero.</p>}
  <div className="audit-grid">{data.groups.map(g=><article className="audit-card transfer-group" key={g.key}>
   <span>{g.label}</span><strong>{money(g.totalCents)}</strong><small>{g.dates.length} fecha(s) acumuladas · {g.rows.length} tarea(s)</small>
   <ul className="transfer-date-list">{g.dates.map(d=><li key={d.day}><span>{d.day} · {Array.from(new Set(d.items.map(r=>r.route.toUpperCase()))).join(' / ')}</span><b>{money(d.totalCents)}</b></li>)}</ul>
   <button className="primary-button" disabled={!!saving||(!demo&&(loading||!!error))} onClick={()=>actBatch(g)}>{saving==='group:'+g.key?'Guardando…':g.key==='bac'?'David confirmó el total':'Ya trasladé el total'}</button>
   <details><summary>Ver tareas y marcar por separado</summary><div className="audit-grid">{g.rows.map(r=>item(r,'pending'))}</div></details>
 </article>)}</div>
 <p role="status">{shareStatus}</p>
  {!demo&&data.davidMessage&&<div className="notice info"><p>{data.davidMessage}</p>{davidUrl?<a className="primary-button whatsapp-direct" href={davidUrl} target="_blank" rel="noopener noreferrer">Abrir WhatsApp de David</a>:<p className="mobile-caption">El número privado de David aún no está configurado para acceso directo.</p>}<div className="summary-pills"><button className="small-action" onClick={async()=>{try{await navigator.clipboard.writeText(data.davidMessage);setShareStatus('Mensaje copiado.')}catch{setShareStatus('Selecciona el texto para copiarlo.')}}}>Copiar mensaje</button><button className="small-action" onClick={async()=>{try{if(navigator.share){await navigator.share({text:data.davidMessage});setShareStatus('Mensaje compartido. Verifica el destinatario.')}else{await navigator.clipboard.writeText(data.davidMessage);setShareStatus('Mensaje copiado para pegar en WhatsApp.')}}catch(e){if(e?.name!=='AbortError')setShareStatus('Puedes copiar el mensaje manualmente.')}}}>Compartir por teléfono</button></div></div>}
  <div className="summary-pills"><button className="small-action" onClick={()=>setHistory(!history)}>{history?'Ocultar historial':'Ver realizados e historial'}</button></div>
  {history&&<><h3>Realizados · pendientes de cotejo</h3><div className="audit-grid">{data.awaitingBank.map(r=>item(r,'awaitingBank'))}</div><h3>Confirmados por el banco</h3><div className="audit-grid">{data.confirmed.map(r=>item(r,'confirmed'))}</div></>}
  </>}
 </section>
}
