// Audit only: never edit tariffs, invoices, packages or payments.
const str = v => typeof v === 'string' && v.trim() !== ''
const int = v => Number.isSafeInteger(v) && v >= 0
const date = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0,10)===v
const pending = reason => ({status:'SIN VERIFICAR',expectedCents:null,differenceCents:null,reason})
export function auditTariff(input, rules) {
  if(!input || !['provider','customer'].includes(input.role) ||
      !str(input.branch) || !str(input.zone) || !str(input.service) ||
      !str(input.unit) || !str(input.accountKey) || !date(input.basisDate) ||
      input.basisVerified!==true || input.measureVerified!==true ||
      !int(input.measureMilli) || !int(input.chargedCents) ||
      input.extrasVerified!==true || !int(input.extraCents))
    return pending('Falta evidencia de fecha, medida, modalidad, cargo o recargos.')
  const candidates = rules.filter(r => r.verified===true && str(r.evidence) &&
      ['provider','customer'].includes(r.role) && r.role===input.role &&
      r.branch===input.branch && r.zone===input.zone && r.service===input.service &&
      r.unit===input.unit && r.accountKey===input.accountKey &&
      date(r.validFrom) && (r.validUntil===null || date(r.validUntil)) &&
      r.validFrom<=input.basisDate && (r.validUntil===null || r.validUntil>=input.basisDate))
  if(candidates.length!==1) return pending(candidates.length?'Tarifas vigentes en conflicto.':'Sin tarifa aplicable documentada.')
  const r=candidates[0]
  if(!int(r.rateCents)||!int(r.minimumMilli)||!int(r.fixedCents)||
     !['exact','ceil_unit'].includes(r.rounding) || r.moneyRounding!=='half_up')
    return pending('Reglas de cálculo de tarifa no verificadas.')
  let billable=BigInt(Math.max(input.measureMilli,r.minimumMilli))
  if(r.rounding==='ceil_unit') billable=((billable+999n)/1000n)*1000n
  const expected=(billable*BigInt(r.rateCents)+500n)/1000n+BigInt(r.fixedCents)+BigInt(input.extraCents)
  if(expected>BigInt(Number.MAX_SAFE_INTEGER)) return pending('Importe fuera de rango.')
  const expectedCents=Number(expected), differenceCents=input.chargedCents-expectedCents
  return {status:differenceCents>0?'COBRO DE MÁS':differenceCents<0?'COBRO DE MENOS':'CUADRA',expectedCents,differenceCents,evidence:r.evidence}
}
export function moneyCents(value){
  if(value===null||value===undefined||value===''||!/^\d+(\.\d{1,2})?$/.test(String(value)))return null
  const [whole,decimal='']=String(value).split('.')
  const n=Number(whole)*100+Number(decimal.padEnd(2,'0'))
  return int(n)?n:null
}
// Reference screen: the invoice's measured quantity is not a verified contractual billable quantity.
// Air origin is absent from the existing view; explicitly show the Miami scenario, never a finding.
export function providerReference(row){
  const kind=String(row?.invoice_service_type??'').toLowerCase(), unit=String(row?.invoice_unit??'').toLowerCase()
  const ref=kind==='aereo'&&unit==='lb'?[185,'Miami aéreo (si corresponde)']:kind==='colombia'&&unit==='lb'?[700,'Colombia']:kind==='maritimo'&&unit==='ft3'?[775,'Marítimo']:null
  const measure=String(row?.invoice_measure??''), cost=moneyCents(row?.provider_subtotal)
  if(!ref||cost===null||!/^\d+(\.\d{1,3})?$/.test(measure))return null
  const [whole,decimal='']=measure.split('.')
  const milli=BigInt(whole)*1000n+BigInt(decimal.padEnd(3,'0'))
  if(milli<=0n)return null
  const expected=(milli*BigInt(ref[0])+500n)/1000n
  if(expected>BigInt(Number.MAX_SAFE_INTEGER))return null
  const referenceCents=Number(expected), differenceCents=cost-referenceCents
  return {rateCents:ref[0],label:ref[1],referenceCents,differenceCents,status:differenceCents>0?'SUPERIOR A REFERENCIA':differenceCents<0?'INFERIOR A REFERENCIA':'COINCIDE CON REFERENCIA',confirmed:false}
}
const evidenceKey=(r,role)=>JSON.stringify([String(r.invoice_number??''),String(r.line_number??''),String(r.package_id??''),role])
export const snapshotFields=['invoice_date','invoice_tracking','package_tracking','invoice_measure','invoice_unit','weight_lb','cubic_ft','provider_subtotal','customer_value']
export function trackingAudit(rows, payments, profits, evidence=[]) {
  const group=(items,key)=>{const map=new Map();for(const r of items){if(r[key]==null||r[key]==='')continue;const k=String(r[key]);map.set(k,[...(map.get(k)||[]),r])}return map}
  const lines=group(rows,'package_id'), pmt=group(payments,'package_id'), profit=group(profits,'package_id')
  const tracked=group(rows,'invoice_tracking')
  const evidenceMap=new Map()
  for(const e of evidence){const k=evidenceKey(e,e.role);evidenceMap.set(k,[...(evidenceMap.get(k)||[]),e])}
  const compare=(row,role,observed,repeat,exact)=>{
    const fallback=()=>pending(role==='provider'?'Tarifa convenida de Alvin pendiente de evidencia.':'Tarifa histórica por cliente, origen y modalidad pendiente de evidencia.')
    if(repeat||!exact||observed===null)return pending('Tracking o cargo no verificado.')
    const found=evidenceMap.get(evidenceKey(row,role))||[]
    if(found.length!==1)return fallback()
    const e=found[0]
    if(e.verified!==true||e.input?.role!==role||e.input?.branch!=='Santiago'||!Array.isArray(e.rules)||e.input.chargedCents!==observed||
       !e.snapshot||snapshotFields.some(k=>!(k in e.snapshot)||String(e.snapshot[k]??'')!==String(row[k]??'')))return pending('La evidencia no corresponde al estado actual de la línea.')
    return auditTariff(e.input,e.rules)
  }
  return rows.map(row=>{
    const k=String(row.package_id??''), p=pmt.get(k)||[], f=profit.get(k)||[], l=lines.get(k)||[]
    const repeat=(tracked.get(String(row.invoice_tracking??''))||[]).length>1 || l.length>1
    const exact=!!k&&l.length===1&&str(row.invoice_tracking)&&str(row.package_tracking)&&row.invoice_tracking.trim().toUpperCase()===row.package_tracking.trim().toUpperCase()&&row.package_audit_status==='CUADRA'
    const cost=moneyCents(row.provider_subtotal), charged=moneyCents(row.customer_value)
    // Margin here is only an observed gross difference, not a verified tariff, cash or net profit.
    const gross=exact&&!repeat&&cost!==null&&charged!==null?charged-cost:null
    return {row,repeat,exact,cost,charged,gross,providerReference:providerReference(row),
      paymentStatus:p.length===1?p[0].payment_audit_status:'SIN VERIFICAR',
      profitStatus:f.length===1?f[0].profit_status:'SIN VERIFICAR',
      providerCheck:compare(row,'provider',cost,repeat,exact),
      customerCheck:compare(row,'customer',charged,repeat,exact)}
  })
}
