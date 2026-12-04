import QRCode from 'qrcode'
import { useCallback, useEffect, useState } from 'react'
import { api, ApiError } from '../api.js'
import { go, useApp } from '../App.jsx'
import { Empty, Field, Loader, PageHead, Pill, Sheet, useLoad, useToast } from '../components/ui.jsx'
import { fdate, fdt, inr, label, shopUrl, upiLink, waLink } from '../util.js'

export function billText(o, seller, event) {
  const lines = (o.items || []).map((i) => `${i.product_name} x${i.quantity} – ${inr(i.unit_price * i.quantity)}`)
  return [`${seller.business_name} – Bill ${o.order_number}`, event ? `${event.name}${event.place ? ', ' + event.place : ''}` : '', '',
    ...lines, '', `Total: ${inr(o.total)} (${label(o.payment_method)})`,
    `${seller.bill_footer || 'Thank you!'} ${o.customer_name ? o.customer_name + '!' : ''}`.trim(),
    `Shop anytime: ${shopUrl(seller.shop_slug)}`].filter((x, i, a) => x !== '' || (a[i - 1] !== '' && i > 0)).join('\n')
}

const QUEUE = 'sh_bill_queue'
const readQueue = () => { try { return JSON.parse(localStorage.getItem(QUEUE)) || [] } catch { return [] } }
const writeQueue = (q) => localStorage.setItem(QUEUE, JSON.stringify(q))
const newRef = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2))

function NewEvent({ onClose, onDone }) {
  const toast = useToast()
  const [f, setF] = useState({ name: '', place: '' })
  const save = async () => {
    try { const ev = await api('/api/stall/events', { method: 'POST', body: f }); toast('Event started'); onDone(ev) } catch (e) { toast(e.message, 'error') }
  }
  return (
    <Sheet title="Start an event" sub="Stall, exhibition or pop-up" onClose={onClose}>
      <div className="two"><Field label="Event name"><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Weekend Bazaar" /></Field>
        <Field label="Place"><input value={f.place} onChange={(e) => setF({ ...f, place: e.target.value })} placeholder="Anna Nagar" /></Field></div>
      <div className="acts"><button className="b g" onClick={save}>Start event</button></div>
    </Sheet>
  )
}

export default function Stall() {
  const toast = useToast()
  const { me } = useApp()
  const events = useLoad(() => api('/api/stall/events'), [])
  const prods = useLoad(() => api('/api/products'), [])
  const [eventId, setEventId] = useState(() => localStorage.getItem('sh_event') || '')
  const [newEv, setNewEv] = useState(false)
  const [cart, setCart] = useState([])
  const [cust, setCust] = useState({ phone: '', name: '' })
  const [pay, setPay] = useState('upi')
  const [q, setQ] = useState('')
  const [upiQR, setUpiQR] = useState('')
  const [busy, setBusy] = useState(false)
  const [queued, setQueued] = useState(readQueue().length)
  const summary = useLoad(() => (eventId ? api(`/api/stall/events/${eventId}/summary`) : Promise.resolve(null)), [eventId])
  const ev = events.data?.find((e) => String(e.id) === String(eventId))
  const total = cart.reduce((s, x) => s + x.p.selling_price * x.q, 0)

  useEffect(() => { if (!eventId && events.data?.[0]) setEventId(String(events.data[0].id)) }, [events.data, eventId])
  useEffect(() => { if (eventId) localStorage.setItem('sh_event', eventId) }, [eventId])
  useEffect(() => {
    if (pay === 'upi' && me.seller.upi_id && total > 0) {
      QRCode.toDataURL(upiLink(me.seller.upi_id, me.seller.business_name, total, 'Stall bill'), { width: 220, margin: 1 }).then(setUpiQR).catch(() => setUpiQR(''))
    } else setUpiQR('')
  }, [pay, total, me.seller])

  const flush = useCallback(async () => {
    const qd = readQueue(); if (!qd.length) return
    const left = []
    for (const b of qd) {
      try { await api('/api/stall/bills', { method: 'POST', body: b }) }
      catch (e) { if (e.status === 0) left.push(b); else toast(`An offline bill could not be saved: ${e.message}`, 'error') }
    }
    writeQueue(left); setQueued(left.length)
    if (left.length < qd.length) { toast(`${qd.length - left.length} offline bill(s) synced`); summary.reload(); prods.reload() }
  }, [toast, summary.reload, prods.reload])
  useEffect(() => { flush(); window.addEventListener('online', flush); return () => window.removeEventListener('online', flush) }, [flush])

  const add = (p) => {
    const have = cart.find((x) => x.p.id === p.id)?.q || 0
    if (have + 1 > p.store_available) { toast(`No more ${p.name} in store / stall stock. Transfer more in Inventory.`, 'error'); return }
    setCart(have ? cart.map((x) => (x.p.id === p.id ? { ...x, q: x.q + 1 } : x)) : [...cart, { p, q: 1 }])
  }
  const dec = (id) => setCart(cart.flatMap((x) => (x.p.id !== id ? [x] : x.q > 1 ? [{ ...x, q: x.q - 1 }] : [])))
  const lookup = async () => {
    const d = cust.phone.replace(/\D/g, ''); if (d.length < 10) return
    try { const [x] = await api(`/api/customers?phone=${d}`); if (x) setCust((c) => ({ ...c, name: x.name })) } catch { /* ignore */ }
  }

  const save = async () => {
    const phone = cust.phone.replace(/\D/g, '').slice(-10)
    if (phone.length !== 10) { toast('Add the customer\'s 10-digit WhatsApp number', 'error'); return }
    const body = { event_id: eventId ? Number(eventId) : null, customer: { name: cust.name, phone }, payment_method: pay,
      items: cart.map((x) => ({ product_id: x.p.id, quantity: x.q })), client_ref: newRef() }
    const win = window.open('', '_blank') // opened now so the browser does not block it
    setBusy(true)
    try {
      const o = await api('/api/stall/bills', { method: 'POST', body })
      const link = waLink(phone, billText(o, me.seller, ev))
      if (win) win.location.href = link; else window.location.href = link
      api(`/api/orders/${o.id}/bill-sent`, { method: 'POST' }).catch(() => {})
      toast(`Bill ${o.order_number} saved`)
      setCart([]); setCust({ phone: '', name: '' }); summary.reload(); prods.reload(); events.reload()
    } catch (e) {
      if (e instanceof ApiError && e.status === 0) {
        writeQueue([...readQueue(), body]); setQueued(readQueue().length)
        const draft = { order_number: '(number after sync)', items: cart.map((x) => ({ product_name: x.p.name, quantity: x.q, unit_price: x.p.selling_price })), total, payment_method: pay, customer_name: cust.name }
        const link = waLink(phone, billText(draft, me.seller, ev))
        if (win) win.location.href = link; else window.location.href = link
        toast('No internet. Bill saved on this phone and will sync automatically.')
        setCart([]); setCust({ phone: '', name: '' })
      } else { if (win) win.close(); toast(e.message, 'error') }
    } finally { setBusy(false) }
  }

  const list = (prods.data || []).filter((p) => !q || (p.name + p.code).toLowerCase().includes(q.toLowerCase()))
  return (
    <>
      <PageHead title="Stall billing" sub="Tap products, add the customer, send the bill on WhatsApp.">
        <select className="sel" value={eventId} onChange={(e) => setEventId(e.target.value)} aria-label="Event">
          <option value="">No event</option>
          {(events.data || []).map((e) => <option key={e.id} value={e.id}>{e.name} · {fdate(e.event_date)}</option>)}
        </select>
        <button className="b" onClick={() => setNewEv(true)}>+ New event</button>
      </PageHead>
      {queued > 0 && <div className="note-box warn">{queued} bill(s) saved offline. They sync when you are back online. <button className="link" onClick={flush}>Sync now</button></div>}
      <div className="g2">
        <div className="box"><h2>Tap to add</h2>
          <input className="search" type="search" placeholder="Search products" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search products" />
          <Loader state={prods}>{() => list.length ? <div className="pos">{list.map((p) => (
            <button key={p.id} className="pc" disabled={p.store_available < 1} onClick={() => add(p)}>
              <b>{p.name}</b>{inr(p.selling_price)} · {p.store_available} left</button>))}</div> : <Empty>No products.</Empty>}</Loader>
          <p className="muted small">Uses store / stall stock. Move pieces from online stock with Transfer in Inventory.</p>
        </div>
        <div className="box">
          <div className="bill">
            <div className="bill-h">{me.seller.business_name}</div>
            <div className="muted center small">{ev ? `${ev.name}${ev.place ? ', ' + ev.place : ''}` : 'Stall bill'} · {fdt(new Date())}</div>
            {cart.length === 0 ? <Empty>Tap products to add them.</Empty> : cart.map((x) => (
              <div className="ln" key={x.p.id}><span>{x.p.name} ×{x.q}</span>
                <span className="inline">{inr(x.p.selling_price * x.q)}<button className="icon-btn" onClick={() => dec(x.p.id)} aria-label={`Remove one ${x.p.name}`}>−</button></span></div>))}
            <div className="ln tot"><span>Total</span><span>{inr(total)}</span></div>
          </div>
          <div className="two mt"><Field label="WhatsApp number"><input inputMode="tel" value={cust.phone} onChange={(e) => setCust({ ...cust, phone: e.target.value })} onBlur={lookup} placeholder="98xxxxxxxx" /></Field>
            <Field label="Customer name"><input value={cust.name} onChange={(e) => setCust({ ...cust, name: e.target.value })} /></Field></div>
          <div className="seg" role="radiogroup" aria-label="Payment method">{['upi', 'cash', 'card'].map((m) => (
            <button key={m} role="radio" aria-checked={pay === m} className={pay === m ? 'on' : ''} onClick={() => setPay(m)}>{label(m)}</button>))}</div>
          {pay === 'upi' && (me.seller.upi_id ? (upiQR && <div className="upi"><img src={upiQR} alt="UPI QR code for the bill total" /><div className="small muted">Scan to pay {inr(total)} to {me.seller.upi_id}</div></div>)
            : <p className="muted small">Add your UPI ID in Settings to show a payment QR here.</p>)}
          <div className="acts mt"><button className="b wa" disabled={busy || !cart.length} onClick={save}>{busy ? 'Saving…' : 'Save and send on WhatsApp'}</button>
            <button className="b" onClick={() => setCart([])}>Clear</button></div>
        </div>
      </div>
      {eventId && <Loader state={summary}>{(s) => s && (
        <div className="box"><h2>{s.event.name} summary</h2>
          <div className="tiles">
            <div className="tile hi"><div className="l">Sales</div><div className="v">{inr(s.sales)}</div><div className="s">{s.bills} bills</div></div>
            <div className="tile"><div className="l">UPI</div><div className="v">{inr(s.upi)}</div><div className="s">Cash {inr(s.cash)} · Card {inr(s.card)}</div></div>
            <div className="tile"><div className="l">Pieces sold</div><div className="v">{s.items.reduce((a, b) => a + b.qty, 0)}</div><div className="s">{s.items.length} products</div></div>
            <div className="tile"><div className="l">New customers</div><div className="v">{s.new_customers}</div><div className="s">{s.event.qr_scans} QR scans</div></div>
          </div>
          {s.bill_list.length ? s.bill_list.map((b) => (
            <button className="row" key={b.id} onClick={() => go(`/orders/${b.id}`)}>
              <div className="m"><div className="t">{b.customer_name} <span className="sub">· {b.order_number}</span></div><div className="sub">{b.items_text} · {label(b.payment_method)} · {fdt(b.created_at)}</div></div>
              <div className="r"><div className="t">{inr(b.total)}</div>{b.bill_sent ? <Pill s="paid" text="Bill sent" /> : <Pill s="posting" text="Not sent" />}</div></button>))
            : <Empty>No bills yet for this event.</Empty>}
        </div>)}</Loader>}
      {newEv && <NewEvent onClose={() => setNewEv(false)} onDone={(e) => { setNewEv(false); events.reload(); setEventId(String(e.id)) }} />}
    </>
  )
}
