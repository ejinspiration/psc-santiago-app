import React,{useEffect,useMemo,useState} from 'react'
import {supabase} from './lib/supabase'
import {trackingAudit} from './lib/tariffAudit2027.mjs'
const usd=v=>v==null?'—':new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(v/100)
export default function TariffAudit2027({rows=[],payments=[],profits=[],errors={},loading=false,month='todos',months=[],onMonthChange=()=>{},canReadEvidence=false}){
  const [search,setSearch]=useState('')
  const [mode,setMode]=useState('all')
  const [page,setPage]=useState(0)
  const [evidence,setEvidence]=useState([]),[evidenceStatus,setEvidenceStatus]=useState('pending')
  useEffect(()=>{
    let active=true
    setEvidence([]);setEvidenceStatus('pending')
    if(!canReadEvidence)return ()=>{active=false}
    async function read(){
      try{
        const all=[]
        for(let from=0;from<20000;from+=500){
          const {data,error}=await supabase.from('psc_tariff_audit_evidence').select('id,invoice_number,line_number,package_id,role,verified,input,rules,snapshot').eq('verified',true).order('id').range(from,from+499)
          if(error)throw error
          all.push(...(data||[]))
          if((data||[]).length<500){if(active){setEvidence(all);setEvidenceStatus('ready')}return}
        }
        throw new Error('Evidencia incompleta')
      }catch{if(active){setEvidence([]);setEvidenceStatus('unavailable')}}
    }
    read();return ()=>{active=false}
  },[canReadEvidence,loading])
  const audit=useMemo(()=>trackingAudit(rows,payments,profits,evidence),[rows,payments,profits,evidence])
  const period=audit.filter(a=>month==='todos'||String(a.row.invoice_date||a.row.received_branch_date||'').slice(0,7)===month)
  const list=period.filter(a=>{
    const r=a.row
    return (mode==='all'||(mode==='issues'&&(a.repeat||!a.exact))||(mode==='loss'&&a.gross!==null&&a.gross<0)||(mode==='reference'&&a.providerReference?.differenceCents>0)||(mode==='tariff'&&[a.providerCheck,a.customerCheck].some(c=>c.differenceCents!==null&&c.differenceCents!==0))) &&
      [r.invoice_tracking,r.package_tracking,r.invoice_number,r.box].some(v=>String(v??'').toLowerCase().includes(search.toLowerCase()))
  })
  const start=Math.min(page*30,Math.max(0,Math.floor((list.length-1)/30)*30))
  return <section className="panel">
    <div className="panel-heading"><div><h2>Auditoría de tarifas y margen por tracking</h2><p>Factura Alvin → paquete recibido → tarifa de cliente → cobro → margen.</p></div></div>
    <div className="notice info">RAYO contiene tarifas multizona por cliente. Las referencias de Alvin permiten detectar desviaciones preliminares por medida facturada. No acreditan un cobro indebido: falta corroborar modalidad, origen, vigencia y recargos. Solo la evidencia contractual completa confirma una diferencia. {evidenceStatus!=='ready'?'Fuente de tarifas verificadas todavía no disponible.':''}</div>
    {loading?<p>Consultando fuentes…</p>:errors.alvin?<p className="notice">No se pudo consultar la fuente de Alvin. No hay conclusión de auditoría.</p>:<>
      <div className="summary-pills">
        <span className="pill neutral">{period.length} líneas disponibles</span>
        <span className="pill warn">{period.filter(a=>a.providerReference?.differenceCents>0).length} líneas por encima de referencia (preliminar)</span>
        <span className="pill warn">{period.filter(a=>a.repeat||!a.exact).length} líneas con revisión de tracking/medida</span>
        <span className="pill warn">{period.filter(a=>a.gross!==null&&a.gross<0).length} márgenes brutos negativos observados</span>
        <span className="pill neutral">{period.filter(a=>a.providerCheck.differenceCents===null||a.customerCheck.differenceCents===null).length} líneas con tarifa pendiente de evidencia</span>
      </div>
      <div style={{display:'flex',gap:12,flexWrap:'wrap',margin:'16px 0'}}>
        <select aria-label="Mes de auditoría" value={month} onChange={e=>{onMonthChange(e.target.value);setPage(0)}}><option value="todos">Todos los meses</option>{months.map(m=><option key={m} value={m}>{m}</option>)}</select>
        <input aria-label="Buscar tracking, factura o box" placeholder="Tracking, factura o box" value={search} onChange={e=>{setSearch(e.target.value);setPage(0)}} style={{maxWidth:'100%',minWidth:0}}/>
        <select aria-label="Filtrar auditoría" value={mode} onChange={e=>{setMode(e.target.value);setPage(0)}}>
          <option value="all">Todas las líneas</option><option value="issues">Revisar tracking o medida</option><option value="loss">Margen bruto negativo</option><option value="reference">Alvin · sobre referencia preliminar</option><option value="tariff">Diferencia de tarifa confirmada</option>
        </select>
      </div>
      {!list.length?<p>No hay líneas para este filtro. No implica ausencia de diferencias.</p>:<div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,320px),1fr))',gap:12}}>
        {list.slice(start,start+30).map((a,i)=><div key={String(a.row.invoice_number)+':'+String(a.row.line_number)+':'+i} style={{border:'1px solid #cbd5e1',borderRadius:12,padding:14,minWidth:0,overflowWrap:'anywhere'}}>
          <strong>{a.row.invoice_tracking||'Tracking ausente'}</strong><p>Factura {a.row.invoice_number||'—'} · {a.row.invoice_date||'—'}</p>
          <p><span className="pill neutral">{a.row.package_audit_status||'Sin verificar'}</span> {a.repeat&&<span className="pill warn">Tracking repetido · revisar</span>}</p>
          <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:8}}>
            <div><small>Alvin facturó</small><h3>{usd(a.cost)}</h3></div>
            <div><small>Valor registrado cliente</small><h3>{usd(a.charged)}</h3></div>
            <div><small>Medida facturada</small><p>{a.row.invoice_measure??'—'} {a.row.invoice_unit||''}</p></div>
            <div><small>Medida recibida</small><p>{a.row.weight_lb??'—'} lb · {a.row.cubic_ft??'—'} ft³</p></div>
            <div><small>Alvin vs tarifa</small><p>{a.providerCheck.status}</p><small>Esperado {usd(a.providerCheck.expectedCents)} · Diferencia {usd(a.providerCheck.differenceCents)}</small></div>
            <div><small>Cliente vs tarifa</small><p>{a.customerCheck.status}</p><small>Esperado {usd(a.customerCheck.expectedCents)} · Diferencia {usd(a.customerCheck.differenceCents)}</small></div>
          </div>
          {a.providerReference&&<p><strong>{a.providerReference.status} · preliminar</strong><br/><small>{a.providerReference.label}: {usd(a.providerReference.rateCents)} por {a.row.invoice_unit} · subtotal de referencia {usd(a.providerReference.referenceCents)} · diferencia {usd(a.providerReference.differenceCents)}. No confirma un sobrecargo.</small></p>}
          <p>Cobro: {errors.payments?'Fuente no disponible':a.paymentStatus}</p>
          <p><strong>Margen bruto observado: {usd(a.gross)}</strong><br/><small>Antes de comisiones, gastos y otros ajustes; no equivale a utilidad neta.</small></p>
        </div>)}
      </div>}
      {list.length>30&&<div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:8,marginTop:12}}><button disabled={start===0} onClick={()=>setPage(Math.max(0,start/30-1))}>Anterior</button><small>{start+1}–{Math.min(start+30,list.length)} de {list.length}</small><button disabled={start+30>=list.length} onClick={()=>setPage(start/30+1)}>Siguiente</button></div>}
    </>}
  </section>
}
