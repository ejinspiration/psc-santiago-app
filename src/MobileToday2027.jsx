import {useEffect,useMemo,useState} from 'react'
import {supabase} from './lib/supabase'
import {buildDailyClose,panamaDay} from './lib/dailyClose2027.mjs'
import {invoiceBrief} from './lib/mobileBrief2027.mjs'
import {expenseBrief} from './lib/expenseBrief2027.mjs'
import {money} from './lib/treasury2027.mjs'
import TransferChecklist2027 from './TransferChecklist2027'
const show=n=>n==null?'Sin verificar':String(n)
export default function MobileToday2027({cash=[],yappy=[],alvin=[],payments=[],profitability=[],errors={},loading=false,onRefresh,goDesktop}){
 const [today,setToday]=useState(()=>panamaDay())
 const [snapshot,setSnapshot]=useState(null),[phone,setPhone]=useState(''),[briefLoading,setBriefLoading]=useState(true)
 const [expenseSnapshot,setExpenseSnapshot]=useState(null),[expenseError,setExpenseError]=useState(false)
 const [rayoClose,setRayoClose]=useState(null),[rayoError,setRayoError]=useState(false)
 const [briefError,setBriefError]=useState(false),[revision,setRevision]=useState(0)
 useEffect(()=>{
  let active=true;setBriefLoading(true);setBriefError(false);setSnapshot(null);setPhone('');setExpenseSnapshot(null);setExpenseError(false);setRayoClose(null);setRayoError(false)
  Promise.all([
   supabase.from('psc_mobile_invoice_snapshots').select('branch,complete,observed_at,invoices').eq('branch','Santiago').eq('complete',true).order('observed_at',{ascending:false}).limit(1).maybeSingle(),
   supabase.from('psc_mobile_settings').select('david_phone').eq('branch','Santiago').maybeSingle(),
   supabase.from('psc_mobile_expense_snapshots').select('branch,period_start,period_end,complete,observed_at,entries').eq('branch','Santiago').eq('complete',true).eq('period_start',today.slice(0,7)+'-01').order('observed_at',{ascending:false}).limit(1).maybeSingle()
   ,supabase.from('psc_mobile_close_snapshots').select('branch,closing_day,observed_at,complete,cash_collected_cents,opening_float_cents,physical_cash_cents,closing_float_cents,cash_to_deposit_cents,yappy_cents,card_cents,packages_delivered,pounds_delivered,cash_balanced').eq('branch','Santiago').eq('complete',true).lte('closing_day',today).order('closing_day',{ascending:false}).order('observed_at',{ascending:false}).limit(1).maybeSingle()
  ]).then(([a,b,c,d])=>{if(active){if(a.error)setBriefError(true);else setSnapshot(a.data);if(!b.error)setPhone(b.data?.david_phone||'');if(c.error)setExpenseError(true);else setExpenseSnapshot(c.data);if(d.error)setRayoError(true);else setRayoClose(d.data)}}).catch(()=>{if(active){setBriefError(true);setExpenseError(true);setRayoError(true)}}).finally(()=>{if(active)setBriefLoading(false)})
  return()=>{active=false}
 },[revision,today])
 useEffect(()=>{const wake=()=>{if(document.visibilityState==='visible'){setToday(panamaDay());setRevision(r=>r+1);onRefresh?.()}};document.addEventListener('visibilitychange',wake);return()=>document.removeEventListener('visibilitychange',wake)},[onRefresh])
 const report=useMemo(()=>buildDailyClose({day:today,cash,yappy,alvin,payments,profitability,errors}),[today,cash,yappy,alvin,payments,profitability,errors])
 const expenses=useMemo(()=>expenseBrief(expenseSnapshot,today),[expenseSnapshot,today])
 const invoices=useMemo(()=>invoiceBrief(snapshot,today),[snapshot,today])
 const reload=()=>{setToday(panamaDay());setRevision(r=>r+1);onRefresh?.()}
 return <div className="mobile-brief">
  <section className="panel mobile-welcome"><div><h2>Tu día en PSC</h2><p>{new Intl.DateTimeFormat('es-PA',{dateStyle:'full',timeZone:'America/Panama'}).format(new Date(today+'T12:00:00-05:00'))}</p></div><button className="small-action" disabled={loading||briefLoading} onClick={reload}>Actualizar</button></section>
  <TransferChecklist2027 compact davidPhone={phone} key={revision} />
  <section className="panel mobile-daily"><div className="panel-heading"><div><h2>Cierre de RAYO</h2><p>Datos del cierre de sucursal, no liquidaciones bancarias.</p></div></div>
    {briefLoading?<p>Consultando RAYO…</p>:!rayoClose?<p className="notice warning">{rayoError?'No se pudo consultar el registro de RAYO.':'No hay un cierre verificado disponible.'}</p>:<>
      <p className={rayoClose.closing_day===today?'notice info':'notice warning'}>{rayoClose.closing_day===today?'Cierre de hoy':'Último cierre disponible (anterior)'} · {rayoClose.closing_day}{rayoClose.cash_balanced===true?' · Caja cuadrada según RAYO':rayoClose.cash_balanced===false?' · Revisar caja':''}</p>
      <div className="audit-card"><span>Efectivo a depositar según cierre (no confirmación bancaria)</span><strong>{money(rayoClose.cash_to_deposit_cents)}</strong></div>
      <div className="mobile-kpis">
        <article><span>Efectivo cobrado</span><strong>{money(rayoClose.cash_collected_cents)}</strong></article>
        <article><span>Fondo siguiente</span><strong>{money(rayoClose.closing_float_cents)}</strong></article>
        <article><span>Yappy bruto</span><strong>{money(rayoClose.yappy_cents)}</strong></article>
        <article><span>Tarjetas según RAYO</span><strong>{money(rayoClose.card_cents)}</strong></article>
        <article><span>Paquetes entregados</span><strong>{show(rayoClose.packages_delivered)}</strong></article>
        <article><span>Libras entregadas</span><strong>{show(rayoClose.pounds_delivered)}</strong></article>
      </div>
      <p className="mobile-caption">Los montos digitales todavía requieren conciliar la liquidación, las comisiones y los traspasos. No sumar este cierre a los depósitos confirmados.</p>
    </>}
  </section>
  <section className="panel mobile-invoices"><div className="panel-heading"><div><h2>Facturas de Alvin por pagar</h2><p>Saldo después de abonos y notas de crédito aplicados.</p></div></div>
   {briefLoading?<p>Consultando facturas…</p>:invoices.total===null?<p className="notice warning">{briefError?'La consulta de saldos aún no está conectada.':'No hay una lista completa verificada.'} No se puede confirmar un monto pendiente.</p>:<>
    <p className={invoices.status==='DESACTUALIZADO'?'notice warning':'notice info'}>{invoices.status} · {new Intl.DateTimeFormat('es-PA',{dateStyle:'short',timeStyle:'short',timeZone:'America/Panama'}).format(new Date(invoices.observedAt))}</p>
    <div className="audit-card"><span>{invoices.status==='DESACTUALIZADO'?'Saldo de última consulta (no actual)':'Saldo pendiente según portal'}</span><strong>{money(invoices.total)}</strong><small>{invoices.count} facturas</small></div>
    <div className="mobile-invoice-list">{invoices.items.map(i=><article key={i.invoice_number}><div><strong>Factura {i.invoice_number}</strong><small>{i.invoice_date}</small></div><strong>{money(i.balance_cents)}</strong></article>)}</div>
   </>}
  </section>
  <section className="panel mobile-expenses"><div className="panel-heading"><div><h2>Gastos de PSC</h2><p>Mes actual · operativos y comisiones, sin duplicar traslados.</p></div></div>
   {briefLoading?<p>Consultando gastos…</p>:expenses.operating===null?<p className="notice warning">{expenseError?'La consulta de gastos no está disponible.':'Todavía no hay un corte completo verificado.'} No se presume gasto cero.</p>:<>
    <p className={expenses.state==='DESACTUALIZADO'?'notice warning':'notice info'}>{expenses.state} · {expenses.periodStart} a {expenses.periodEnd}</p>
    <div className="audit-card"><span>Gastos operativos registrados (incl. comisiones)</span><strong>{money(expenses.operating)}</strong></div>
    <div className="mobile-kpis">
     <article><span>Pagados</span><strong>{money(expenses.paid)}</strong></article>
     <article><span>Pendientes</span><strong>{money(expenses.pending)}</strong></article>
     <article><span>Compras asistidas BAC</span><strong>{money(expenses.assisted)}</strong></article>
     <article><span>Reposiciones a la tarjeta</span><strong>{money(expenses.repayments)}</strong></article>
     <article><span>Pagos a Alvin</span><strong>{money(expenses.provider)}</strong></article>
     <article><span>Egresos por clasificar</span><strong>{money(expenses.review)}</strong></article>
    </div>
    <details><summary>Ver movimientos registrados ({expenses.items.length})</summary><div className="mobile-invoice-list">{expenses.items.map(i=><article key={i.source_key}><div><strong>{i.description}</strong><small>{i.day} · {i.kind.replaceAll('_',' ')} · {i.status}</small></div><strong>{money(i.amount_cents)}</strong></article>)}</div></details>
    <p className="mobile-caption">Compras asistidas, reposiciones, pagos de cargas y traslados se muestran por separado; no se agregan otra vez al gasto operativo.</p>
   </>}
  </section>
  <section className="panel mobile-daily"><h2>Reporte diario</h2><p>{loading?'Consultando cierre…':report.status}</p>
   {!loading&&<><div className="mobile-kpis">
    <article><span>Efectivo cobrado</span><strong>{money(report.cash.collected)}</strong></article>
    <article><span>Yappy en cierre</span><strong>{money(report.yappy.internal)}</strong></article>
    <article><span>Paquetes recibidos</span><strong>{show(report.packages.count)}</strong></article>
    <article><span>Cobros por revisar</span><strong>{show(report.packages.requiringReview)}</strong></article>
   </div><p className="mobile-caption">Último cierre disponible: {report.sources.cash.last||'sin registro'}. Montos de cierre, no depósitos confirmados.</p>
   <details><summary>Revisiones del día ({report.issues.length})</summary><ul>{report.issues.map(i=><li key={i}>{i}</li>)}</ul></details></>}
  </section>
  <button className="primary-button mobile-desktop" onClick={goDesktop}>Abrir panel completo</button>
 </div>
}
