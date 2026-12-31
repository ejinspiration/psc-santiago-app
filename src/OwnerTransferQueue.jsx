import {useEffect,useMemo,useState} from 'react'
import {supabase} from './lib/supabase'
import {money} from './lib/treasury2027.mjs'
const names={cash:'Efectivo',yappy:'Yappy',ach:'ACH',credit:'Crédito',clave:'Clave',rayitos:'Rayitos',libras:'Saldo de libras'}
const total=rows=>rows.reduce((a,r)=>a+(r.net_cents??0),0)
const isDavid=r=>['credit','clave'].includes(r.method)
const isNonCash=r=>['rayitos','libras'].includes(r.method)
const fmt=d=>d.split('-').reverse().join('/')
export default function OwnerTransferQueue({today,date,revision,phone}){
 const [rows,setRows]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[refresh,setRefresh]=useState(0)
 useEffect(()=>{let alive=true;setRows(null);setError('');supabase.from('psc_owner_transfer_queue').select('*').lte('day',today).order('day',{ascending:true}).order('method').then(({data,error})=>{if(alive){if(error)setError('No se pudo consultar los traslados.');else setRows(data||[])}}).catch(()=>{if(alive)setError('No se pudo consultar los traslados.')});return()=>{alive=false}},[today,revision,refresh])
 const pending=(rows||[]).filter(r=>r.status==='pending'&&!isNonCash(r)&&r.net_cents!=null)
 const uncertain=(rows||[]).filter(r=>r.status==='review'&&!isNonCash(r))
 const mine=pending.filter(r=>!isDavid(r)),david=pending.filter(isDavid)
 const noncash=(rows||[]).filter(r=>isNonCash(r)&&r.day.slice(0,7)===date.slice(0,7))
 const history=(rows||[]).filter(r=>r.status==='done').reverse()
 const dayRows=(rows||[]).filter(r=>r.day===date&&!isNonCash(r))
 async function mark(items,status){if(busy||!items.length)return;if(status==='done'&&!window.confirm('¿Confirmas que estos importes ya se trasladaron a Banesco? No registra una transferencia bancaria.'))return;setBusy(true);setError('');try{const {error}=await supabase.rpc('psc_mark_owner_transfers',{p_ids:items.map(r=>r.id),p_status:status});if(error)throw error;setRefresh(n=>n+1)}catch(e){setError('No se pudo guardar el cambio. Intenta de nuevo.')}finally{setBusy(false)}}
 const requestDavid=()=>{if(total(david)<=15000||!phone)return;const number=phone.replace(/\D/g,'');const dest=number.length===8?'507'+number:number; if(dest.length<10)return;window.open('https://wa.me/'+dest+'?text='+encodeURIComponent('Hola David, recuerda trasladar a Banesco '+money(total(david))+' de los cobros por tarjeta de PSC Santiago. Gracias.'),'_blank','noopener,noreferrer')}
 const list=items=><div className="mobile-invoice-list">{items.map(r=><article key={r.id} style={{display:'block'}}><div className="close-line"><span>{fmt(r.day)} · {names[r.method]}</span><strong>{r.net_cents==null?'Sin cálculo':money(r.net_cents)}</strong></div><small>{r.source_note}</small>{r.status==='review'&&r.net_cents!=null&&<div className="close-date-actions"><button disabled={busy} onClick={()=>mark([r],'pending')}>Sigue pendiente</button><button disabled={busy} onClick={()=>mark([r],'done')}>Ya depositado</button></div>}{r.status==='pending'&&<button className="small-action" disabled={busy} onClick={()=>mark([r],'done')}>Ya trasladé</button>}{r.status==='done'&&<button className="small-action" disabled={busy} onClick={()=>mark([r],'review')}>Revisar de nuevo</button>}</article>)}</div>
 if(rows===null)return <section className="panel">{error||'Consultando traspasos…'}</section>
 const group=(title,items,methods,davidGroup=false)=><section className="panel close-amount"><h2>{title}</h2><strong className="close-total">{money(total(items))}</strong><span className="close-label">{items.length?'Pendiente según registro operativo':'Sin pendientes confirmados en el registro'}</span>{methods.map(m=><div className="close-line" key={m}><span>{names[m]}</span><strong>{money(total(items.filter(r=>r.method===m)))}</strong></div>)}{items.length>0&&<><button className="primary-button" disabled={busy} onClick={()=>mark(items,'done')}>Ya trasladé todo</button><details><summary>Ver por fecha ({items.length})</summary>{list(items)}</details></>}{davidGroup&&total(items)>15000&&<button className="primary-button" onClick={requestDavid} disabled={!phone||busy}>Solicitar a David por WhatsApp</button>}</section>
 return <>
 {error&&<p className="notice warning" role="alert">{error}</p>}
 {group('Tu traslado a Banesco',mine,['yappy','ach','cash'])}
 {group('David · BAC',david,['credit','clave'],true)}
 {uncertain.length>0&&<details className="panel close-fold"><summary>Por conciliar <strong>{money(total(uncertain))}</strong></summary><p className="mobile-caption">No sumados a los pendientes. Pueden haberse depositado en bloque o variar por comisiones. Confirma antes de repetir.</p>{list(uncertain)}</details>}
 <details className="panel close-fold"><summary>Movimientos del {fmt(date)}</summary>{dayRows.length?list(dayRows):<p>Sin movimientos registrados.</p>}</details>
 <details className="panel close-fold"><summary>Rayitos y saldo de libras <strong>{money(total(noncash))}</strong></summary><p className="mobile-caption">Ajustes no monetarios: se reconocen en ingresos y se compensan como egresos; nunca se trasladan a Banesco. No duplicar los ya registrados por el contador.</p>{['rayitos','libras'].map(m=><div className="close-line" key={m}><span>{names[m]}</span><strong>{money(total(noncash.filter(r=>r.method===m)))}</strong></div>)}<p className="mobile-caption">Por revisar contra contabilidad: {money(total(noncash.filter(r=>r.status==='noncash_review')))}.</p></details>
 <details className="panel close-fold"><summary>Historial de traslados ({history.length})</summary>{history.length?list(history):<p>No hay registros.</p>}</details>
 </>
}
