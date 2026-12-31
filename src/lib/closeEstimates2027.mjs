export const validCents = n => Number.isSafeInteger(n) && n >= 0
export function netPayment(gross, method, day, rates) {
  if (!validCents(gross)) return null
  if (gross === 0) return 0
  const rate = rates.filter(r => r.payment_method === method && r.effective_from <= day).sort((a,b)=>b.effective_from.localeCompare(a.effective_from))[0]
  if (!rate || rate.base_rate_percent == null || rate.tax_on_commission_percent == null) return null
  const base = Number(rate.base_rate_percent), tax = Number(rate.tax_on_commission_percent)
  if (!Number.isFinite(base) || !Number.isFinite(tax) || base < 0 || tax < 0) return null
  const deduction = Math.round(gross * base / 100 * (1 + tax / 100))
  return deduction <= gross ? gross - deduction : null
}
const value = n => validCents(n) ? n : null
const subtotal = values => values.some(v=>v!==null) ? values.reduce((s,v)=>s+(v??0),0) : null
export function estimateClose(close, rates) {
  if (!close) return null
  const yappy=netPayment(close.yappy_cents,'Yappy',close.closing_day,rates)
  const cash=value(close.cash_to_deposit_cents), ach=value(close.ach_cents)
  const credit=netPayment(close.credit_cents,'Tarjeta de Crédito',close.closing_day,rates)
  const clave=netPayment(close.clave_cents,'Tarjeta Clave',close.closing_day,rates)
  const cardGross=value(close.card_cents)
  const breakdownComplete=credit!==null && clave!==null && (cardGross===null || close.credit_cents+close.clave_cents===cardGross)
  return {yappy,cash,ach,credit,clave,stephany:subtotal([yappy,cash,ach]),david:subtotal([credit,clave]),stephanyComplete:[yappy,cash,ach].every(v=>v!==null),davidComplete:breakdownComplete,cardGross}
}
