import { useState, useMemo } from 'react'
import { buildDailyClose, panamaDay } from './lib/dailyClose2027.mjs'
import { money } from './lib/treasury2027.mjs'
const sourceLabels={cash:'Cierre de caja RAYO',yappy:'Yappy RAYO / reporte',alvin:'Líneas de flete Alvin',packages:'Paquetes recibidos',profit:'Rentabilidad de paquetes'}
const showCount=n=>n===null?'Sin verificar':String(n)
export default function DailyClose2027({cash=[],yappy=[],alvin=[],payments=[],profitability=[],errors={},loading=false,onRefresh}){
  const [day,setDay]=useState(()=>panamaDay())
  const report=useMemo(()=>buildDailyClose({day,cash,yappy,alvin,payments,profitability,errors}),[day,cash,yappy,alvin,payments,profitability,errors])
  const items=[
    ['Efectivo según cierre',money(report.cash.collected),'Importe registrado en RAYO'],
    ['Efectivo esperado a depositar',money(report.cash.expectedDeposit),'No confirma depósito en Banesco'],
    ['Fondo de cambio al cierre',money(report.cash.closingFloat),'No corresponde a ingreso'],
    ['Yappy interno',money(report.yappy.internal),'Total informado en el cierre'],
    ['Yappy según reporte',money(report.yappy.reported),'No confirma liquidación neta bancaria'],
    ['Diferencia Yappy',money(report.yappy.difference),'Según vista de conciliación'],
    ['Líneas facturadas por Alvin',showCount(report.alvin.lines),'Fecha de factura, no de llegada'],
    ['Costo de flete facturado',money(report.alvin.cost),'Solo líneas únicas del día'],
    ['Líneas de Alvin por revisar',showCount(report.alvin.exceptions),'Diferencia de medida o tracking'],
    ['Paquetes recibidos',showCount(report.packages.count),'Fecha de llegada a sucursal'],
    ['Paquetes con cobro por revisar',showCount(report.packages.requiringReview),'No equivale a paquetes en sucursal hoy'],
    ['Paquetes con estado no pagado',showCount(report.packages.unpaidStatus),'No pagado según archivo de paquetes'],
    ['Margen estimado por cohorte',money(report.profit.amount),'Solo paquetes recibidos con costo y comisión disponibles'],
    ['Paquetes sin margen calculado',showCount(report.profit.pending),'No incluye gastos fijos de sucursal']
  ]
  return <section className="panel" aria-busy={loading}>
    <div className="panel-heading">
      <div><h2>Cierre operativo diario</h2><p>Información de las importaciones disponibles. El cierre se revisa después de las 18:00 (Panamá).</p></div>
      <div className="summary-pills"><label>Fecha <input type="date" value={day} max={panamaDay()} onChange={e=>{if(e.target.value)setDay(e.target.value)}}/></label>
      <button className="small-action" onClick={onRefresh} disabled={loading}>{loading?'Consultando…':'Actualizar datos'}</button></div>
    </div>
    <div className="notice info" role="status"><strong>{loading?'Consultando fuentes':report.status}</strong><p>Consulta interna de solo lectura. No se confirma ningún traslado a Banesco con este panel.</p></div>
    {!loading&&<>
      <div className="table-wrap"><table><thead><tr><th>Fuente</th><th>Última fecha registrada</th><th>Registros del día</th><th>Estado</th></tr></thead><tbody>
      {Object.entries(report.sources).map(([key,v])=><tr key={key}><td>{sourceLabels[key]}</td><td>{v.last||'Sin registro'}</td><td>{v.status==='ERROR DE CONSULTA'?'—':v.count}</td><td><span className={'status '+(v.status==='REGISTRADO'?'ok':'review')}>{v.status}</span></td></tr>)}
      <tr><td>Banesco · abonos verificados</td><td>Sin conexión automática</td><td>—</td><td><span className="status review">PENDIENTE</span></td></tr>
      </tbody></table></div>
      <div className="audit-grid">{items.map(([label,value,detail])=><article className="audit-card" key={label}><span>{label}</span><strong>{value}</strong><small>{detail}</small></article>)}</div>
      <h3>Acciones de revisión</h3>
      {report.issues.length?<ul>{report.issues.map(issue=><li key={issue}>{issue}</li>)}</ul>:<p>No se detectaron diferencias en los datos disponibles del día; la conciliación bancaria sigue pendiente.</p>}
    </>}
  </section>
}
