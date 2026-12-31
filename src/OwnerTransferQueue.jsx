import {useEffect,useRef,useState} from 'react'
import {supabase} from './lib/supabase'
import {money} from './lib/treasury2027.mjs'
const names={cash:'Efectivo',yappy:'Yappy',ach:'ACH',credit:'Crédito',clave:'Clave',rayitos:'Rayitos',libras:'Saldo de libras'}
const total=rows=>rows.reduce((a,r)=>a+(r.net_cents??0),0)
const isDavid=r=>['credit','clave'].includes(r.method)
const isNonCash=r=>['rayitos','libras'].includes(r.method)
const fmt=d=>d.split('-').reverse().join('/')
export default function OwnerTransferQueue({today,date,revision,phone,latestDay,loadingClose}){
 const lock=useRef(false)
 const [rows,setRows]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[refresh,setRefresh]=useState(0)
 async function fetchQueue(){let all=[];for(let start=0;start<100000;start+=500){const {data,error}=await supabase.from('psc_owner_transfer_queue').select('*').lte('day',today).order('day').order('method').order('id').range(start,start+499);if(error)throw error;all.push(...(data||[]));if((data||[]).length<500)return all}throw new Error('Consulta incompleta')}
 useEffect(()=>{let alive=true;setError('');fetchQueue().then(data=>{if(alive)setRows(data)}).catch(()=>{if(alive){setRows(null);setError('No se pudo consultar los traslados.')}});return()=>{alive=false}},[today,revision,refresh])
 const pending=(rows||[]).filter(r=>r.status==='pending'&&!isNonCash(r)&&Number.isSafeInteger(r.net_cents)&&r.net_cents>0)
 const uncertain=(rows||[]).filter(r=>r.status==='review'&&!isNonCash(r))
 const mine=pending.filter(r=>!isDavid(r)),david=pending.filter(isDavid)
 const noncash=(rows||[]).filter(r=>isNonCash(r)&&r.day.slice(0,7)===date.slice(0,7))
 const history=(rows||[]).filter(r=>r.status==='done').reverse()
 
 async function mark(items,status){if(lock.current||busy||!items.length)return;if(status==='done'&&!window.confirm('¿Confirmas que estos importes ya se trasladaron a Banesco? No registra una transferencia bancaria.'))return;lock.current=true;setBusy(true);setError('');try{const fresh=await fetchQueue();if(items.some(r=>!fresh.some(f=>f.id===r.id&&f.status===r.status&&f.net_cents===r.net_cents))){setRows(fresh);setError('El importe cambió. Revisa la lista actualizada antes de confirmar.');return}const {error}=await supabase.rpc('psc_mark_owner_transfers',{p_ids:items.map(r=>r.id),p_status:status});if(error)throw error;setRows(await fetchQueue());setRefresh(n=>n+1)}catch(e){setError('No se pudo guardar el cambio. Intenta de nuevo.')}finally{lock.current=false;setBusy(false)}}
 const requestDavid=()=>{if(total(david)<=15000||!phone)return;const number=phone.replace(/\D/g,'');const dest=number.length===8?'507'+number:number; if(dest.length<10)return;window.open('https://wa.me/'+dest+'?text='+encodeURIComponent('Hola David, recuerda trasladar a Banesco '+money(total(david))+' de los cobros por tarjeta de PSC Santiago. Gracias.'),'_blank','noopener,noreferrer')}
 const list=items=><div className="mobile-invoice-list">{items.map(r=><article key={r.id} style={{display:'block'}}><div className="close-line"><span>{fmt(r.day)} · {names[r.method]}</span><strong>{r.net_cents==null?'Sin cálculo':money(r.net_cents)}</strong></div><small>{r.source_note}</small>{r.status==='review'&&r.net_cents!=null&&<div className="close-date-actions"><button disabled={busy} onClick={()=>mark([r],'pending')}>Sigue pendiente</button><button disabled={busy} onClick={()=>mark([r],'done')}>Ya depositado</button></div>}{r.status==='pending'&&<button className="small-action" disabled={busy} onClick={()=>mark([r],'done')}>{isDavid(r)?"David ya trasladó":"Ya trasladé"}</button>}{r.status==='done'&&<button className="small-action" disabled={busy} onClick={()=>mark([r],'review')}>Revisar de nuevo</button>}</article>)}</div>
 if(rows===null)return <section className="panel">{error||'Consultando traspasos…'}</section>
 const previous=new Date(new Date(today+'T12:00:00Z').getTime()-86400000).toISOString().slice(0,10)
 const isStale=!latestDay||latestDay<previous
 const cutoff=latestDay?fmt(latestDay):'sin cierre'
 const group=(title,items,methods,davidGroup=false)=><section className="panel close-amount"><h2>{title}</h2><strong className="close-total" style={items.length?{}:{fontSize:21}}>{items.length?money(total(items)):(loadingClose?"Consultando…":isStale?"Sin cierre actualizado":uncertain.some(r=>davidGroup===isDavid(r))?"Por conciliar":"Sin pendientes registrados")}</strong><span className="close-label">{items.length?"Neto operativo estimado · acumulado":`Corte: ${cutoff}`}</span>{methods.map(m=>{const selected=items.filter(r=>r.method===m);return <div className="close-line" key={m}><span>{names[m]}</span><strong>{selected.length?money(total(selected)):"—"}</strong></div>})}{items.length>0&&<><button className="primary-button" disabled={busy} onClick={()=>mark(items,'done')}>{davidGroup?"David ya trasladó":"Ya trasladé todo"}</button><details><summary>Ver por fecha ({items.length})</summary>{list(items)}</details></>}{davidGroup&&total(items)>15000&&<button className="primary-button" onClick={requestDavid} disabled={!phone||busy||!!error||loadingClose}>Solicitar a David por WhatsApp</button>}</section>
 return <>
 {error&&<p className="notice warning" role="alert">{error}</p>}
 {isStale&&!loadingClose&&<p className="notice warning" role="status">Falta sincronizar el cierre del {fmt(previous)} o confirmar que no hubo operación. Los importes anteriores no incluyen ese día.</p>}
 {group('Tú → Banesco',mine,['yappy','ach','cash'])}
 {group('David · BAC → Banesco',david,['credit','clave'],true)}
 {uncertain.length>0&&<details className="panel close-fold"><summary>Por conciliar <strong>{money(total(uncertain))}</strong></summary><p className="mobile-caption">No incluidos en el total. No repetir depósitos sin cotejar con Banesco.</p>{list(uncertain)}</details>}
 
 <details className="panel close-fold"><summary>Rayitos y saldo de libras <strong>{money(total(noncash))}</strong></summary><p className="mobile-caption">Ajustes no monetarios: se reconocen en ingresos y se compensan como egresos; nunca se trasladan a Banesco. No duplicar los ya registrados por el contador.</p>{['rayitos','libras'].map(m=><div className="close-line" key={m}><span>{names[m]}</span><strong>{money(total(noncash.filter(r=>r.method===m)))}</strong></div>)}<p className="mobile-caption">Por revisar contra contabilidad: {money(total(noncash.filter(r=>r.status==='noncash_review')))}.</p></details>
 <details className="panel close-fold"><summary>Historial de traslados ({history.length})</summary>{history.length?list(history):<p>No hay registros.</p>}</details>
 </>
}
