import { useEffect, useState } from 'react'
import { api, download } from '../api.js'
import { go } from '../App.jsx'
import { Empty, Field, Loader, PageHead, Sheet, useLoad, useToast } from '../components/ui.jsx'
import { inr } from '../util.js'
import { NewOrderActions, OrderRow } from './Home.jsx'

const FILTERS = [['', 'All'], ['placed', 'New'], ['confirmed', 'Confirmed'], ['packed', 'Packed'], ['in_transit', 'In transit'],
  ['delivered', 'Delivered'], ['cancelled', 'Cancelled'], ['returned', 'Returned'], ['declined', 'Declined']]

export function ItemPicker({ products, items, setItems, stockKey = 'online_available', stockLabel = 'online' }) {
  const [pid, setPid] = useState('')
  const [qty, setQty] = useState(1)
  useEffect(() => { if (!pid && products[0]) setPid(String(products[0].id)) }, [products, pid])
  const add = () => {
    const p = products.find((x) => String(x.id) === String(pid)); if (!p) return
    const q = Math.max(1, parseInt(qty) || 1)
    const ex = items.find((x) => x.product.id === p.id)
    setItems(ex ? items.map((x) => (x === ex ? { ...x, quantity: x.quantity + q } : x)) : [...items, { product: p, quantity: q }])
    setQty(1)
  }
  return <>
    <div className="two">
      <Field label="Product"><select value={pid} onChange={(e) => setPid(e.target.value)}>
        {products.map((p) => <option key={p.id} value={p.id}>{p.name} · {inr(p.selling_price)} · {p[stockKey]} {stockLabel}</option>)}</select></Field>
      <Field label="Quantity"><div className="inline"><input type="number" min="1" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} />
        <button type="button" className="b s" onClick={add}>Add</button></div></Field>
    </div>
    <div className="cart">{items.length === 0 ? <Empty>No items yet.</Empty> : items.map((x, i) => (
      <div className="row" key={x.product.id}><div className="m">{x.product.name} ×{x.quantity}</div>
        <div className="r">{inr(x.product.selling_price * x.quantity)} <button type="button" className="icon-btn" aria-label="Remove" onClick={() => setItems(items.filter((_, j) => j !== i))}>✕</button></div></div>))}
    </div>
  </>
}

function NewOrder({ onClose, onDone }) {
  const toast = useToast()
  const prods = useLoad(() => api('/api/products'), [])
  const [c, setC] = useState({ phone: '', name: '', address: '', city: '', pincode: '' })
  const [o, setO] = useState({ source: 'whatsapp', shipping_fee: 60, payment_status: 'pending', payment_method: 'upi', advance_amount: 0, notes: '', auto_confirm: true })
  const [items, setItems] = useState([])
  const [busy, setBusy] = useState(false)
  const setc = (k) => (e) => setC({ ...c, [k]: e.target.value })
  const seto = (k) => (e) => setO({ ...o, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })
  const lookup = async () => {
    const digits = c.phone.replace(/\D/g, '')
    if (digits.length < 10) return
    try { const [x] = await api(`/api/customers?phone=${digits}`); if (x) setC({ phone: c.phone, name: x.name, address: x.address, city: x.city, pincode: x.pincode }) } catch { /* ignore */ }
  }
  const total = items.reduce((s, x) => s + x.product.selling_price * x.quantity, 0) + (Number(o.shipping_fee) || 0)
  const save = async () => {
    setBusy(true)
    try {
      const r = await api('/api/orders', { method: 'POST', body: { customer: c, ...o, shipping_fee: Number(o.shipping_fee) || 0, advance_amount: Number(o.advance_amount) || 0,
        payment_method: o.payment_status === 'pending' ? null : o.payment_method, items: items.map((x) => ({ product_id: x.product.id, quantity: x.quantity })) } })
      toast(`Order ${r.order_number} saved`); onDone(r)
    } catch (e) { toast(e.message, 'error') } finally { setBusy(false) }
  }
  return (
    <Sheet wide title="New order" sub="For orders from Instagram DMs, WhatsApp chats and phone calls" onClose={onClose}>
      <div className="g2">
        <div>
          <div className="two"><Field label="Customer phone" hint="Existing customers fill in automatically"><input inputMode="tel" value={c.phone} onChange={setc('phone')} onBlur={lookup} placeholder="98xxxxxxxx" /></Field>
            <Field label="Name"><input value={c.name} onChange={setc('name')} /></Field></div>
          <Field label="Address"><input value={c.address} onChange={setc('address')} /></Field>
          <div className="two"><Field label="City"><input value={c.city} onChange={setc('city')} /></Field><Field label="Pincode"><input inputMode="numeric" value={c.pincode} onChange={setc('pincode')} /></Field></div>
          <div className="two"><Field label="Came from"><select value={o.source} onChange={seto('source')}><option value="whatsapp">WhatsApp</option><option value="instagram">Instagram</option><option value="phone">Phone call</option></select></Field>
            <Field label="Shipping fee ₹"><input type="number" min="0" value={o.shipping_fee} onChange={seto('shipping_fee')} /></Field></div>
        </div>
        <div>
          <Loader state={prods}>{(list) => <ItemPicker products={list} items={items} setItems={setItems} />}</Loader>
          <div className="two"><Field label="Payment"><select value={o.payment_status} onChange={seto('payment_status')}><option value="pending">Pending</option><option value="advance">Advance paid</option><option value="paid">Fully paid</option></select></Field>
            {o.payment_status !== 'pending' && <Field label="Method"><select value={o.payment_method} onChange={seto('payment_method')}><option value="upi">UPI</option><option value="cash">Cash</option><option value="card">Card</option></select></Field>}</div>
          {o.payment_status === 'advance' && <Field label="Advance amount ₹"><input type="number" min="0" value={o.advance_amount} onChange={seto('advance_amount')} /></Field>}
          <Field label="Notes"><input value={o.notes} onChange={seto('notes')} placeholder="Gift wrap, deliver after 6 pm…" /></Field>
          <label className="check"><input type="checkbox" checked={o.auto_confirm} onChange={seto('auto_confirm')} /> Confirm now and reserve stock</label>
          <p className="total-line">Total <b>{inr(total)}</b></p>
        </div>
      </div>
      <div className="acts"><button className="b g" disabled={busy || !items.length} onClick={save}>{busy ? 'Saving…' : 'Save order'}</button><button className="b" onClick={onClose}>Cancel</button></div>
    </Sheet>
  )
}

export default function Orders({ initialStatus }) {
  const toast = useToast()
  const [status, setStatus] = useState(initialStatus)
  const [q, setQ] = useState('')
  const [creating, setCreating] = useState(() => window.location.hash.includes('new=1'))
  const list = useLoad(() => api(`/api/orders?status=${status}&q=${encodeURIComponent(q)}`), [status, q])
  const counts = useLoad(() => api('/api/orders/counts'), [])
  useEffect(() => {
    const f = () => { list.reload(); counts.reload() }
    window.addEventListener('sh-refresh', f); return () => window.removeEventListener('sh-refresh', f)
  }, [list.reload, counts.reload])
  const n = (k) => {
    const c = counts.data || {}
    if (!k) return Object.values(c).reduce((a, b) => a + b, 0)
    return k === 'in_transit' ? (c.shipped || 0) + (c.out_for_delivery || 0) : c[k] || 0
  }
  const reload = () => { list.reload(); counts.reload() }
  return (
    <>
      <PageHead title="Orders" sub="Orders from your shop page, Instagram, WhatsApp and phone calls.">
        <button className="b g" onClick={() => setCreating(true)}>+ New order</button>
        <button className="b" onClick={() => download('/api/reports/orders.csv', 'orders.csv').catch((e) => toast(e.message, 'error'))}>Export CSV</button>
      </PageHead>
      <div className="chips">{FILTERS.map(([k, l]) => (
        <button key={k} className={`chip ${status === k ? 'on' : ''}`} onClick={() => setStatus(k)}>{l} {counts.data ? n(k) : ''}</button>))}</div>
      <input className="search" type="search" placeholder="Search name, phone, order number, tracking ID or product" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search orders" />
      <div className="box"><Loader state={list}>{(rows) => rows.length === 0 ? <Empty>No orders here.</Empty>
        : rows.map((o) => (o.status === 'placed' ? <NewOrderActions key={o.id} o={o} onDone={reload} /> : <OrderRow key={o.id} o={o} />))}</Loader></div>
      {creating && <NewOrder onClose={() => { setCreating(false); window.history.replaceState(null, '', '#/orders') }} onDone={(r) => { setCreating(false); go(`/orders/${r.id}`) }} />}
    </>
  )
}
