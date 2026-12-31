import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, CheckCircle2, FileUp, LogOut, PackageCheck, ReceiptText, WalletCards } from 'lucide-react'
import * as XLSX from 'xlsx'
import * as pdfjsLib from 'pdfjs-dist'
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { supabase } from './lib/supabase'
import Treasury2027 from './Treasury2027'
import DailyClose2027 from './DailyClose2027'
import TransferChecklist2027 from './TransferChecklist2027'
import TariffAudit2027 from './TariffAudit2027'
import MobileToday2027 from './MobileToday2027'

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorker

const PSC_LOGO = `${import.meta.env.BASE_URL}psc-logo.svg`

const normalizeTracking = (value='') =>
  String(value).toUpperCase().replace(/[^A-Z0-9]/g, '')

const toNumber = (value) => {
  if (typeof value === 'number') return value
  if (value === null || value === undefined || value === '') return 0
  const clean = String(value).replace(/[^0-9.-]/g, '')
  const n = Number(clean)
  return Number.isFinite(n) ? n : 0
}

const excelDate = (value) => {
  if (!value) return null
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0,10)
  }
  if (typeof value === 'number') {
    const parsed = XLSX.SSF.parse_date_code(value)
    if (!parsed) return null
    return `${parsed.y}-${String(parsed.m).padStart(2,'0')}-${String(parsed.d).padStart(2,'0')}`
  }
  const raw = String(value).trim()
  const m = raw.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{2,4})/)
  if (m) {
    const a = Number(m[1])
    const b = Number(m[2])
    const year = m[3].length === 2 ? `20${m[3]}` : m[3]

    let day
    let month

    if (a > 12 && b <= 12) {
      day = a
      month = b
    } else if (b > 12 && a <= 12) {
      month = a
      day = b
    } else {
      day = a
      month = b
    }

    return `${year}-${String(month).padStart(2,'0')}-${String(day).padStart(2,'0')}`
  }
  const d = new Date(raw)
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0,10)
}

const packageExcelDate = (value) => {
  if (!value) return null
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0,10)
  }
  if (typeof value === 'number') {
    const parsed = XLSX.SSF.parse_date_code(value)
    if (!parsed) return null
    return `${parsed.y}-${String(parsed.m).padStart(2,'0')}-${String(parsed.d).padStart(2,'0')}`
  }
  const raw = String(value).trim()
  const m = raw.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{2,4})/)
  if (!m) return excelDate(value)
  const month = Number(m[1])
  const day = Number(m[2])
  const year = m[3].length === 2 ? `20${m[3]}` : m[3]
  if (month < 1 || month > 12 || day < 1 || day > 31) return null
  return `${year}-${String(month).padStart(2,'0')}-${String(day).padStart(2,'0')}`
}

const excelDateTime = (value) => {
  if (!value) return null
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const y=value.getFullYear(), m=String(value.getMonth()+1).padStart(2,'0'), d=String(value.getDate()).padStart(2,'0')
    const hh=String(value.getHours()).padStart(2,'0'), mm=String(value.getMinutes()).padStart(2,'0'), ss=String(value.getSeconds()).padStart(2,'0')
    return `${y}-${m}-${d}T${hh}:${mm}:${ss}`
  }
  if (typeof value === 'number') {
    const parsed = XLSX.SSF.parse_date_code(value)
    if (!parsed) return null
    return `${parsed.y}-${String(parsed.m).padStart(2,'0')}-${String(parsed.d).padStart(2,'0')}T${String(parsed.H||0).padStart(2,'0')}:${String(parsed.M||0).padStart(2,'0')}:${String(Math.floor(parsed.S||0)).padStart(2,'0')}`
  }
  const date = excelDate(value)
  const time = String(value).match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/)
  return date ? `${date}T${time ? time[1].padStart(2,'0')+':'+time[2]+':'+(time[3]||'00') : '00:00:00'}` : null
}

const canonicalService = (value='') => {
  const v = String(value).trim().toLowerCase()
  if (v.includes('mar')) return 'maritimo'
  if (v.includes('colom')) return 'colombia'
  if (v.includes('aé') || v.includes('ae') || v.includes('aer')) return 'aereo'
  return 'otro'
}

const safeName = (name) => name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-zA-Z0-9._-]/g,'_')

async function fileHash(file) {
  const buf = await file.arrayBuffer()
  const hash = await crypto.subtle.digest('SHA-256', buf)
  return [...new Uint8Array(hash)].map(b => b.toString(16).padStart(2,'0')).join('')
}

async function uploadOriginal(file, folder) {
  const path = `${folder}/${new Date().toISOString().slice(0,7)}/${Date.now()}-${safeName(file.name)}`
  const { error } = await supabase.storage.from('psc-imports').upload(path, file, { upsert: false })
  if (error) throw error
  return path
}

async function createBatch({ sourceType, file, hash, rowCount, notes }) {
  const { data: existing } = await supabase
    .from('import_batches')
    .select('id')
    .eq('file_hash', hash)
    .eq('source_type', sourceType)
    .maybeSingle()

  if (existing) throw new Error('Este archivo ya fue cargado anteriormente.')

  const { data, error } = await supabase
    .from('import_batches')
    .insert({
      source_type: sourceType,
      file_name: file.name,
      file_hash: hash,
      row_count: rowCount,
      status: 'procesando',
      notes,
    })
    .select('id')
    .single()

  if (error) throw error
  return data.id
}

async function finishBatch(batchId) {
  const { error } = await supabase.from('import_batches').update({ status:'procesado' }).eq('id', batchId)
  if (error) throw error
}

async function cleanupBatch(batchId) {
  if (!batchId) return
  await supabase.from('import_batches').delete().eq('id', batchId)
}

async function insertChunks(table, rows, chunkSize=300) {
  for (let i=0; i<rows.length; i+=chunkSize) {
    const { error } = await supabase.from(table).insert(rows.slice(i, i+chunkSize))
    if (error) throw error
  }
}


function groupByY(items, tolerance=2.4) {
  const groups = []
  const sorted = [...items].sort((a,b) => b.y-a.y || a.x-b.x)
  for (const item of sorted) {
    let group = groups.find(g => Math.abs(g.y-item.y) <= tolerance)
    if (!group) {
      group = { y:item.y, items:[] }
      groups.push(group)
    }
    group.items.push(item)
    group.y = group.items.reduce((s,v)=>s+v.y,0)/group.items.length
  }
  return groups.sort((a,b)=>b.y-a.y).map(g => ({
    y:g.y,
    items:g.items.sort((a,b)=>a.x-b.x),
    text:g.items.sort((a,b)=>a.x-b.x).map(v=>v.str).join(' ').trim(),
  }))
}

function cleanInvoiceTracking(raw, serviceType) {
  let value = String(raw || '').trim()
  if (serviceType === 'maritimo') value = value.replace(/\s+\d+(?:\.\d+)?\s*CFT\b.*$/i,'').trim()
  if (serviceType === 'colombia') value = value.replace(/\s+COLOMBIA\b.*$/i,'').trim()

  // Algunos PDFs del portal imprimen el nombre del cliente dentro de la misma
  // columna del tracking. Si después del primer bloque aparece texto alfabético,
  // conservamos solo el código de tracking.
  const parts = value.split(/\s+/).filter(Boolean)
  if (parts.length > 1 && /\d/.test(parts[0]) && /^[A-Za-zÁÉÍÓÚáéíóúÑñ]/.test(parts[1])) {
    value = parts[0]
  }
  return value
}

async function parseFreightInvoicePdf(blob) {
  const data = new Uint8Array(await blob.arrayBuffer())
  const pdf = await pdfjsLib.getDocument({ data }).promise
  const pages = []
  let inheritedService = 'aereo'

  for (let p=1; p<=pdf.numPages; p++) {
    const page = await pdf.getPage(p)
    const tc = await page.getTextContent()
    const items = tc.items
      .filter(i => i.str && String(i.str).trim())
      .map(i => ({ str:String(i.str).trim(), x:i.transform[4], y:i.transform[5] }))
    const lines = groupByY(items)
    pages.push({ items, lines })

    for (const line of lines) {
      const t=line.text.toLowerCase()
      if (t.includes('carga') && (t.includes('aérea') || t.includes('aerea'))) inheritedService='aereo'
      if (t.includes('carga') && (t.includes('marítima') || t.includes('maritima'))) inheritedService='maritimo'
      if (t.includes('carga') && t.includes('colombia')) inheritedService='colombia'
    }
  }

  const allText = pages.flatMap(p=>p.lines.map(l=>l.text)).join(' ')
  const invoiceNumber = allText.match(/FACTURA\s+DE\s+FLETE\s*#\s*([A-Z0-9]+)/i)?.[1]
  const invoiceDate = allText.match(/Fecha:\s*(\d{4}-\d{2}-\d{2})/i)?.[1]
  const branch = allText.match(/Sucursal:\s*([^|]+?)\s*\|/i)?.[1]?.trim() || 'Santiago'
  const status = allText.match(/Estado:\s*([^|]+?)(?:\s{2,}|Subtotal|#|$)/i)?.[1]?.trim() || null

  if (!invoiceNumber || !invoiceDate) throw new Error('No pude identificar número o fecha de la factura.')

  const parsedItems=[]
  let lastService='aereo'
  let invoiceTotalAmount=null
  let invoiceTotalMeasure=null
  let pendingBalance=0

  for (const page of pages) {
    const sections=[]
    for (const line of page.lines) {
      const t=line.text.toLowerCase()
      let service=null
      if (t.includes('carga') && (t.includes('aérea') || t.includes('aerea'))) service='aereo'
      else if (t.includes('carga') && (t.includes('marítima') || t.includes('maritima'))) service='maritimo'
      else if (t.includes('carga') && t.includes('colombia')) service='colombia'
      if (service) sections.push({y:line.y,service})
    }

    for (const line of page.lines) {
      if (line.text.includes('TOTAL:')) {
        const band=page.items.filter(i=>Math.abs(i.y-line.y)<8)
        const measureWord=band.find(i=>i.x>=430 && i.x<510 && /^\d+(?:\.\d+)?$/.test(i.str))
        const moneyWord=band.find(i=>i.x>=505 && /^\$?\d/.test(i.str))
        if (invoiceTotalMeasure===null && measureWord) invoiceTotalMeasure=toNumber(measureWord.str)
        if (invoiceTotalAmount===null && moneyWord) invoiceTotalAmount=toNumber(moneyWord.str)
      }
      if (line.text.toLowerCase().includes('saldo pendiente por cobrar')) {
        const band=page.items.filter(i=>Math.abs(i.y-line.y)<8)
        const money=band.filter(i=>i.x>=505 && /^\$?\d/.test(i.str)).at(-1)
        if (money) pendingBalance=toNumber(money.str)
      }
    }

    const anchors=page.items
      .filter(i=>i.x<70 && /^\d{1,4}$/.test(i.str))
      .sort((a,b)=>b.y-a.y)

    for (let idx=0; idx<anchors.length; idx++) {
      const a=anchors[idx]
      const prev=anchors[idx-1]
      const next=anchors[idx+1]
      const upper=prev ? (prev.y+a.y)/2 : a.y+15
      const lower=next ? (a.y+next.y)/2 : a.y-18
      const band=page.items.filter(i=>i.y<=upper && i.y>=lower)

      const subtotalWord=band.find(i=>i.x>=505 && /^\$\d/.test(i.str))
      const measureWord=band.find(i=>i.x>=430 && i.x<505 && /^\d+(?:\.\d+)?$/.test(i.str))
      if (!subtotalWord || !measureWord) continue

      const precedingSections=sections.filter(s=>s.y>a.y).sort((s1,s2)=>(s1.y-a.y)-(s2.y-a.y))
      if (precedingSections[0]) lastService=precedingSections[0].service

      const trackingGroups=groupByY(band.filter(i=>i.x>=75 && i.x<330),2.2)
        .map(g=>g.items.map(i=>i.str).join(' ').trim())
        .filter(Boolean)
      if (!trackingGroups.length) continue

      const client=groupByY(band.filter(i=>i.x>=330 && i.x<430),2.2)
        .map(g=>g.items.map(i=>i.str).join(' ').trim())
        .filter(Boolean).join(' ').trim()

      const primaryRaw=cleanInvoiceTracking(trackingGroups[0],lastService)
      const secondary=trackingGroups.slice(1)
        .map(t=>cleanInvoiceTracking(t,lastService))
        .filter(t=>t && normalizeTracking(t)!==normalizeTracking(primaryRaw))

      const measure=toNumber(measureWord.str)
      const subtotal=toNumber(subtotalWord.str)
      parsedItems.push({
        line_number:Number(a.str),
        tracking_raw:primaryRaw,
        tracking_normalized:normalizeTracking(primaryRaw),
        secondary_trackings:secondary,
        client_name:client,
        service_type:lastService,
        measure,
        unit:lastService==='maritimo'?'ft3':'lb',
        provider_subtotal:subtotal,
        inferred_provider_rate:measure ? Number((subtotal/measure).toFixed(4)) : null,
      })
    }
  }

  if (!parsedItems.length) {
    // Fallback para PDFs del Portal de Sucursal con columnas desplazadas.
    for (const page of pages) {
      const trackingHeader = page.items.find(i => /^tracking$/i.test(i.str))
      const clientHeader = page.items.find(i => /^cliente$/i.test(i.str))
      const measureHeader = page.items.find(i => /^(medida|peso|peso\s*\/\s*vol)$/i.test(i.str))
      const amountHeader = page.items.find(i => /^(subtotal(?:\s*\(\$\))?|importe|costo)$/i.test(i.str))
      if (!trackingHeader || !clientHeader || !measureHeader || !amountHeader) continue

      const trackingX = trackingHeader.x
      const clientX = clientHeader.x
      const measureX = measureHeader.x
      const amountX = amountHeader.x

      const anchors = page.items
        .filter(i => i.x < trackingX && /^\d{1,4}$/.test(i.str))
        .sort((a,b)=>b.y-a.y)

      for (let idx=0; idx<anchors.length; idx++) {
        const a=anchors[idx]
        const prev=anchors[idx-1]
        const next=anchors[idx+1]
        const upper=prev ? (prev.y+a.y)/2 : a.y+16
        const lower=next ? (a.y+next.y)/2 : a.y-20
        const band=page.items.filter(i=>i.y<=upper && i.y>=lower)

        const measureWord = band
          .filter(i => i.x >= measureX-25 && i.x < amountX-5 && /^\d+(?:\.\d+)?$/.test(i.str))
          .sort((a,b)=>Math.abs(a.x-measureX)-Math.abs(b.x-measureX))[0]

        const subtotalWord = band
          .filter(i => i.x >= amountX-35 && /^\$?\d+(?:\.\d+)?$/.test(i.str))
          .sort((a,b)=>Math.abs(a.x-amountX)-Math.abs(b.x-amountX))[0]

        if (!measureWord || !subtotalWord) continue

        const trackingGroups=groupByY(
          band.filter(i=>i.x>=trackingX-10 && i.x<clientX-10),2.2
        ).map(g=>g.items.map(i=>i.str).join(' ').trim()).filter(Boolean)

        if (!trackingGroups.length) continue

        const client=groupByY(
          band.filter(i=>i.x>=clientX-10 && i.x<measureX-10),2.2
        ).map(g=>g.items.map(i=>i.str).join(' ').trim()).filter(Boolean).join(' ').trim()

        // Conserva el tipo de servicio detectado por el documento.
        const service = lastService || inheritedService || 'aereo'
        const primaryRaw=cleanInvoiceTracking(trackingGroups[0],service)
        if (!primaryRaw) continue

        const secondary=trackingGroups.slice(1)
          .map(t=>cleanInvoiceTracking(t,service))
          .filter(t=>t && normalizeTracking(t)!==normalizeTracking(primaryRaw))

        const measure=toNumber(measureWord.str)
        const subtotal=toNumber(subtotalWord.str)
        if (!(measure>0) || !(subtotal>=0)) continue

        parsedItems.push({
          line_number:Number(a.str),
          tracking_raw:primaryRaw,
          tracking_normalized:normalizeTracking(primaryRaw),
          secondary_trackings:secondary,
          client_name:client,
          service_type:service,
          measure,
          unit:service==='maritimo'?'ft3':'lb',
          provider_subtotal:subtotal,
          inferred_provider_rate:measure ? Number((subtotal/measure).toFixed(4)) : null,
        })
      }
    }
  }

  if (!parsedItems.length) throw new Error('No pude leer las líneas de esta factura. Requiere revisión manual del formato PDF.')

  return {
    invoice_number:invoiceNumber,
    invoice_date:invoiceDate,
    branch,
    status,
    total_measure:invoiceTotalMeasure ?? parsedItems.reduce((s,r)=>s+r.measure,0),
    total_amount:invoiceTotalAmount ?? parsedItems.reduce((s,r)=>s+r.provider_subtotal,0),
    pending_balance:pendingBalance,
    items:parsedItems,
  }
}

async function saveParsedInvoice(parsed, batchId, sourceFile) {
  const { data: invoice, error: invoiceError } = await supabase
    .from('freight_invoices')
    .upsert({
      invoice_number:parsed.invoice_number,
      invoice_date:parsed.invoice_date,
      branch:parsed.branch || 'Santiago',
      status:parsed.status,
      total_measure:parsed.total_measure,
      total_amount:parsed.total_amount,
      pending_balance:parsed.pending_balance || 0,
      import_batch_id:batchId,
      source_file:sourceFile,
    }, { onConflict:'invoice_number' })
    .select('id')
    .single()
  if (invoiceError) throw invoiceError

  const rows=parsed.items.map(r=>({
    invoice_id:invoice.id,
    line_number:r.line_number,
    tracking_raw:r.tracking_raw,
    tracking_normalized:r.tracking_normalized,
    client_name:r.client_name,
    service_type:r.service_type,
    measure:r.measure,
    unit:r.unit,
    provider_subtotal:r.provider_subtotal,
    inferred_provider_rate:r.inferred_provider_rate,
  }))
  const { data: savedItems, error:itemError } = await supabase
    .from('freight_invoice_items')
    .upsert(rows,{onConflict:'invoice_id,tracking_raw,line_number'})
    .select('id,line_number')
  if (itemError) throw itemError

  const idByLine=new Map((savedItems||[]).map(r=>[r.line_number,r.id]))
  const secondaryRows=[]
  for (const item of parsed.items) {
    const freightItemId=idByLine.get(item.line_number)
    if (!freightItemId) continue
    for (const tr of item.secondary_trackings||[]) {
      secondaryRows.push({
        freight_item_id:freightItemId,
        tracking_raw:tr,
        tracking_normalized:normalizeTracking(tr),
        is_primary:false,
      })
    }
  }
  if (secondaryRows.length) {
    const { error }=await supabase.from('freight_item_trackings')
      .upsert(secondaryRows,{onConflict:'freight_item_id,tracking_normalized'})
    if (error) throw error
  }

  const { error:batchError }=await supabase.from('import_batches')
    .update({status:'procesado',row_count:parsed.items.length,notes:`Factura #${parsed.invoice_number} procesada automáticamente. Archivo: ${sourceFile}`})
    .eq('id',batchId)
  if (batchError) throw batchError

  return parsed.items.length
}

function extractStoredPath(notes='') {
  return String(notes).match(/PDF original almacenado en\s+(.+?\.pdf)/i)?.[1] || null
}

const recoveryUrl = new URL('?recuperar=1', window.location.origin + window.location.pathname).href
function Login({onLoggedIn,onRecovery,success=''}) {
 const [email,setEmail]=useState(''), [password,setPassword]=useState(''), [loading,setLoading]=useState(false), [error,setError]=useState('')
 async function handleSubmit(e) {
   e.preventDefault();setLoading(true);setError('')
   try {const {data,error}=await supabase.auth.signInWithPassword({email:email.trim(),password});if(error||!data.session){setError('No se pudo iniciar sesión. Verifica tu correo y contraseña.');return}onLoggedIn(data.session)}
   catch{setError('No se pudo conectar. Intenta nuevamente.')}finally{setLoading(false)}
 }
 return <div className="login-page"><form className="login-card" onSubmit={handleSubmit}><img className="psc-logo login-logo" src={PSC_LOGO} alt="Panamá Shipping Co."/><h1>Control Santiago</h1><p>Acceso privado de administración.</p><label>Correo</label><input type="email" autoComplete="username" value={email} onChange={e=>setEmail(e.target.value)} required/><label>Contraseña</label><input type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} required/>{error&&<div className="error-box">{error}</div>}{success&&<div className="notice success" role="status">{success}</div>}<button className="primary-button" disabled={loading}>{loading?'Ingresando…':'Ingresar'}</button><button className="link-button" type="button" disabled={loading} onClick={onRecovery}>¿Olvidaste la contraseña?</button></form></div>
}
function ResetPassword({session,onVerified,onComplete}) {
 const [email,setEmail]=useState(''),[link,setLink]=useState(''),[sent,setSent]=useState(false),[password,setPassword]=useState(''),[confirmation,setConfirmation]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('')
 const back=()=>window.location.replace(window.location.pathname)
 async function request(e){
  e.preventDefault();setError('');setMessage('');setLink('');setBusy(true)
  try{const {error}=await supabase.auth.resetPasswordForEmail(email.trim(),{redirectTo:recoveryUrl});if(error){setError('No se pudo solicitar el correo. Espera un momento y vuelve a intentar.');return}setSent(true);setMessage('En el correo más reciente, mantén presionado el botón Reset password y selecciona Copiar enlace. Pégalo aquí sin abrirlo.')}
  catch{setError('No se pudo conectar. Intenta nuevamente.')}finally{setBusy(false)}
 }
 async function verify(e){
  e.preventDefault();setError('');setMessage('');setBusy(true)
  try{
   let url
   try{url=new URL(link.trim())}catch{setError('Pega el enlace completo copiado del botón Reset password del correo.');return}
   const origin=new URL(import.meta.env.VITE_SUPABASE_URL).origin
   if(url.origin!==origin||url.pathname!=='/auth/v1/verify'||url.searchParams.get('type')!=='recovery'||!url.searchParams.get('token')){setError('Este enlace no corresponde a la recuperación de PSC. Copia el enlace original del correo.');return}
   const {data,error}=await supabase.auth.verifyOtp({token_hash:url.searchParams.get('token'),type:'recovery'})
   if(error||!data.session){setError('No se pudo verificar el enlace. Solicita un correo nuevo y copia el enlace sin abrirlo.');return}
   setLink('');onVerified(data.session)
  }catch{setError('No se pudo verificar el enlace. Intenta nuevamente.')}finally{setBusy(false)}
 }
 async function submit(e) {
  e.preventDefault();setError('')
  if(password.length<12){setError('Utiliza al menos 12 caracteres.');return}
  if(password!==confirmation){setError('Las contraseñas no coinciden.');return}
  setBusy(true)
  try{
   const {error}=await supabase.auth.updateUser({password})
   if(error){setError('No se pudo actualizar la contraseña. Vuelve a solicitar la recuperación si tu sesión expiró.');return}
   await supabase.auth.signOut({scope:'local'});onComplete()
  }catch{setError('No se pudo conectar. Intenta nuevamente.')}finally{setBusy(false)}
 }
 return <div className="login-page"><form className="login-card" onSubmit={session?submit:sent?verify:request}><img className="psc-logo login-logo" src={PSC_LOGO} alt="Panamá Shipping Co."/><h1>{session?'Establecer contraseña':'Recuperar acceso'}</h1>{session?<><p>Elige una contraseña nueva exclusivamente para PSC.</p><label>Nueva contraseña</label><input type="password" autoComplete="new-password" minLength={12} value={password} onChange={e=>setPassword(e.target.value)} required/><label>Confirmar contraseña</label><input type="password" autoComplete="new-password" minLength={12} value={confirmation} onChange={e=>setConfirmation(e.target.value)} required/></>:sent?<><p>En tu correo, mantén presionado Reset password, copia el enlace sin abrirlo y pégalo en este campo privado.</p><label>Enlace privado de recuperación</label><input type="password" autoComplete="off" value={link} onChange={e=>setLink(e.target.value)} required/></>:<><p>Solicita un correo seguro para recuperar tu cuenta.</p><label>Correo</label><input type="email" autoComplete="username" value={email} onChange={e=>setEmail(e.target.value)} required/></>}{error&&<div className="error-box" role="alert">{error}</div>}{message&&!session&&<div className="notice success" role="status">{message}</div>}<button className="primary-button" disabled={busy}>{busy?'Procesando…':session?'Guardar nueva contraseña':sent?'Verificar enlace':'Enviar correo'}</button>{!session&&<button type="button" className="link-button" disabled={busy} onClick={()=>{setSent(!sent);setLink('');setError('');setMessage('')}}>{sent?'Solicitar otro correo':'Ya tengo el correo de recuperación'}</button>}<button type="button" className="link-button" disabled={busy} onClick={back}>Volver a ingresar</button></form></div>
}

function Dashboard({ session }) {
  const [profile, setProfile] = useState(null)
  const [users, setUsers] = useState([])
  const [section, setSection] = useState(()=>window.matchMedia('(max-width: 760px)').matches?'hoy':'resumen')
  const [counts, setCounts] = useState({ invoices: 0, invoiceFiles: 0, invoicePending: 0, packages: 0, transactions: 0, closings: 0 })
  const [invoiceChecks, setInvoiceChecks] = useState([])
  const [reconciliation, setReconciliation] = useState([])
  const [cashChecks, setCashChecks] = useState([])
  const [dailySourceErrors, setDailySourceErrors] = useState({})
  const [dailyLoading, setDailyLoading] = useState(true)
  const [paymentChecks, setPaymentChecks] = useState([])
  const [alvinErrors, setAlvinErrors] = useState([])
  const [profitability, setProfitability] = useState([])
  const [monthlyProfitability, setMonthlyProfitability] = useState([])
  const [yappyDaily, setYappyDaily] = useState([])
  const [yappyMonthly, setYappyMonthly] = useState([])
  const [notice, setNotice] = useState(null)
  const [busy, setBusy] = useState(false)
  const [filterMonth, setFilterMonth] = useState('todos')
  const [filterStatus, setFilterStatus] = useState('todos')
  const [filterSearch, setFilterSearch] = useState('')
  const [paymentStatusFilter, setPaymentStatusFilter] = useState('todos')
  const [alvinErrorFilter, setAlvinErrorFilter] = useState('todos')
  const [auditFocus, setAuditFocus] = useState(null)
  const [differenceTab, setDifferenceTab] = useState('resumen')
  const packageInput = useRef(null)
  const transactionInput = useRef(null)
  const invoiceInput = useRef(null)
  const yappyInput = useRef(null)
  const email = session?.user?.email ?? ''

  async function refreshData() {
    setDailyLoading(true)
    try {
    const [
      { data: profileData },
      { count: invoices },
      { count: invoiceFiles },
      { count: invoicePending },
      { count: packages },
      { count: transactions },
      { count: closings },
      { data: invChecks },
      { data: recRows, error: recError },
      { data: cashRows, error: cashError },
      { data: paymentRows, error: paymentError },
      { data: alvinErrorRows },
      { data: profitRows, error: profitError },
      { data: monthlyProfitRows },
      { data: yappyDailyRows, error: yappyError },
      { data: yappyMonthlyRows },
    ] = await Promise.all([
      supabase.from('profiles').select('full_name, email, role, active').eq('id', session.user.id).maybeSingle(),
      supabase.from('freight_invoices').select('*', { count: 'exact', head: true }),
      supabase.from('import_batches').select('*', { count: 'exact', head: true }).eq('source_type','factura_alvin').like('file_name','%.pdf'),
      supabase.from('import_batches').select('*', { count: 'exact', head: true }).eq('source_type','factura_alvin').like('file_name','%.pdf').eq('status','procesando'),
      supabase.from('packages').select('*', { count: 'exact', head: true }),
      supabase.from('payment_transactions').select('*', { count: 'exact', head: true }),
      supabase.from('daily_cash_closings').select('*', { count: 'exact', head: true }),
      supabase.from('v_invoice_internal_check').select('*').order('invoice_date', { ascending: true }),
      fetchAllRows('v_invoice_package_reconciliation'),
      supabase.from('v_cash_closure_reconciliation').select('*').order('closing_date', { ascending: true }),
      fetchAllRows('v_package_payment_reconciliation'),
      supabase.from('v_alvin_audit_errors').select('*').limit(500),
      fetchAllRows('v_package_profitability'),
      supabase.from('v_monthly_profitability').select('*').order('month', { ascending: true }),
      supabase.from('v_yappy_daily_reconciliation').select('*').order('day', { ascending: true }),
      supabase.from('v_yappy_monthly_reconciliation').select('*').order('month', { ascending: true }),
    ])
    setProfile(profileData)
    setCounts({ invoices: invoices ?? 0, invoiceFiles: invoiceFiles ?? 0, invoicePending: invoicePending ?? 0, packages: packages ?? 0, transactions: transactions ?? 0, closings: closings ?? 0 })
    setInvoiceChecks(invChecks ?? [])
    setReconciliation(recRows ?? [])
    setCashChecks(cashRows ?? [])
    setPaymentChecks(paymentRows ?? [])
    setAlvinErrors(alvinErrorRows ?? [])
    setProfitability(profitRows ?? [])
    setMonthlyProfitability(monthlyProfitRows ?? [])
    setYappyDaily(yappyDailyRows ?? [])
    setYappyMonthly(yappyMonthlyRows ?? [])
    setDailySourceErrors({cash:!!cashError,yappy:!!yappyError,alvin:!!recError,payments:!!paymentError,profitability:!!profitError})
    const { data: userRows } = await supabase.from('profiles').select('id,full_name,email,role,active,created_at').order('created_at',{ascending:true})
    setUsers(userRows ?? [])
    } catch (err) {
      setDailySourceErrors({cash:true,yappy:true,alvin:true,payments:true,profitability:true})
      console.error('PSC: no fue posible actualizar los datos',err?.message)
    } finally { setDailyLoading(false) }
  }

  useEffect(() => { refreshData() }, [session.user.id])
  useEffect(()=>{if(profile&&profile.role!=='admin'&&section==='hoy')setSection('resumen')},[profile,section])

  const quickCards = useMemo(() => [
    { title: 'PDF de facturas', value: counts.invoiceFiles, icon: ReceiptText, sub: `${counts.invoices} procesadas · ${counts.invoicePending} pendientes`, target:'cargas' },
    { title: 'Paquetes', value: counts.packages, icon: PackageCheck, target:'diferencias', focus:'packages' },
    { title: 'Transacciones', value: counts.transactions, icon: WalletCards, target:'diferencias', focus:'payments' },
    { title: 'Cierres de efectivo', value: counts.closings, icon: CheckCircle2, target:'cierres' },
  ], [counts])

  const invoiceOk = invoiceChecks.filter(x => x.audit_status === 'CUADRA').length
  const invoiceReview = invoiceChecks.filter(x => x.audit_status === 'REVISAR').length
  const trackingOk = reconciliation.filter(x => x.package_audit_status === 'CUADRA').length
  const trackingMissing = reconciliation.filter(x => x.package_audit_status === 'NO ENCONTRADO EN ARCHIVO DE PAQUETES').length
  const trackingDiff = reconciliation.filter(x => String(x.package_audit_status || '').startsWith('DIFERENCIA')).length
  const cashOk = cashChecks.filter(x => x.audit_status === 'CUADRA').length
  const auditPaymentChecks = paymentChecks.filter(x =>
    Boolean(x.received_branch_date || x.first_payment_date)
  )
  const paymentFound = auditPaymentChecks.filter(x => x.payment_audit_status === 'COBRO ENCONTRADO').length
  const possiblePayment = auditPaymentChecks.filter(x => x.payment_audit_status === 'POSIBLE COBRO RELACIONADO').length
  const multiplePossiblePayment = auditPaymentChecks.filter(x => x.payment_audit_status === 'PAGADO / VARIOS COBROS POSIBLES').length
  const yappyConfirmedPending = auditPaymentChecks.filter(x => x.payment_audit_status === 'YAPPY CONFIRMADO / ASIGNACION PENDIENTE').length
  const paidWithoutTx = auditPaymentChecks.filter(x => x.payment_audit_status === 'PAGADO SIN COBRO ENCONTRADO').length
  const unpaidNoTx = auditPaymentChecks.filter(x => x.payment_audit_status === 'SIN COBRO ENCONTRADO').length
  const paymentStatusLabel = (status='') => ({
    'COBRO ENCONTRADO':'PAGADO EN PAQUETES + COBRO ENCONTRADO',
    'PAGADO SIN COBRO ENCONTRADO':'PAGADO EN PAQUETES + SIN COBRO LOCALIZADO',
    'POSIBLE COBRO RELACIONADO':'POSIBLE COBRO RELACIONADO · REVISAR',
    'PAGADO / VARIOS COBROS POSIBLES':'VARIOS COBROS POSIBLES · REVISAR',
    'YAPPY CONFIRMADO / ASIGNACION PENDIENTE':'YAPPY CONFIRMADO · ASIGNACIÓN DE PAQUETES PENDIENTE',
    'SIN COBRO ENCONTRADO':'PENDIENTE EN PAQUETES + SIN COBRO REPORTADO',
    'COBRO ENCONTRADO / ESTADO NO PAGADO':'PENDIENTE EN PAQUETES + COBRO ENCONTRADO',
  }[status] || status)


  const monthOptions = useMemo(() => {
    const months = new Set()
    const add = value => {
      if (value && /^\d{4}-\d{2}/.test(String(value))) months.add(String(value).slice(0,7))
    }
    invoiceChecks.forEach(r=>add(r.invoice_date))
    reconciliation.forEach(r=>add(r.invoice_date || r.received_branch_date))
    cashChecks.forEach(r=>add(r.closing_date))
    paymentChecks.forEach(r=>add(r.received_branch_date || r.first_payment_date))
    profitability.forEach(r=>add(r.received_branch_date || r.month))
    yappyDaily.forEach(r=>add(r.day))
    yappyMonthly.forEach(r=>add(r.month))
    return [...months].sort()
  }, [invoiceChecks,reconciliation,cashChecks,paymentChecks,profitability,yappyDaily,yappyMonthly])

  const monthMatch = value => filterMonth === 'todos' || String(value || '').startsWith(filterMonth)
  const search = filterSearch.trim().toLowerCase()

  const filteredInvoices = invoiceChecks.filter(r => {
    const text = `${r.invoice_number || ''} ${r.status || ''}`.toLowerCase()
    return monthMatch(r.invoice_date) &&
      (filterStatus === 'todos' || r.audit_status === filterStatus) &&
      (!search || text.includes(search))
  })

  const filteredCash = cashChecks.filter(r =>
    monthMatch(r.closing_date) &&
    (filterStatus === 'todos' || r.audit_status === filterStatus)
  )

  const filteredReconciliation = reconciliation.filter(r => {
    const text = `${r.invoice_number || ''} ${r.invoice_tracking || ''} ${r.invoice_client || ''} ${r.package_client || ''}`.toLowerCase()
    return monthMatch(r.invoice_date || r.received_branch_date) &&
      (filterStatus === 'todos' || r.package_audit_status === filterStatus) &&
      (!search || text.includes(search))
  })

  const filteredPayments = auditPaymentChecks.filter(r => {
    const text = `${r.tracking_raw || ''} ${r.client_name || ''} ${r.box || ''} ${r.payment_methods || ''}`.toLowerCase()
    return monthMatch(r.received_branch_date || r.first_payment_date) &&
      (paymentStatusFilter === 'todos' || r.payment_audit_status === paymentStatusFilter) &&
      (!search || text.includes(search))
  })

  const filteredAlvinErrors = alvinErrors.filter(r => {
    const text = `${r.invoice_number || ''} ${r.invoice_tracking || ''} ${r.invoice_client || ''} ${r.package_client || ''} ${r.box || ''}`.toLowerCase()
    return monthMatch(r.invoice_date || r.received_branch_date) &&
      (alvinErrorFilter === 'todos' || r.error_type === alvinErrorFilter) &&
      (!search || text.includes(search))
  })

  const alvinErrorCounts = alvinErrors.reduce((acc,r) => {
    acc[r.error_type] = (acc[r.error_type] || 0) + 1
    return acc
  }, {})

  const filteredProfitability = profitability.filter(r => {
    const text = `${r.tracking_raw || ''} ${r.client_name || ''} ${r.invoice_number || ''} ${r.payment_methods || ''}`.toLowerCase()
    return monthMatch(r.received_branch_date || r.month) &&
      (filterStatus === 'todos' || r.profit_status === filterStatus) &&
      (!search || text.includes(search))
  })

  const filteredYappyMonthly = yappyMonthly.filter(r =>
    monthMatch(r.month) &&
    (filterStatus === 'todos' || r.audit_status === filterStatus)
  )

  const filteredYappyDaily = yappyDaily.filter(r =>
    monthMatch(r.day) &&
    (filterStatus === 'todos' || r.audit_status === filterStatus)
  )

  const profitCalculatedRows = filteredProfitability.filter(r=>r.profit_status==='CALCULADA')
  const profitRevenue = profitCalculatedRows.reduce((s,r)=>s+Number(r.customer_revenue||0),0)
  const profitProviderCost = profitCalculatedRows.reduce((s,r)=>s+Number(r.provider_cost||0),0)
  const profitCommissions = profitCalculatedRows.reduce((s,r)=>s+Number(r.payment_commission||0),0)
  const profitNet = profitCalculatedRows.reduce((s,r)=>s+Number(r.estimated_profit||0),0)
  const profitPending = filteredProfitability.filter(r=>r.profit_status==='PENDIENTE DE COSTO ALVIN').length

  const clearFilters = () => {
    setFilterMonth('todos')
    setFilterStatus('todos')
    setPaymentStatusFilter('todos')
    setAlvinErrorFilter('todos')
    setFilterSearch('')
    setAuditFocus(null)
  }

  const goSection = (target) => {
    setFilterMonth('todos')
    setFilterStatus('todos')
    setPaymentStatusFilter('todos')
    setFilterSearch('')
    setAuditFocus(null)
    if (target !== 'diferencias') setDifferenceTab('resumen')
    setSection(target)
    window.scrollTo({top:0,behavior:'smooth'})
  }

  const goToAudit = ({section:target,status=null,paymentStatus=null,focus=null}) => {
    setFilterMonth('todos')
    setFilterSearch('')
    setFilterStatus(status || 'todos')
    setPaymentStatusFilter(paymentStatus || 'todos')
    setAuditFocus(focus)
    if (target==='diferencias') setDifferenceTab(focus==='payments' ? 'cobros' : focus==='packages' ? 'paquetes' : 'resumen')
    setSection(target)
    window.scrollTo({top:0,behavior:'smooth'})
  }

  const FilterBar = ({ statuses=[], showSearch=true }) => (
    <div className="filter-bar">
      <select value={filterMonth} onChange={e=>setFilterMonth(e.target.value)}>
        <option value="todos">Todos los meses</option>
        {monthOptions.map(m=><option key={m} value={m}>{m}</option>)}
      </select>
      <select value={filterStatus} onChange={e=>setFilterStatus(e.target.value)}>
        <option value="todos">Todos los estados</option>
        {statuses.map(s=><option key={s} value={s}>{s}</option>)}
      </select>
      {showSearch && <input value={filterSearch} onChange={e=>setFilterSearch(e.target.value)} placeholder="Buscar factura, tracking o cliente…" />}
      <button className="filter-clear" onClick={clearFilters}>Limpiar</button>
    </div>
  )

  const reportDate = value => {
    if (!value) return null
    const m=String(value).match(/(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})/)
    if (!m) return excelDate(value)
    return `${m[3]}-${String(m[2]).padStart(2,'0')}-${String(m[1]).padStart(2,'0')}`
  }

  async function importYappyReport(file) {
    setBusy(true)
    setNotice({type:'info',text:'Leyendo reporte oficial de Yappy…'})
    let batchId=null
    try {
      const workbook=XLSX.read(await file.arrayBuffer(),{cellDates:false})
      const sheet=workbook.Sheets[workbook.SheetNames[0]]
      const grid=XLSX.utils.sheet_to_json(sheet,{header:1,defval:'',raw:true})
      const headerIndex=grid.findIndex(row=>{
        const cells=row.map(v=>String(v).trim().toLowerCase())
        return cells.includes('fecha') && cells.includes('referencia') && cells.includes('total')
      })
      if(headerIndex<0) throw new Error('No encontré los encabezados del reporte de Yappy.')
      const rows=XLSX.utils.sheet_to_json(sheet,{defval:'',raw:true,range:headerIndex})
      const parsed=rows.map(r=>({
        report_date:reportDate(r['Fecha']),
        report_time:r['Hora'] ? String(r['Hora']) : null,
        reference:String(r['Referencia']||'').trim(),
        client_name:r['Nombre del cliente']||'',
        phone:r['Celular']||'',
        comment:r['Comentario']||'',
        status:r['Estado']||'',
        collection_point:r['Punto de cobro']||'',
        subtotal:toNumber(r['Sub-Total']),
        tip:toNumber(r['Propina']),
        discount:toNumber(r['Descuento']),
        tax:toNumber(r['Impuesto']),
        total:toNumber(r['Total']),
        raw_data:r,
      })).filter(r=>r.report_date && r.reference)

      if(!parsed.length) throw new Error('No encontré transacciones válidas en el reporte Yappy.')

      const hash=await fileHash(file)
      const path=await uploadOriginal(file,'reportes-yappy')
      batchId=await createBatch({
        sourceType:'reporte_yappy',
        file,
        hash,
        rowCount:parsed.length,
        notes:`Reporte oficial Yappy almacenado en ${path}`,
      })
      parsed.forEach(r=>{r.import_batch_id=batchId})
      for(let i=0;i<parsed.length;i+=300){
        const {error}=await supabase.from('yappy_report_transactions')
          .upsert(parsed.slice(i,i+300),{onConflict:'reference'})
        if(error) throw error
      }
      await finishBatch(batchId)
      await refreshData()
      setNotice({type:'success',text:`${parsed.length} transacciones oficiales de Yappy cargadas y conciliadas.`})
    } catch(e) {
      await cleanupBatch(batchId)
      setNotice({type:'error',text:e.message||'No se pudo cargar el reporte de Yappy.'})
    } finally {
      setBusy(false)
      if(yappyInput.current) yappyInput.current.value=''
    }
  }

  async function importPackages(file) {
    setBusy(true)
    setNotice({ type:'info', text:'Leyendo Excel de paquetes…' })
    let batchId = null
    try {
      const workbook = XLSX.read(await file.arrayBuffer(), { cellDates:true })
      const sheet = workbook.Sheets[workbook.SheetNames[0]]
      const packageGrid = XLSX.utils.sheet_to_json(sheet, { header:1, defval:'', raw:true })
      const packageHeaderIndex = packageGrid.findIndex(row =>
        row.some(v => String(v).trim().toLowerCase() === 'tracking') &&
        row.some(v => String(v).trim().toLowerCase() === 'cliente')
      )
      if (packageHeaderIndex < 0) throw new Error('No encontré los encabezados de paquetes en este archivo.')
      const rawRows = XLSX.utils.sheet_to_json(sheet, { defval:'', raw:true, range:packageHeaderIndex })
      const rows = rawRows.map(r => {
        const tracking = r['Tracking'] || r['tracking'] || ''
        return {
          tracking_raw: String(tracking).trim(),
          tracking_normalized: normalizeTracking(tracking),
          client_name: r['Cliente'] || '',
          box: r['Box'] || '',
          service_type: canonicalService(r['Tipo de carga'] || r['Tipo de Carga'] || ''),
          weight_lb: toNumber(r['Peso (lbs)'] || r['Peso'] || 0) || null,
          cubic_ft: toNumber(r['Pie cúbico (ft³)'] || r['Pie cubico (ft3)'] || r['Pie cúbico'] || 0) || null,
          customer_value: toNumber(r['Valor ($)'] || r['Valor'] || 0),
          payment_status: r['Status de pago'] || r['Estado de pago'] || '',
          received_branch_date: packageExcelDate(r['Fecha recibido en sucursal'] || r['Fecha recibido'] || ''),
          raw_data: r,
        }
      }).filter(r => r.tracking_raw && r.tracking_normalized !== 'TOTAL')
      if (!rows.length) throw new Error('No encontré filas de paquetes con tracking en este archivo.')
      const hash = await fileHash(file)
      const path = await uploadOriginal(file, 'paquetes')
      batchId = await createBatch({ sourceType:'paquetes', file, hash, rowCount:rows.length, notes:`Archivo original: ${path}` })
      rows.forEach(r => { r.import_batch_id = batchId })
      await insertChunks('packages', rows)
      await supabase.rpc('rebuild_transaction_trackings')
      await finishBatch(batchId)
      setNotice({ type:'success', text:`${rows.length} paquetes cargados correctamente.` })
      await refreshData()
    } catch (e) {
      await cleanupBatch(batchId)
      setNotice({ type:'error', text:e.message || 'No se pudo cargar el archivo de paquetes.' })
    } finally {
      setBusy(false)
      if (packageInput.current) packageInput.current.value=''
    }
  }

  async function importTransactions(file) {
    setBusy(true)
    setNotice({ type:'info', text:'Leyendo cierres y transacciones…' })
    let transactionBatch = null
    let closingBatch = null
    try {
      const workbook = XLSX.read(await file.arrayBuffer(), { cellDates:true })
      const transactionRows = []
      const closingRows = []
      for (const sheetName of workbook.SheetNames) {
        const sheet = workbook.Sheets[sheetName]
        const grid = XLSX.utils.sheet_to_json(sheet, { header:1, defval:'', raw:true })
        const headerIndex = grid.findIndex(row => {
          const cells = row.map(v => String(v).trim().toLowerCase())
          return cells.includes('fecha') && (cells.includes('monto') || cells.includes('efectivo cobrado'))
        })
        if (headerIndex < 0) continue
        const rows = XLSX.utils.sheet_to_json(sheet, { defval:'', raw:true, range:headerIndex })
        const normalizedName = sheetName.trim().toLowerCase()
        if (normalizedName.includes('efectivo diario')) {
          for (const r of rows) {
            const date = excelDate(r['Fecha'])
            if (!date) continue
            closingRows.push({
              closing_date: date,
              cash_collected: toNumber(r['Efectivo cobrado']),
              opening_float: toNumber(r['Fondo inicial']),
              cash_expenses: toNumber(r['Gasto de caja']),
              closing_float: toNumber(r['Fondo final']),
              cash_to_deposit: toNumber(r['Efectivo a depositar']),
              closing_status: r['Cierre'] || '',
              raw_data: r,
            })
          }
          continue
        }
        for (const r of rows) {
          const amount = toNumber(r['Monto'])
          const date = excelDate(r['Fecha'])
          if (!date || !amount) continue
          transactionRows.push({
            transaction_date: date,
            transaction_at: excelDateTime(r['Fecha']),
            client_name: r['Cliente'] || '',
            box: r['Box'] || '',
            transaction_type: r['Tipo'] || '',
            detail: r['Detalle'] || '',
            collected_by: r['Cobró'] || r['Cobro'] || '',
            payment_method: sheetName,
            gross_amount: amount,
            commission_amount: 0,
            net_amount: amount,
            raw_data: r,
          })
        }
      }
      if (!transactionRows.length && !closingRows.length) throw new Error('No encontré transacciones ni cierres en este archivo.')
      const hash = await fileHash(file)
      const path = await uploadOriginal(file, 'cierres-transacciones')
      transactionBatch = transactionRows.length ? await createBatch({ sourceType:'transacciones', file, hash, rowCount:transactionRows.length, notes:`Archivo original: ${path}` }) : null
      closingBatch = closingRows.length ? await createBatch({ sourceType:'cierres_efectivo', file, hash:`${hash}-cierres`, rowCount:closingRows.length, notes:`Hoja Efectivo diario. Archivo original: ${path}` }) : null
      transactionRows.forEach(r => { r.import_batch_id = transactionBatch })
      closingRows.forEach(r => { r.import_batch_id = closingBatch })
      if (transactionRows.length) await insertChunks('payment_transactions', transactionRows)
      if (closingRows.length) await insertChunks('daily_cash_closings', closingRows)
      if (transactionRows.length) await supabase.rpc('rebuild_transaction_trackings')
      if (transactionBatch) await finishBatch(transactionBatch)
      if (closingBatch) await finishBatch(closingBatch)
      setNotice({ type:'success', text:`${transactionRows.length} transacciones y ${closingRows.length} cierres diarios cargados.` })
      await refreshData()
    } catch (e) {
      await cleanupBatch(transactionBatch)
      await cleanupBatch(closingBatch)
      setNotice({ type:'error', text:e.message || 'No se pudo cargar el archivo de cierres.' })
    } finally {
      setBusy(false)
      if (transactionInput.current) transactionInput.current.value=''
    }
  }

  async function uploadInvoices(files) {
    if (!files?.length) return
    setBusy(true)
    let uploaded=0
    let processed=0
    let pending=0
    try {
      for (let index=0; index<files.length; index++) {
        const file=files[index]
        setNotice({ type:'info', text:`Procesando factura ${index+1} de ${files.length}: ${file.name}` })
        let batchId=null
        try {
          const hash=await fileHash(file)
          const path=await uploadOriginal(file,'facturas-alvin')
          batchId=await createBatch({
            sourceType:'factura_alvin',
            file,
            hash,
            rowCount:0,
            notes:`PDF original almacenado en ${path}.`,
          })
          uploaded++
          const parsed=await parseFreightInvoicePdf(file)
          await saveParsedInvoice(parsed,batchId,file.name)
          processed++
        } catch (err) {
          pending++
          if (batchId) {
            await supabase.from('import_batches')
              .update({ status:'procesando', notes:`Pendiente de procesar automáticamente. Error: ${err.message || 'lectura PDF'}` })
              .eq('id',batchId)
          }
        }
      }
      await refreshData()
      setNotice({
        type: pending ? 'info' : 'success',
        text:`${uploaded} PDF guardados · ${processed} procesados · ${pending} pendientes.`,
      })
    } finally {
      setBusy(false)
      if (invoiceInput.current) invoiceInput.current.value=''
    }
  }

  async function processPendingInvoices() {
    setBusy(true)
    setNotice({type:'info',text:'Buscando facturas pendientes…'})
    try {
      const {data:batches,error}=await supabase.from('import_batches')
        .select('id,file_name,notes')
        .eq('source_type','factura_alvin')
        .eq('status','procesando')
        .like('file_name','%.pdf')
        .order('created_at',{ascending:true})
      if (error) throw error
      if (!batches?.length) {
        setNotice({type:'success',text:'No hay facturas pendientes de procesar.'})
        return
      }

      let ok=0
      let failed=0
      for (let i=0;i<batches.length;i++) {
        const batch=batches[i]
        setNotice({type:'info',text:`Procesando pendiente ${i+1} de ${batches.length}: ${batch.file_name}`})
        const path=extractStoredPath(batch.notes)
        if (!path) {
          failed++
          await supabase.from('import_batches').update({notes:'Pendiente: no se encontró la ruta del PDF almacenado.'}).eq('id',batch.id)
          continue
        }
        try {
          const {data:blob,error:downloadError}=await supabase.storage.from('psc-imports').download(path)
          if (downloadError) throw downloadError
          const parsed=await parseFreightInvoicePdf(blob)
          await saveParsedInvoice(parsed,batch.id,batch.file_name)
          ok++
        } catch (err) {
          failed++
          await supabase.from('import_batches')
            .update({status:'procesando',notes:`PDF original almacenado en ${path}. Pendiente por error: ${err.message || 'lectura PDF'}`})
            .eq('id',batch.id)
        }
      }
      await refreshData()
      setNotice({
        type:failed?'info':'success',
        text:`${ok} facturas procesadas · ${failed} pendientes de revisión.`,
      })
    } catch (e) {
      setNotice({type:'error',text:e.message || 'No se pudieron procesar las facturas pendientes.'})
    } finally {
      setBusy(false)
    }
  }

  async function updateUserAccess(userId, role, active=true) {
    const { error } = await supabase.from('profiles').update({ role, active }).eq('id', userId)
    if (error) {
      setNotice({type:'error',text:error.message || 'No se pudo actualizar el acceso.'})
      return
    }
    setNotice({type:'success',text: active ? 'Acceso actualizado correctamente.' : 'Acceso desactivado.'})
    await refreshData()
  }

  async function logout() {
    await supabase.auth.signOut()
    window.location.reload()
  }

  if (profile && !profile.active) {
    return <div className="login-page">
      <div className="login-card">
        <img className="psc-logo login-logo" src={PSC_LOGO} alt="Panamá Shipping Co." />
        <h1>Acceso pendiente</h1>
        <p>Tu cuenta fue creada correctamente. La administradora debe aprobarla antes de que puedas consultar la información de PSC Santiago.</p>
        <button className="primary-button" onClick={logout}>Salir</button>
      </div>
    </div>
  }

  const isReviewer = profile?.role === 'revisor'
  const nav = [
    ...(profile?.role==='admin'&&profile.active ? [['hoy','Cierres']] : []),
    ['resumen','Resumen'],
    ...(!isReviewer ? [['cargas','Cargas']] : []),
    ['cierres','Cierres'],
    ['diferencias','Auditoría'],
    ['utilidad','Utilidad'],
    ['yappy','Yappy'],
    ...(profile?.role === 'admin' ? [['tesoreria','Tesorería 2027']] : []),
    ...(profile?.role === 'admin' ? [['accesos','Accesos']] : []),
  ]

  return (
    <div className={'app-shell '+(section==='hoy'?'mobile-today-shell':'')}>
      <aside className="sidebar">
        <div>
          <div className="logo-row">
            <img className="psc-logo sidebar-logo" src={PSC_LOGO} alt="Panamá Shipping Co." />
            <div><strong>PSC Santiago</strong><span>Control interno</span></div>
          </div>
          <nav>
            {nav.map(([key,label]) => (
              <button key={key} className={`nav-item ${section===key?'active':''}`} onClick={()=>goSection(key)}>{label}</button>
            ))}
          </nav>
        </div>
        <button className="logout" onClick={logout}><LogOut size={17}/> Salir</button>
      </aside>

      <main className="content">
        <header className="topbar">
          <div>
            <h1>{nav.find(x=>x[0]===section)?.[1]}</h1>
            <p>{profile?.full_name || email}</p>
          </div>
          <span className="role-pill">{profile?.role === 'admin' ? 'Administradora' : profile?.role === 'revisor' ? 'Revisor · solo lectura' : 'Operadora'}</span>
        </header>

        {section==='hoy' && profile?.role==='admin' && profile.active && <MobileToday2027 cash={cashChecks} yappy={yappyDaily} alvin={reconciliation} payments={paymentChecks} profitability={profitability} errors={dailySourceErrors} loading={dailyLoading} onRefresh={refreshData} goDesktop={()=>goSection('resumen')}/>}

        {section==='resumen' && <>
          {profile?.role==='admin' && <TransferChecklist2027/>}
          <section className="cards-grid">
            {quickCards.map(({ title, value, icon: Icon, sub, target, focus }) => (
              <button className="stat-card clickable-card" key={title} onClick={()=>goToAudit({section:target,focus})}><div className="stat-icon"><Icon size={20}/></div><span>{title}</span><strong>{value}</strong>{sub && <small className="stat-sub">{sub}</small>}<small className="card-link">Ver detalle →</small></button>
            ))}
          </section>

          <section className="audit-grid">
            <button className="audit-card good clickable-card" onClick={()=>goToAudit({section:'diferencias',status:'CUADRA',focus:'packages'})}><span>Factura vs paquetes</span><strong>{trackingOk}</strong><small>trackings que cuadran</small><small className="card-link">Ver →</small></button>
            <button className="audit-card warn clickable-card" onClick={()=>goToAudit({section:'diferencias',status:'NO ENCONTRADO EN ARCHIVO DE PAQUETES',focus:'packages'})}><span>Omitidos en exportación de Paquetes</span><strong>{trackingMissing}</strong><small>trackings por revisar</small><small className="card-link">Revisar →</small></button>
            <button className="audit-card good clickable-card" onClick={()=>goToAudit({section:'cierres'})}><span>Cierres de efectivo</span><strong>{cashOk}/{cashChecks.length}</strong><small>cierres que cuadran</small><small className="card-link">Ver →</small></button>
            <button className="audit-card warn clickable-card" onClick={()=>goToAudit({section:'diferencias',paymentStatus:'PAGADO SIN COBRO ENCONTRADO',focus:'payments'})}><span>Pagado en paquetes + sin cobro localizado</span><strong>{paidWithoutTx}</strong><small>paquetes por revisar</small><small className="card-link">Revisar →</small></button>
          </section>

          {!isReviewer ? <section className="panel">
            <div className="panel-heading"><div><h2>Cargar información</h2><p>Los archivos originales quedan guardados en privado y los datos se registran automáticamente.</p></div></div>
            {notice && <div className={`notice ${notice.type}`}>{notice.text}</div>}
            <input ref={invoiceInput} className="hidden-input" type="file" accept=".pdf,application/pdf" multiple onChange={e => uploadInvoices([...e.target.files])} />
            <input ref={packageInput} className="hidden-input" type="file" accept=".xlsx,.xls" onChange={e => e.target.files?.[0] && importPackages(e.target.files[0])} />
            <input ref={transactionInput} className="hidden-input" type="file" accept=".xlsx,.xls" onChange={e => e.target.files?.[0] && importTransactions(e.target.files[0])} />
            <input ref={yappyInput} className="hidden-input" type="file" accept=".xlsx,.xls" onChange={e => e.target.files?.[0] && importYappyReport(e.target.files[0])} />
            <div className="upload-grid">
              <button className="upload-tile" disabled={busy} onClick={() => invoiceInput.current?.click()}><FileUp size={23}/><strong>Facturas de Alvin</strong><span>PDF · una o varias</span></button>
              <button className="upload-tile" disabled={busy} onClick={() => packageInput.current?.click()}><FileUp size={23}/><strong>Paquetes</strong><span>Excel de Rayo</span></button>
              <button className="upload-tile" disabled={busy} onClick={() => transactionInput.current?.click()}><FileUp size={23}/><strong>Cierres y cobros</strong><span>Excel detallado</span></button>
              <button className="upload-tile" disabled={busy} onClick={() => yappyInput.current?.click()}><FileUp size={23}/><strong>Reporte Yappy</strong><span>Excel oficial de Yappy</span></button>
            </div>
          </section> : <div className="notice info">Acceso de revisión: puedes consultar, filtrar y comparar la información, pero no modificar ni cargar datos.</div>}
        </>}

        {section==='cargas' && <section className="panel">
          <div className="panel-heading"><div><h2>Control interno de facturas</h2><p>Compara el total impreso por Alvin contra la suma de sus líneas. Las facturas pendientes todavía no forman parte de esta tabla hasta procesarse.</p></div><div className="summary-pills"><span className="pill good">{invoiceOk} cuadran</span><span className="pill warn">{invoiceReview} revisar</span>{counts.invoicePending>0 && <button className="small-action" disabled={busy} onClick={processPendingInvoices}>Reintentar {counts.invoicePending} pendientes</button>}</div></div>
          <FilterBar statuses={['CUADRA','REVISAR']} />
          <div className="filter-result">{filteredInvoices.length} resultado(s)</div>
          <div className="table-wrap"><table><thead><tr><th>Factura</th><th>Fecha</th><th>Total factura</th><th>Suma líneas</th><th>Medida</th><th>Diferencia</th><th>Estado</th></tr></thead><tbody>
            {filteredInvoices.map(r=><tr key={r.invoice_number}><td><strong>#{r.invoice_number}</strong></td><td>{r.invoice_date}</td><td>B/.{Number(r.invoice_total_amount).toFixed(2)}</td><td>B/.{Number(r.detail_total_amount).toFixed(2)}</td><td>{r.invoice_total_measure}</td><td>B/.{Number(r.amount_difference).toFixed(2)}</td><td><span className={`status ${r.audit_status==='CUADRA'?'ok':'review'}`}>{r.audit_status}</span></td></tr>)}
          </tbody></table></div>
        </section>}

        {section==='cierres' && <section className="panel">
          <div className="panel-heading"><div><h2>Cierres de efectivo</h2><p>Valida efectivo cobrado, fondo, gastos y efectivo a depositar.</p></div><span className="pill good">{cashOk}/{cashChecks.length} cuadran</span></div>
          <FilterBar statuses={['CUADRA','REVISAR']} showSearch={false} />
          <div className="filter-result">{filteredCash.length} resultado(s)</div>
          <div className="table-wrap"><table><thead><tr><th>Fecha</th><th>Cobrado</th><th>Fondo inicial</th><th>Gastos</th><th>Fondo final</th><th>A depositar</th><th>Estado</th></tr></thead><tbody>
            {filteredCash.map(r=><tr key={r.closing_date}><td>{r.closing_date}</td><td>B/.{Number(r.reported_cash_collected).toFixed(2)}</td><td>B/.{Number(r.opening_float).toFixed(2)}</td><td>B/.{Number(r.cash_expenses).toFixed(2)}</td><td>B/.{Number(r.closing_float).toFixed(2)}</td><td><strong>B/.{Number(r.cash_to_deposit).toFixed(2)}</strong></td><td><span className={`status ${r.audit_status==='CUADRA'?'ok':'review'}`}>{r.audit_status}</span></td></tr>)}
          </tbody></table></div>
        </section>}

        {section==='diferencias' && <>
          <div className="notice info">Selecciona el período de auditoría según los datos cargados. Un período sin registros no demuestra ausencia de incidencias.</div>
          <div className="submodule-tabs">
            <button className={differenceTab==='resumen'?'active':''} onClick={()=>setDifferenceTab('resumen')}>Resumen de auditoría</button>
            <button className={differenceTab==='paquetes'?'active':''} onClick={()=>setDifferenceTab('paquetes')}>Alvin vs paquetes</button>
            <button className={differenceTab==='cobros'?'active':''} onClick={()=>setDifferenceTab('cobros')}>Cobros vs paquetes</button>
            <button className={differenceTab==='tarifas'?'active':''} onClick={()=>setDifferenceTab('tarifas')}>Tarifas y margen</button>
            <button className={differenceTab==='errores'?'active':''} onClick={()=>setDifferenceTab('errores')}>Errores Alvin</button>
          </div>

          {differenceTab==='tarifas' && <TariffAudit2027 rows={reconciliation} payments={paymentChecks} profits={profitability} errors={dailySourceErrors} loading={dailyLoading} month={filterMonth} months={monthOptions} onMonthChange={setFilterMonth} canReadEvidence={profile?.role==='admin'}/>}

          {differenceTab==='resumen' && <>
            <section className="audit-grid">
              <button className="audit-card good clickable-card" onClick={()=>{setFilterStatus('CUADRA');setDifferenceTab('paquetes')}}><span>Trackings que cuadran</span><strong>{trackingOk}</strong><small>de {reconciliation.length} líneas facturadas</small><small className="card-link">Ver →</small></button>
              <button className="audit-card warn clickable-card" onClick={()=>{setFilterStatus('NO ENCONTRADO EN ARCHIVO DE PAQUETES');setDifferenceTab('paquetes')}}><span>Omitidos en exportación de Paquetes</span><strong>{trackingMissing}</strong><small>facturados por Alvin y omitidos en el Excel exportado de Paquetes</small><small className="card-link">Revisar →</small></button>
              <button className="audit-card warn clickable-card" onClick={()=>{setFilterStatus('todos');setDifferenceTab('paquetes')}}><span>Diferencias de peso/medida</span><strong>{trackingDiff}</strong><small>en paquetes recibidos</small><small className="card-link">Ver →</small></button>
              <button className="audit-card good clickable-card" onClick={()=>{setPaymentStatusFilter('COBRO ENCONTRADO');setDifferenceTab('cobros')}}><span>Cobros confirmados</span><strong>{paymentFound}</strong><small>de {auditPaymentChecks.length} paquetes · mayo a septiembre</small><small className="card-link">Ver →</small></button>
            </section>

            <section className="panel compact-summary">
              <div className="panel-heading"><div><h2>Resumen de auditoría</h2><p>Separa los controles para que puedas revisar cada diferencia sin mezclar recepción, peso y cobros.</p></div></div>
              <div className="summary-pills">
                <span className="pill good">{trackingOk} recibidos y correctos</span>
                <span className="pill warn">{trackingMissing} no encontrados en archivo en sucursal</span>
                <span className="pill neutral">{trackingDiff} diferencias de peso/medida</span>
                <span className="pill warn">{paidWithoutTx} pagado en paquetes + sin cobro localizado</span>
                <span className="pill neutral">{possiblePayment} posible cobro relacionado</span>
                <span className="pill neutral">{multiplePossiblePayment} con varios cobros posibles</span>
                <span className="pill good">{yappyConfirmedPending} Yappy confirmado · asignación pendiente</span>
              </div>
            </section>
          </>}

          {differenceTab==='errores' && <section className="panel">
            <div className="panel-heading">
              <div><h2>Errores Alvin · lista para revisión</h2><p>Solo facturas de Alvin hasta septiembre. Busca por tracking, cliente, factura o Box.</p></div>
            </div>
            <div className="summary-pills">
              <button className="pill warn pill-button" onClick={()=>setAlvinErrorFilter('ALVIN FACTURA / OMITIDO EN EXPORTACION DE PAQUETES')}>{alvinErrorCounts['ALVIN FACTURA / OMITIDO EN EXPORTACION DE PAQUETES'] || 0} Alvin factura / omitido en exportación de Paquetes</button>
              <button className="pill warn pill-button" onClick={()=>setAlvinErrorFilter('PAGADO EN PAQUETES / SIN COBRO LOCALIZADO')}>{alvinErrorCounts['PAGADO EN PAQUETES / SIN COBRO LOCALIZADO'] || 0} pagado / sin cobro localizado</button>
              <button className="pill neutral pill-button" onClick={()=>setAlvinErrorFilter('DIFERENCIA DE PESO')}>{alvinErrorCounts['DIFERENCIA DE PESO'] || 0} diferencias de peso</button>
              <button className="pill neutral pill-button" onClick={()=>setAlvinErrorFilter('COBRO ENCONTRADO / PAQUETE DICE NO PAGADO')}>{alvinErrorCounts['COBRO ENCONTRADO / PAQUETE DICE NO PAGADO'] || 0} cobro encontrado / paquete no pagado</button>
            </div>
            <div className="filter-bar">
              <select value={filterMonth} onChange={e=>setFilterMonth(e.target.value)}>
                <option value="todos">Todos los meses</option>
                {monthOptions.map(m=><option key={m} value={m}>{m}</option>)}
              </select>
              <select value={alvinErrorFilter} onChange={e=>setAlvinErrorFilter(e.target.value)}>
                <option value="todos">Todos los errores</option>
                <option value="ALVIN FACTURA / OMITIDO EN EXPORTACION DE PAQUETES">Alvin factura / omitido en exportación de Paquetes</option>
                <option value="PAGADO EN PAQUETES / SIN COBRO LOCALIZADO">Pagado en Paquetes / sin cobro localizado</option>
                <option value="DIFERENCIA DE PESO">Diferencia de peso</option>
                <option value="COBRO ENCONTRADO / PAQUETE DICE NO PAGADO">Cobro encontrado / paquete dice no pagado</option>
              </select>
              <input value={filterSearch} onChange={e=>setFilterSearch(e.target.value)} placeholder="Buscar factura, tracking, cliente o Box…" />
              <button className="filter-clear" onClick={clearFilters}>Limpiar</button>
            </div>
            <div className="filter-result">{filteredAlvinErrors.length} resultado(s)</div>
            <div className="table-wrap"><table>
              <thead><tr><th>Error</th><th>Factura Alvin</th><th>Fecha</th><th>Tracking</th><th>Cliente</th><th>Box</th><th>Alvin cobra</th><th>Peso Alvin</th><th>Peso Rayo</th><th>Cliente paga</th><th>Estado Paquetes</th><th>Cobro</th><th>Método</th><th>Fecha cobro</th></tr></thead>
              <tbody>{filteredAlvinErrors.map((r,i)=><tr key={r.invoice_number+'-'+r.line_number+'-'+i}>
                <td><span className="status review">{r.error_type}</span></td>
                <td>#{r.invoice_number}</td>
                <td>{r.invoice_date || '—'}</td>
                <td className="tracking-cell">{r.invoice_tracking}</td>
                <td>{r.invoice_client || r.package_client || '—'}</td>
                <td>{r.box || '—'}</td>
                <td>B/.{Number(r.provider_subtotal||0).toFixed(2)}</td>
                <td>{r.invoice_measure ?? '—'} {r.invoice_unit || ''}</td>
                <td>{r.package_id ? (r.invoice_service_type==='maritimo' ? `${r.cubic_ft ?? 0} ft³` : `${r.weight_lb ?? 0} lb`) : '—'}</td>
                <td>{r.package_id ? `B/.${Number(r.customer_value||0).toFixed(2)}` : '—'}</td>
                <td>{r.payment_status || '—'}</td>
                <td>{Number(r.matched_payment_amount||0)>0 ? `B/.${Number(r.matched_payment_amount).toFixed(2)}` : 'No localizado'}</td>
                <td>{r.payment_methods || '—'}</td>
                <td>{r.first_payment_date || '—'}</td>
              </tr>)}</tbody>
            </table></div>
          </section>}

          {differenceTab==='paquetes' && <section className={`panel ${auditFocus==='packages'?'focus-panel':''}`}>
            <div className="panel-heading"><div><h2>Auditoría · Alvin vs paquetes</h2><p>Compara cada tracking facturado por Alvin contra el archivo de paquetes de Rayo, incluyendo peso o medida.</p></div></div>
            <FilterBar statuses={['CUADRA','NO ENCONTRADO EN ARCHIVO DE PAQUETES','DIFERENCIA PESO','DIFERENCIA MEDIDA']} />
            <div className="filter-result">{filteredReconciliation.length} resultado(s)</div>
            <div className="table-wrap"><table><thead><tr><th>Factura</th><th>Tracking</th><th>Cliente</th><th>Alvin</th><th>Sucursal</th><th>Cobrado cliente</th><th>Pago</th><th>Ubicación</th><th>Tipo de match</th><th>Resultado</th></tr></thead><tbody>
              {[...filteredReconciliation].sort((a,b)=>(a.package_audit_status==='CUADRA')-(b.package_audit_status==='CUADRA')).map((r,i)=><tr key={r.invoice_number+'-'+r.line_number+'-'+i}>
                <td>#{r.invoice_number}</td><td className="tracking-cell">{r.invoice_tracking}</td><td>{r.invoice_client}</td><td>{r.invoice_measure} {r.invoice_unit}</td><td>{r.package_id ? (r.invoice_service_type==='maritimo' ? `${r.cubic_ft ?? 0} ft³` : `${r.weight_lb ?? 0} lb`) : '—'}</td><td>{r.package_id ? `B/.${Number(r.customer_value).toFixed(2)}` : '—'}</td><td>{r.payment_status || '—'}</td><td>{r.period_match || '—'}</td><td>{r.tracking_match_type || '—'}</td><td><span className={`status ${r.package_audit_status==='CUADRA'?'ok':'review'}`}>{r.package_audit_status}</span></td>
              </tr>)}
            </tbody></table></div>
          </section>}

          {differenceTab==='cobros' && <section className={`panel ${auditFocus==='payments'?'focus-panel':''}`}>
            <div className="panel-heading"><div><h2>Auditoría · Cobros vs paquetes</h2><p>Período seleccionado según registros disponibles. El cobro se confirma por tracking; coincidencias por Box + cliente + monto se muestran aparte como posibles y requieren revisión.</p></div></div>
            <div className="summary-pills">
              <button className="pill good pill-button" onClick={()=>setPaymentStatusFilter('COBRO ENCONTRADO')}>{paymentFound} cobro confirmado por tracking</button>
              <button className="pill neutral pill-button" onClick={()=>setPaymentStatusFilter('POSIBLE COBRO RELACIONADO')}>{possiblePayment} posible cobro relacionado</button>
              <button className="pill neutral pill-button" onClick={()=>setPaymentStatusFilter('PAGADO / VARIOS COBROS POSIBLES')}>{multiplePossiblePayment} con varios cobros posibles</button>
              <button className="pill good pill-button" onClick={()=>setPaymentStatusFilter('YAPPY CONFIRMADO / ASIGNACION PENDIENTE')}>{yappyConfirmedPending} Yappy confirmado · asignación pendiente</button>
              <button className="pill warn pill-button" onClick={()=>setPaymentStatusFilter('PAGADO SIN COBRO ENCONTRADO')}>{paidWithoutTx} pagado + sin cobro localizado</button>
              <button className="pill neutral pill-button" onClick={()=>setPaymentStatusFilter('SIN COBRO ENCONTRADO')}>{unpaidNoTx} pendiente + sin cobro reportado</button>
            </div>
            <div className="filter-bar">
              <select value={filterMonth} onChange={e=>setFilterMonth(e.target.value)}>
                <option value="todos">Todos los meses</option>
                {monthOptions.map(m=><option key={m} value={m}>{m}</option>)}
              </select>
              <select value={paymentStatusFilter} onChange={e=>setPaymentStatusFilter(e.target.value)}>
                <option value="todos">Todos los estados</option>
                <option value="COBRO ENCONTRADO">Pagado en paquetes + cobro encontrado</option>
                <option value="PAGADO SIN COBRO ENCONTRADO">Pagado en paquetes + sin cobro localizado</option>
                <option value="SIN COBRO ENCONTRADO">Pendiente en paquetes + sin cobro reportado</option>
                <option value="COBRO ENCONTRADO / ESTADO NO PAGADO">Pendiente en paquetes + cobro encontrado</option>
              </select>
              <input value={filterSearch} onChange={e=>setFilterSearch(e.target.value)} placeholder="Buscar tracking, cliente o box…" />
              <button className="filter-clear" onClick={clearFilters}>Limpiar</button>
            </div>
            <div className="filter-result">{filteredPayments.length} resultado(s)</div>
            <div className="table-wrap"><table>
              <thead><tr><th>Tracking</th><th>Cliente</th><th>Box</th><th>Valor</th><th>Estado en Paquetes (Rayo)</th><th>Cobro localizado</th><th>Método</th><th>Cobró</th><th>Fecha cobro</th><th>Resultado</th></tr></thead>
              <tbody>{filteredPayments.map(r=><tr key={r.package_id}>
                <td className="tracking-cell">{r.tracking_raw}</td><td>{r.client_name}</td><td>{r.box||'—'}</td>
                <td>B/.{Number(r.customer_value||0).toFixed(2)}</td><td>{r.payment_status||'—'}</td>
                <td>{Number(r.matched_payment_amount||0)>0
                  ? 'B/.'+Number(r.matched_payment_amount).toFixed(2)
                  : Number(r.yappy_payment_amount||0)>0
                    ? 'B/.'+Number(r.yappy_payment_amount).toFixed(2)+' (Yappy confirmado)'
                    : Number(r.candidate_payment_amount||0)>0
                      ? 'B/.'+Number(r.candidate_payment_amount).toFixed(2)+' (posible)'
                      : 'No localizado'}</td>
                <td>{r.payment_methods || (r.yappy_payment_amount ? 'Yappy' : null) || r.candidate_payment_method || '—'}</td>
                <td>{r.exact_collected_by || r.candidate_collected_by || '—'}</td>
                <td>{r.first_payment_date || r.yappy_payment_date || r.candidate_payment_date || '—'}</td>
                <td><span className={`status ${r.payment_audit_status==='COBRO ENCONTRADO'?'ok':'review'}`}>{paymentStatusLabel(r.payment_audit_status)}</span></td>
              </tr>)}</tbody>
            </table></div>
          </section>}
        </>}

        {section==='utilidad' && <>
          <section className="audit-grid">
            <article className="audit-card good"><span>Ingresos analizados</span><strong>B/.{profitRevenue.toFixed(2)}</strong><small>solo paquetes con costo Alvin localizado</small></article>
            <article className="audit-card"><span>Costo Alvin</span><strong>B/.{profitProviderCost.toFixed(2)}</strong><small>flete asociado por tracking</small></article>
            <article className="audit-card"><span>Comisiones</span><strong>B/.{profitCommissions.toFixed(2)}</strong><small>Yappy, crédito, Clave y registradas</small></article>
            <article className="audit-card good"><span>Utilidad estimada</span><strong>B/.{profitNet.toFixed(2)}</strong><small>{profitPending} paquete(s) pendientes de costo</small></article>
          </section>

          <section className="panel">
            <div className="panel-heading">
              <div><h2>Utilidad por paquete</h2><p>Cobrado al cliente − costo Alvin − comisión del método de pago.</p></div>
            </div>
            <FilterBar statuses={['CALCULADA','PENDIENTE DE COSTO ALVIN']} />
            <div className="filter-result">{filteredProfitability.length} resultado(s)</div>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Fecha</th><th>Tracking</th><th>Cliente</th><th>Factura Alvin</th><th>Cobrado</th><th>Costo Alvin</th><th>Comisión</th><th>Utilidad</th><th>Método</th><th>Estado</th></tr></thead>
                <tbody>
                  {filteredProfitability
                    .sort((a,b)=>String(b.received_branch_date||'').localeCompare(String(a.received_branch_date||'')))
                    .map(r=><tr key={r.package_id}>
                      <td>{r.received_branch_date || '—'}</td>
                      <td className="tracking-cell">{r.tracking_raw}</td>
                      <td>{r.client_name}</td>
                      <td>{r.invoice_number ? '#'+r.invoice_number : '—'}</td>
                      <td>B/.{Number(r.customer_revenue||0).toFixed(2)}</td>
                      <td>{r.provider_cost===null ? '—' : 'B/.'+Number(r.provider_cost).toFixed(2)}</td>
                      <td>B/.{Number(r.payment_commission||0).toFixed(2)}</td>
                      <td><strong>{r.estimated_profit===null ? '—' : 'B/.'+Number(r.estimated_profit).toFixed(2)}</strong></td>
                      <td>{r.payment_methods || '—'}</td>
                      <td><span className={`status ${r.profit_status==='CALCULADA'?'ok':'review'}`}>{r.profit_status}</span></td>
                    </tr>)}
                </tbody>
              </table>
            </div>
          </section>

          <section className="panel">
            <div className="panel-heading"><div><h2>Resumen mensual</h2><p>La utilidad solo se muestra donde ya existe costo de Alvin vinculado.</p></div></div>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Mes</th><th>Paquetes</th><th>Con costo</th><th>Pendientes</th><th>Ingresos analizados</th><th>Costo Alvin</th><th>Comisiones</th><th>Utilidad</th></tr></thead>
                <tbody>
                  {monthlyProfitability
                    .filter(r=>r.month && (filterMonth==='todos' || String(r.month).startsWith(filterMonth)))
                    .map(r=><tr key={r.month}>
                      <td>{String(r.month).slice(0,7)}</td>
                      <td>{r.packages}</td><td>{r.packages_with_cost}</td><td>{r.packages_pending_cost}</td>
                      <td>B/.{Number(r.revenue_with_cost||0).toFixed(2)}</td>
                      <td>B/.{Number(r.provider_cost||0).toFixed(2)}</td>
                      <td>B/.{Number(r.payment_commissions||0).toFixed(2)}</td>
                      <td><strong>B/.{Number(r.estimated_profit||0).toFixed(2)}</strong></td>
                    </tr>)}
                </tbody>
              </table>
            </div>
          </section>
        </>}

        {section==='yappy' && <>
          <FilterBar statuses={['CUADRA','REVISAR']} showSearch={false} />
          <div className="filter-result">{filteredYappyDaily.length} día(s) · {filteredYappyMonthly.length} mes(es)</div>
          <section className="audit-grid">
            {filteredYappyMonthly.slice(-4).map(r=><article className={`audit-card ${r.audit_status==='CUADRA'?'good':'warn'}`} key={r.month}>
              <span>{String(r.month).slice(0,7)}</span>
              <strong>B/.{Number(r.bank_total||0).toFixed(2)}</strong>
              <small>{r.audit_status} · diferencia B/.{Number(r.amount_difference||0).toFixed(2)}</small>
            </article>)}
          </section>
          <section className="panel">
            <div className="panel-heading"><div><h2>Yappy real vs cobros registrados</h2><p>Compara el reporte oficial de Yappy con lo que aparece en los cierres y transacciones internas.</p></div></div>
            <div className="table-wrap"><table>
              <thead><tr><th>Mes</th><th>Interno</th><th>Yappy real</th><th>Cant. interna</th><th>Cant. Yappy</th><th>Diferencia</th><th>Estado</th></tr></thead>
              <tbody>
                {filteredYappyMonthly.map(r=><tr key={r.month}>
                  <td>{String(r.month).slice(0,7)}</td>
                  <td>B/.{Number(r.internal_total||0).toFixed(2)}</td>
                  <td><strong>B/.{Number(r.bank_total||0).toFixed(2)}</strong></td>
                  <td>{r.internal_qty}</td><td>{r.bank_qty}</td>
                  <td>B/.{Number(r.amount_difference||0).toFixed(2)}</td>
                  <td><span className={`status ${r.audit_status==='CUADRA'?'ok':'review'}`}>{r.audit_status}</span></td>
                </tr>)}
              </tbody>
            </table></div>
          </section>
          <section className="panel">
            <div className="panel-heading"><div><h2>Detalle diario</h2><p>Los días que no cuadran aparecen claramente para revisión.</p></div></div>
            <div className="table-wrap"><table>
              <thead><tr><th>Fecha</th><th>Interno</th><th>Yappy real</th><th>Cant. interna</th><th>Cant. Yappy</th><th>Diferencia</th><th>Estado</th></tr></thead>
              <tbody>
                {[...filteredYappyDaily].sort((a,b)=>(a.audit_status==='CUADRA')-(b.audit_status==='CUADRA')).map(r=><tr key={r.day}>
                  <td>{r.day}</td>
                  <td>B/.{Number(r.internal_total||0).toFixed(2)}</td>
                  <td>B/.{Number(r.bank_total||0).toFixed(2)}</td>
                  <td>{r.internal_qty}</td><td>{r.bank_qty}</td>
                  <td><strong>B/.{Number(r.amount_difference||0).toFixed(2)}</strong></td>
                  <td><span className={`status ${r.audit_status==='CUADRA'?'ok':'review'}`}>{r.audit_status}</span></td>
                </tr>)}
              </tbody>
            </table></div>
          </section>
        </>}

        {section==='tesoreria' && profile?.role==='admin' && <>
          <TransferChecklist2027/>
          <DailyClose2027 cash={cashChecks} yappy={yappyDaily} alvin={reconciliation} payments={paymentChecks} profitability={profitability} errors={dailySourceErrors} loading={dailyLoading} onRefresh={refreshData}/>
          <Treasury2027 yappyDaily={yappyDaily} cashChecks={cashChecks} />
        </>}

        {section==='accesos' && profile?.role==='admin' && <section className="panel">
          <div className="panel-heading">
            <div><h2>Accesos al sistema</h2><p>Aprueba usuarios y define si pueden operar o solo revisar.</p></div>
          </div>
          {notice && <div className={`notice ${notice.type}`}>{notice.text}</div>}
          <div className="table-wrap"><table>
            <thead><tr><th>Nombre</th><th>Correo</th><th>Rol</th><th>Estado</th><th>Acciones</th></tr></thead>
            <tbody>
              {users.map(u=><tr key={u.id}>
                <td><strong>{u.full_name}</strong></td>
                <td>{u.email || '—'}</td>
                <td>{u.role}</td>
                <td><span className={`status ${u.active?'ok':'review'}`}>{u.active?'ACTIVO':'PENDIENTE'}</span></td>
                <td>
                  {u.id===session.user.id ? <span>Tu cuenta</span> : <div className="summary-pills">
                    <button className="small-action" onClick={()=>updateUserAccess(u.id,'revisor',true)}>Aprobar como revisor</button>
                    <button className="small-action" onClick={()=>updateUserAccess(u.id,'operador',true)}>Aprobar como operador</button>
                    {u.active && <button className="filter-clear" onClick={()=>updateUserAccess(u.id,u.role,false)}>Desactivar</button>}
                  </div>}
                </td>
              </tr>)}
            </tbody>
          </table></div>
        </section>}

      </main>
    </div>
  )
}

async function fetchAllRows(table) {
  const pageSize = 1000
  let from = 0
  let rows = []
  while (true) {
    const { data, error } = await supabase.from(table).select('*').range(from, from + pageSize - 1)
    if (error) return { data: null, error }
    rows = rows.concat(data || [])
    if (!data || data.length < pageSize) break
    from += pageSize
  }
  return { data: rows, error: null }
}

export default function App() {
  const [session, setSession] = useState(null)
  const [loading, setLoading] = useState(true)
  const [recovery,setRecovery]=useState(()=>new URLSearchParams(window.location.search).get('recuperar')==='1'||new URLSearchParams(window.location.hash.slice(1)).get('type')==='recovery')
  const [success,setSuccess]=useState('')

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setLoading(false)
    })

    const { data: listener } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if(event==='PASSWORD_RECOVERY')setRecovery(true)
      setSession(nextSession)
    })

    return () => listener.subscription.unsubscribe()
  }, [])

  if (loading) return <div className="loading-screen">Cargando…</div>
  if (recovery) return <ResetPassword session={session} onVerified={setSession} onComplete={()=>{window.history.replaceState({},'',window.location.pathname);setSession(null);setRecovery(false);setSuccess('Contraseña actualizada. Ingresa con tu nueva contraseña.')}} />
  if (!session) return <Login onLoggedIn={setSession} onRecovery={()=>{setSuccess('');setRecovery(true)}} success={success} />
  return <AdminGate key={session.user.id} session={session} />
}

function AdminGate({session}) {
 const [state,setState]=useState('checking')
 useEffect(()=>{let active=true;supabase.from('profiles').select('role,active').eq('id',session.user.id).maybeSingle().then(({data,error})=>{if(active)setState(!error&&data?.active&&data?.role==='admin'?'allowed':'denied')}).catch(()=>{if(active)setState('denied')});return()=>{active=false}},[session.user.id])
 if(state==='checking')return <div className="loading-screen">Verificando acceso…</div>
 if(state!=='allowed')return <div className="login-page"><div className="login-card"><h1>Acceso no autorizado</h1><p>Esta vista está reservada a la administración de PSC Santiago.</p><button className="primary-button" onClick={()=>supabase.auth.signOut()}>Cerrar sesión</button></div></div>
 return <Dashboard session={session}/>
}
