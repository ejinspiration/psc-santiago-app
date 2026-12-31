import {useEffect,useMemo,useState} from 'react'
import {supabase} from './lib/supabase'
import {panamaDay} from './lib/dailyClose2027.mjs'
import {invoiceBrief} from './lib/mobileBrief2027.mjs'
import {expenseBrief} from './lib/expenseBrief2027.mjs'
import {money} from './lib/treasury2027.mjs'
import {estimateClose} from './lib/closeEstimates2027.mjs'
import TransferChecklist2027 from './TransferChecklist2027'
import OwnerTransferQueue from './OwnerTransferQueue'
const formatDay=d=>new Intl.DateTimeFormat('es-PA',{dateStyle:'full',timeZone:'America/Panama'}).format(new Date(d+'T12:00:00-05:00'))
const yesterday=d=>new Date(new Date(d+'T12:00:00Z').getTime()-86400000).toISOString().slice(0,10)
const show=n=>n==null?'No reportado':money(n)
const Row=({label,value})=><div className="close-line"><span>{label}</span><strong>{show(value)}</strong></div>
export default function MobileToday2027({onRefresh,goDesktop}){
 const [today,setToday]=useState(()=>panamaDay()),[selected,setSelected]=useState(null),[revision,setRevision]=useState(0)
 const [result,setResult]=useState(null),[brief,setBrief]=useState(null),[phone,setPhone]=useState('')
 const [loading,setLoading]=useState(true),[error,setError]=useState(false)
 useEffect(()=>{
  let active=true;setLoading(true);setError(false);setResult(null)
  let q=supabase.from('psc_mobile_close_snapshots').select('branch,closing_day,observed_at,complete,cash_to_deposit_cents,yappy_cents,card_cents,credit_cents,clave_cents,ach_cents,packages_delivered,pounds_delivered,cash_balanced').eq('branch','Santiago').eq('complete',true)
  q=selected?q.eq('closing_day',selected):q.lte('closing_day',today)
  Promise.all([q.order('closing_day',{ascending:false}).order('observed_at',{ascending:false}).limit(1).maybeSingle(),supabase.from('payment_method_commissions').select('payment_method,effective_from,base_rate_percent,tax_on_commission_percent').lte('effective_from',today)])
  .then(([a,b])=>{if(!active)return;if(a.error){setError(true);return}setResult({selected,today,close:a.data,rates:b.error?[]:b.data||[],rateError:!!b.error})})
  .catch(()=>{if(active)setError(true)}).finally(()=>{if(active)setLoading(false)})
  return()=>{active=false}
 },[selected,today,revision])
 const current=result?.selected===selected&&result?.today===today?result:null
 const close=current?.close??null
 const date=selected||close?.closing_day||yesterday(today)
 const month=date.slice(0,7)+'-01'
 useEffect(()=>{
  let active=true;setBrief(null)
  Promise.all([
   supabase.from('psc_mobile_invoice_snapshots').select('branch,complete,observed_at,invoices').eq('branch','Santiago').eq('complete',true).order('observed_at',{ascending:false}).limit(1).maybeSingle(),
   supabase.from('psc_mobile_settings').select('david_phone').eq('branch','Santiago').maybeSingle(),
   supabase.from('psc_mobile_expense_snapshots').select('branch,period_start,period_end,complete,observed_at,entries').eq('branch','Santiago').eq('complete',true).eq('period_start',month).order('observed_at',{ascending:false}).limit(1).maybeSingle()
  ]).then(([a,b,c])=>{if(active){setBrief({invoice:a.data,expense:c.data});if(!b.error)setPhone(b.data?.david_phone||'')}}).catch(()=>{if(active)setBrief({})})
  return()=>{active=false}
 },[month,revision])
 const reload=()=>{setToday(panamaDay());setRevision(r=>r+1);onRefresh?.()}
 useEffect(()=>{const wake=()=>{if(document.visibilityState==='visible'){setToday(panamaDay());setRevision(r=>r+1)}};document.addEventListener('visibilitychange',wake);return()=>document.removeEventListener('visibilitychange',wake)},[])
 const estimate=useMemo(()=>estimateClose(close,current?.rates||[]),[close,current])
 const invoices=useMemo(()=>invoiceBrief(brief?.invoice,today),[brief,today])
 const expenses=useMemo(()=>expenseBrief(brief?.expense,date),[brief,date])
 return <div className="mobile-brief close-simple">
  <section className="panel close-date">
   <div className="close-date-top"><h2>Consulta de cierres</h2><button className="small-action" onClick={reload} disabled={loading}>Actualizar</button></div>
   <label htmlFor="closing-date">Fecha del cierre</label>
   <input id="closing-date" type="date" value={date} max={today} onChange={e=>{if(e.target.value)setSelected(e.target.value)}}/>
   <div className="close-date-actions"><button className={selected===null?'chosen':''} onClick={()=>setSelected(null)}>Último cierre</button><button className={selected===yesterday(today)?'chosen':''} onClick={()=>setSelected(yesterday(today))}>Ayer</button><button className={selected===today?'chosen':''} onClick={()=>setSelected(today)}>Hoy</button></div>
   {close&&<p className="close-date-caption">{formatDay(close.closing_day)}</p>}
  </section>
  <OwnerTransferQueue today={today} date={date} revision={revision} phone={phone}/>
  <details className="panel close-fold"><summary>Totales brutos y netos del cierre seleccionado</summary>
  {loading||(!current&&!error)?<section className="panel" role="status">Buscando cierre…</section>:error?<section className="panel" role="alert">No se pudo consultar RAYO. Intenta actualizar.</section>:!estimate?<section className="panel">No hay un cierre registrado para esta fecha. Elige otra fecha o «Último cierre».</section>:<>
   <section className="panel close-amount"><h2>Cálculo del cierre · Stephany</h2><strong className="close-total">{show(estimate.stephany)}</strong><span className="close-label">{estimate.stephanyComplete?'Neto calculado':'Subtotal de métodos reportados'}</span>
    <Row label="Yappy (neto)" value={estimate.yappy}/><Row label="ACH" value={estimate.ach}/><Row label="Efectivo a depositar" value={estimate.cash}/>
   </section>
   <section className="panel close-amount"><h2>Cálculo del cierre · David</h2><strong className="close-total">{show(estimate.david)}</strong><span className="close-label">{estimate.davidComplete?'Neto calculado':'Subtotal de métodos reportados'}</span>
    <Row label="Tarjeta de crédito (neta)" value={estimate.credit}/><Row label="Tarjeta Clave (neta)" value={estimate.clave}/>
    {estimate.cardGross!==null&&!estimate.davidComplete&&<p className="mobile-caption">Total bruto de tarjetas en RAYO: {money(estimate.cardGross)}.</p>}
   </section>
   <p className="close-disclaimer">{current?.rateError?'No se pudieron consultar todas las tasas. ':''}Importes del cierre con comisiones descontadas; aún no confirman si el dinero fue trasladado. No repetir un depósito ya realizado.</p>
  </>}
  </details>
  <details className="panel close-fold"><summary>Conciliación bancaria (detalle técnico)</summary><TransferChecklist2027 compact davidPhone={phone} key={revision}/></details>
  <details className="panel close-fold"><summary>Facturas de Alvin <strong>{invoices.total==null?'':money(invoices.total)}</strong></summary>
   {invoices.total==null?<p>{brief?'Sin registro disponible.':'Consultando…'}</p>:<><p className="mobile-caption">Última consulta: {invoices.observedAt?new Intl.DateTimeFormat('es-PA',{dateStyle:'short',timeZone:'America/Panama'}).format(new Date(invoices.observedAt)):'sin fecha'} · {invoices.status}</p><div className="mobile-invoice-list">{invoices.items.map(i=><article key={i.invoice_number}><div><strong>Factura {i.invoice_number}</strong><small>{i.invoice_date}</small></div><strong>{money(i.balance_cents)}</strong></article>)}</div></>}
  </details>
  <details className="panel close-fold"><summary>Gastos del mes <strong>{expenses.operating==null?'':money(expenses.operating)}</strong></summary>
   {expenses.operating==null?<p>{brief?'Sin corte de gastos disponible.':'Consultando…'}</p>:<><p className="mobile-caption">{expenses.state} · {expenses.periodStart} a {expenses.periodEnd}</p><Row label="Pagados" value={expenses.paid}/><Row label="Pendientes" value={expenses.pending}/><Row label="Compras asistidas" value={expenses.assisted}/><Row label="Reposiciones" value={expenses.repayments}/><div className="mobile-invoice-list">{expenses.items.map(i=><article key={i.source_key}><div>{i.description}<small>{i.day} · {i.status}</small></div><strong>{money(i.amount_cents)}</strong></article>)}</div></>}
  </details>
  <button className="primary-button mobile-desktop" onClick={goDesktop}>Abrir panel completo</button>
 </div>
}
