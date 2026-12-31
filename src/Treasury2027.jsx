import {useMemo,useState} from 'react'
import {netTransfer,creditNote,cardReplenishment,davidAlert,money} from './lib/treasury2027.mjs'
const labels={yappy:'Yappy PSC',ach:'ACH de Rayo',efectivo:'Efectivo a depositar',bac:'Tarjetas · BAC de David'}
const empty=()=>Object.fromEntries(Object.keys(labels).map(k=>[k,{gross:'',fees:k==='efectivo'?'0':'',tax:k==='efectivo'?'0':'',transferred:'',verified:false}]))
const fmt=(v)=>Number.isFinite(Number(v))?Number(v).toFixed(2):''
export default function Treasury2027({yappyDaily=[],cashChecks=[],readOnly=false}){
 const [month,setMonth]=useState('2027-01')
 const [rows,setRows]=useState(empty)
 const [tilo,setTilo]=useState({received:'',credits:''})
 const [card,setCard]=useState({purchases:'',refunds:'',repayments:''})
 const [phone,setPhone]=useState('') 
 const [feedback,setFeedback]=useState('')
 const [demo,setDemo]=useState(false)
 const data=useMemo(()=>({
   yappy:yappyDaily.filter(x=>String(x.day||'').startsWith(month)),
   cash:cashChecks.filter(x=>String(x.closing_date||'').startsWith(month))
 }),[yappyDaily,cashChecks,month])
 const yappySum=data.yappy.reduce((a,x)=>a+Number(x.bank_total||0),0)
 const cashSum=data.cash.reduce((a,x)=>a+Number(x.cash_to_deposit||0),0)
 const result=Object.fromEntries(Object.keys(rows).map(k=>[k,netTransfer(rows[k])]))
 const t=creditNote(tilo), c=cardReplenishment(card)
 const change=(k,f,value)=>setRows(prev=>({...prev,[k]:{...prev[k],[f]:value,verified:false}}))
 const updatePeriod=v=>{setMonth(v);setRows(empty());setTilo({received:'',credits:''});setCard({purchases:'',refunds:'',repayments:''});setDemo(false);setFeedback('')}
 const fillDemo=()=>{setDemo(true);setRows({yappy:{gross:'52.00',fees:'1.80',tax:'0.10',transferred:'0',verified:false},ach:{gross:'93.50',fees:'0',tax:'0',transferred:'0',verified:false},efectivo:{gross:'80',fees:'0',tax:'0',transferred:'0',verified:false},bac:{gross:'192',fees:'6',tax:'0.50',transferred:'0',verified:false}});setTilo({received:'80',credits:'60'});setCard({purchases:'120',refunds:'10',repayments:'0'});setFeedback('Ejemplo ficticio cargado. No emite solicitudes reales.') }
 const copy=async(msg)=>{try{await navigator.clipboard.writeText(msg);setFeedback('Mensaje copiado.')}catch{setFeedback('No se pudo copiar; selecciona el texto.')} }
 const dm='Hola David, recuerda transferir '+money(result.bac.pending)+' a la cuenta de PSC Santiago en Banesco. Gracias.'
 const alertsAllowed=!readOnly&&!demo
 const showDavid=alertsAllowed&&davidAlert(result.bac,rows.bac.verified)
 const showYappy=alertsAllowed&&rows.yappy.verified&&result.yappy.status==='PENDIENTE'
 const label=demo?'Demostración · sin efecto contable':'Desarrollo · valores provisionales'
 const field=(name,value,onChange,disabled=readOnly)=><input aria-label={name} type="number" step="0.01" min="0" value={value} onChange={e=>onChange(e.target.value)} disabled={disabled} style={{width:'100%',minWidth:90}}/>
 return <>
  <div className="notice info"><strong>{label}</strong><br/>Esta versión prepara conciliaciones. Los datos ingresados no se guardan ni sincronizan en bancos; las alertas automáticas todavía no están conectadas. No solicita transferencias sin importes validados.</div>
  <section className="panel">
   <div className="panel-heading"><div><h2>Conciliación de tesorería</h2><p>Período y fuentes internas disponibles</p></div><label>Mes <input type="month" value={month} onChange={e=>updatePeriod(e.target.value)}/></label></div>
   <div className="audit-grid">
    <article className="audit-card"><span>Yappy en sistema · origen por validar</span><strong>{data.yappy.length?'B/. '+fmt(yappySum):'Sin datos'}</strong><small>{data.yappy.length} días registrados</small></article>
    <article className="audit-card"><span>Efectivo a depositar según cierres</span><strong>{data.cash.length?'B/. '+fmt(cashSum):'Sin datos'}</strong><small>{data.cash.length} cierres registrados</small></article>
   </div>
   {!readOnly&&<div className="summary-pills"><button className="small-action" onClick={fillDemo}>Probar con datos ficticios</button><button className="small-action" onClick={()=>updatePeriod(month)}>Limpiar cálculo</button></div>}
  </section>
  <section className="panel">
   <div className="panel-heading"><div><h2>Traslados pendientes a Banesco</h2><p>Bruto menos comisión, impuesto y traslados comprobados. Vacío significa desconocido, no cero.</p></div></div>
   <div className="table-wrap"><table><thead><tr><th>Medio de cobro</th><th>Bruto</th><th>Comisión</th><th>Impuesto</th><th>Trasladado</th><th>Neto pendiente</th><th>Validación</th></tr></thead><tbody>
    {Object.keys(labels).map(k=><tr key={k}><td><strong>{labels[k]}</strong></td>{['gross','fees','tax','transferred'].map(f=><td key={f}>{field(labels[k]+' '+f,rows[k][f],v=>change(k,f,v))}</td>)}<td><strong>{money(result[k].pending)}</strong><br/><small>{result[k].status}</small></td><td><label><input type="checkbox" disabled={readOnly||demo||result[k].pending===null||result[k].difference<0} checked={rows[k].verified} onChange={e=>setRows(prev=>({...prev,[k]:{...prev[k],verified:e.target.checked}}))}/> Importes verificados</label></td></tr>)}
   </tbody></table></div>
   <p>Fuente obligatoria: Rayo (cierres), Yappy Comercial (punto Sucursal Santiago) y abonos confirmados en Banesco. Sin acceso al BAC de David se emplea el cierre de tarjetas y las deducciones verificadas. No se presume acreditado el efectivo ni ACH en Banco General.</p>
  </section>
  <section className="panel"><div className="panel-heading"><div><h2>Alertas preparadas</h2><p>Los recordatorios se habilitan solo con cifras confirmadas; no se envían automáticamente.</p></div></div>
   {showYappy&&<div className="notice info">Stephany, recuerda transferir {money(result.yappy.pending)} de Yappy a Banesco. <button className="small-action" onClick={()=>copy('Stephany, recuerda transferir '+money(result.yappy.pending)+' de Yappy a Banesco.')}>Copiar</button></div>}
   {showDavid&&<div className="notice info"><p>{dm}</p><button className="small-action" onClick={()=>copy(dm)}>Copiar mensaje</button><label style={{display:'block'}}>Número de David (incluye 507) <input type="tel" value={phone} placeholder="+507…" onChange={e=>setPhone(e.target.value)}/></label><button className="primary-button" disabled={!/^\d{8,15}$/.test(phone.replace(/\D/g,''))} onClick={()=>{if(window.confirm('Abrir WhatsApp con el mensaje, sin enviarlo automáticamente.'))window.open('https://wa.me/'+phone.replace(/\D/g,'')+'?text='+encodeURIComponent(dm),'_blank','noopener,noreferrer')}}>Abrir WhatsApp</button></div>}
   {!showYappy&&!showDavid&&<p>{demo?'Vista de demostración: recordatorios no activados.':'No hay solicitud de traslado con importes validados.'}</p>}
   <div role="status">{feedback}</div>
  </section>
  <section className="panel"><div className="panel-heading"><div><h2>TiloPay · créditos de Alvin</h2><p>Compensación de facturas, nunca depósito en Banesco.</p></div></div>
   <div className="audit-grid">{Object.entries({received:'Ingresos TiloPay',credits:'Notas de crédito aplicadas'}).map(([k,l])=><label key={k}>{l}{field(l,tilo[k],v=>setTilo(p=>({...p,[k]:v})) )}</label>)}<article className="audit-card"><span>Diferencia</span><strong>{money(t.difference)}</strong><small>{t.status}</small></article></div>
  </section>
  <section className="panel"><div className="panel-heading"><div><h2>Tarjeta BAC PSC · compras asistidas</h2><p>Reposición al finalizar el mes, sin duplicar los gastos.</p></div></div>
   <div className="audit-grid">{Object.entries({purchases:'Compras realizadas',refunds:'Reembolsos de comercios',repayments:'Reposiciones confirmadas'}).map(([k,l])=><label key={k}>{l}{field(l,card[k],v=>setCard(p=>({...p,[k]:v})))}</label>)}<article className="audit-card"><span>Pendiente de reponer</span><strong>{money(c.pending)}</strong><small>{c.status}</small></article></div>
  </section>
 </>
}
