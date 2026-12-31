// PSC: read-only operational snapshot. All amounts use integer cents.
// A row in an imported view is evidence of an import, not proof of bank settlement.
import { cents } from './treasury2027.mjs'

export function dateOnly(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}(?:$|T| )/.test(value)) return null
  const day = value.slice(0,10)
  const parsed = new Date(day + 'T00:00:00Z')
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0,10) === day ? day : null
}
export function panamaDay(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA',{timeZone:'America/Panama',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now)
  const part = t => parts.find(p=>p.type===t)?.value
  return part('year')+'-'+part('month')+'-'+part('day')
}
export function panamaHour(now = new Date()) {
  return Number(new Intl.DateTimeFormat('en-GB',{timeZone:'America/Panama',hour:'2-digit',hourCycle:'h23'}).format(now))
}
const validRows = rows => Array.isArray(rows) ? rows.filter(r=>r&&typeof r==='object') : []
function signedCents(value) {
  if (value===null || value===undefined || value==='') return null
  const s = String(value).trim()
  const n = cents(s.startsWith('-')?s.slice(1):s)
  return n===null ? null : (s.startsWith('-')?-n:n)
}
function total(rows, field, signed=false) {
  if (!rows.length) return null
  let sum=0
  for (const row of rows) {
    const n=(signed?signedCents:cents)(row[field])
    if (n===null || !Number.isSafeInteger(sum+n)) return null
    sum+=n
  }
  return sum
}
function matching(rows, key, day) { return validRows(rows).filter(r=>dateOnly(r[key])===day) }
function latest(rows, key) {
  return validRows(rows).map(r=>dateOnly(r[key])).filter(Boolean).sort().at(-1) ?? null
}
function duplicate(rows,key) {
  const keys=rows.map(key)
  return keys.some(k=>!k)||new Set(keys).size!==keys.length
}
const source=(rows,key,day,ok=true)=> {
  const last=latest(rows,key), count=matching(rows,key,day).length
  return {last,count,status:!ok?'ERROR DE CONSULTA':count?'REGISTRADO':last&&last<day?'DESACTUALIZADO':'SIN REGISTRO'}
}
const lineIdentity=r=>r.invoice_number&&r.line_number!=null ? String(r.invoice_number)+'|'+r.line_number : null

export function buildDailyClose({day, now=new Date(), cash=[], yappy=[], alvin=[], payments=[], profitability=[], errors={}}) {
  if(!dateOnly(day)||day!==dateOnly(day)) throw new Error('Fecha inválida')
  const today=panamaDay(now)
  const future=day>today
  const beforeClose=day===today&&panamaHour(now)<18
  const cashSource=source(cash,'closing_date',day,!errors.cash)
  const yappySource=source(yappy,'day',day,!errors.yappy)
  const alvinSource=source(alvin,'invoice_date',day,!errors.alvin)
  const packageSource=source(payments,'received_branch_date',day,!errors.payments)
  const profitSource=source(profitability,'received_branch_date',day,!errors.profitability)
  const cashRows=matching(cash,'closing_date',day)
  const yappyRows=matching(yappy,'day',day)
  const alvinRows=matching(alvin,'invoice_date',day)
  const packageRows=matching(payments,'received_branch_date',day)
  const profitRows=matching(profitability,'received_branch_date',day)
  const cashUnique=cashRows.length===1&&!errors.cash
  const yappyUnique=yappyRows.length===1&&!errors.yappy
  const alvinUnique=alvinRows.length>0&&!errors.alvin&&!duplicate(alvinRows,lineIdentity)
  const packagesUnique=packageRows.length>0&&!errors.payments&&!duplicate(packageRows,r=>r.package_id)
  const profitUnique=profitRows.length>0&&!errors.profitability&&!duplicate(profitRows,r=>r.package_id)
  const calculated=profitUnique?profitRows.filter(r=>r.profit_status==='CALCULADA'):[]
  const fees=total(calculated,'payment_commission')
  const revenue=total(calculated,'customer_revenue')
  const cost=total(calculated,'provider_cost')
  const reportedProfit=total(calculated,'estimated_profit',true)
  const computedProfit=[fees,revenue,cost].includes(null)?null:revenue-cost-fees
  const issues=[]
  if(future) issues.push('Fecha futura: todavía no puede existir cierre.')
  else if(beforeClose) issues.push('La sucursal aún está en horario laboral (hasta las 18:00, Panamá).')
  if(!cashUnique) issues.push(cashRows.length>1?'Más de un cierre para el mismo día: verificar duplicados.':'Cierre de caja no comprobado en la base.')
  else if(cashRows[0].audit_status!=='CUADRA') issues.push('El cierre de efectivo presenta diferencias.')
  if(!yappyUnique) issues.push('Reporte Yappy PSC no comprobado o duplicado.')
  else if(yappyRows[0].audit_status!=='CUADRA') issues.push('Diferencia entre Yappy interno y reporte oficial.')
  if(alvinRows.length&&!alvinUnique) issues.push('Facturas de Alvin con líneas duplicadas o incompletas; no sumar.')
  if(alvinUnique&&alvinRows.some(r=>r.package_audit_status!=='CUADRA')) issues.push('Alvin: hay líneas con diferencias o tracking no localizado.')
  if(packageRows.length&&!packagesUnique) issues.push('Paquetes con identificador faltante o duplicado; no sumar.')
  if(packagesUnique&&packageRows.some(r=>r.payment_audit_status!=='COBRO ENCONTRADO')) issues.push('Hay paquetes recibidos cuyo cobro requiere revisión.')
  if(profitRows.length&&!profitUnique) issues.push('Rentabilidad con paquetes duplicados o identificadores faltantes.')
  if(calculated.length&&computedProfit!==null&&reportedProfit!==computedProfit) issues.push('La utilidad reportada no coincide con los componentes; revisar redondeos y asignaciones.')
  if(calculated.length&&computedProfit===null) issues.push('Faltan comisiones, costos o valores; utilidad no comprobada.')
  // This deliberately cannot authorize a bank transfer. Those require independent settlement evidence.
  return {
    day, future, beforeClose, sources:{cash:cashSource,yappy:yappySource,alvin:alvinSource,packages:packageSource,profit:profitSource},
    cash:{collected:cashUnique?total(cashRows,'reported_cash_collected'):null,expectedDeposit:cashUnique?total(cashRows,'cash_to_deposit'):null,closingFloat:cashUnique?total(cashRows,'closing_float'):null,balanced:cashUnique?cashRows[0].audit_status==='CUADRA':null},
    yappy:{internal:yappyUnique?total(yappyRows,'internal_total'):null,reported:yappyUnique?total(yappyRows,'bank_total'):null,difference:yappyUnique?total(yappyRows,'amount_difference',true):null,balanced:yappyUnique?yappyRows[0].audit_status==='CUADRA':null},
    alvin:{lines:alvinUnique?alvinRows.length:null,exceptions:alvinUnique?alvinRows.filter(r=>r.package_audit_status!=='CUADRA').length:null,cost:alvinUnique?total(alvinRows,'provider_subtotal'):null},
    packages:{count:packagesUnique?packageRows.length:null,requiringReview:packagesUnique?packageRows.filter(r=>r.payment_audit_status!=='COBRO ENCONTRADO').length:null,unpaidStatus:packagesUnique?packageRows.filter(r=>String(r.payment_status).trim().toLowerCase()==='no pagado').length:null},
    profit:{calculated:profitUnique?calculated.length:null,pending:profitUnique?profitRows.length-calculated.length:null,revenue,cost,fees,amount:computedProfit!==null&&computedProfit===reportedProfit?computedProfit:null},
    issues, bankTransferVerified:false,
    status:future?'FECHA FUTURA':beforeClose?'ANTES DEL CIERRE':!cashUnique?'CIERRE NO VERIFICADO':issues.length?'REQUIERE REVISIÓN':'CIERRE INTERNO REGISTRADO · BANCO PENDIENTE'
  }
}
