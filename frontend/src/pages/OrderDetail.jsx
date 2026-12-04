import { useState } from 'react'
import { api } from '../api.js'
import { useApp } from '../App.jsx'
import { Field, Loader, PageHead, Pill, useLoad, useToast } from '../components/ui.jsx'
import { addDaysISO, COURIERS, FLOW, fdate, fdt, inr, label, trackLink, waLink } from '../util.js'
import { billText } from './Stall.jsx'

export function updateText(o, seller) {
  const s = o.shipment
  let t = `Hi ${o.customer_name || ''}, your ${seller.business_name} order ${o.order_number} is now: ${label(o.status)}.`
  if (s && ['shipped', 'out_for_delivery'].includes(o.status)) {
    t += `\nCourier: ${s.courier_name}\nTracking ID: ${s.tracking_id}`
    if (s.tracking_url) t += `\nTrack: ${s.tracking_url}`
    if (s.expected_delivery) t += `\nExpected by ${fdate(s.expected_delivery)}`
  }
  if (o.status === 'delivered') t += '\nThank you for shopping with us! We would love your feedback.'
  return t
}

export default function OrderDetail({ id }) {
  const toast = useToast()
  const { me, pollNotif } = useApp()
  const state = useLoad(() => api(`/api/orders/${id}`), [id])
  const [ship, setShip] = useState({ courier_name: 'DTDC', tracking_id: '', tracking_url: '', expected_delivery: addDaysISO(4) })
  const [paid, setPaid] = useState(true)
  const [busy, setBusy] = useState(false)

  const act = async (path, body, msg) => {
    setBusy(true)
    try { await api(`/api/orders/${id}/${path}`, { method: 'POST', body }); toast(msg); state.reload(); pollNotif() }
    catch (e) { toast(e.message, 'error') } finally { setBusy(false) }
  }
  const setStatus = (status, extra = {}) => act('status', { status, ...extra }, `Marked as ${label(status)}`)

  return (
    <Loader state={state}>{(o) => {
      const stall = o.source === 'stall'
      const idx = FLOW.indexOf(o.status)
      const next = idx >= 0 && idx < FLOW.length - 1 ? FLOW[idx + 1] : null
      const evAt = (s) => o.events.filter((e) => e.status === s).slice(-1)[0]
      const due = o.payment_status === 'paid' ? 0 : o.total - (o.payment_status === 'advance' ? o.advance_amount : 0)
      return <>
        <PageHead title={`${o.order_number} · ${o.customer_name || 'Customer'}`} sub={`${label(o.source)} · ${fdt(o.created_at)}`}>
          <a className="b" href={stall ? '#/stall' : '#/orders'}>← Back</a>
          {o.customer_phone && <a className="b wa" href={waLink(o.customer_phone, stall ? billText(o, me.seller) : updateText(o, me.seller))} target="_blank" rel="noreferrer"
            onClick={() => stall && api(`/api/orders/${id}/bill-sent`, { method: 'POST' }).catch(() => {})}>
            {stall ? 'Send bill on WhatsApp' : 'Send update on WhatsApp'}</a>}
        </PageHead>
        <div className="g2">
          <div>
            <div className="box"><h2>Status <Pill s={o.status} /></h2>
              {!stall && <ol className="tl">{FLOW.map((s, i) => {
                const e = evAt(s)
                return <li key={s} className={`${i <= idx ? 'done' : ''} ${i === idx + 1 && idx >= 0 ? 'cur' : ''}`}><span className="dot" />
                  <div className="t">{label(s)}</div><div className="sub">{e ? `${fdt(e.created_at)}${e.note ? ' · ' + e.note : ''}${e.user_name ? ' · ' + e.user_name : ''}` : 'Pending'}</div></li>
              })}</ol>}
              {['cancelled', 'returned', 'declined'].includes(o.status) && <p className="err">This order was {label(o.status).toLowerCase()}. {evAt(o.status)?.note}</p>}

              {o.status === 'placed' && <div className="acts">
                <button className="b g" disabled={busy} onClick={() => act('accept', undefined, 'Confirmed. Stock reserved.')}>Accept and reserve stock</button>
                <button className="b" disabled={busy} onClick={() => setStatus('declined', { note: 'Declined by seller' })}>Decline</button></div>}
              {next === 'shipped' && <div className="ship-form">
                <div className="two"><Field label="Courier"><select value={ship.courier_name} onChange={(e) => setShip({ ...ship, courier_name: e.target.value })}>{COURIERS.map((c) => <option key={c}>{c}</option>)}</select></Field>
                  <Field label="Tracking ID"><input value={ship.tracking_id} onChange={(e) => setShip({ ...ship, tracking_id: e.target.value })} autoComplete="off" /></Field></div>
                <div className="two"><Field label="Expected delivery"><input type="date" value={ship.expected_delivery} onChange={(e) => setShip({ ...ship, expected_delivery: e.target.value })} /></Field>
                  <Field label="Tracking link (optional)"><input value={ship.tracking_url} onChange={(e) => setShip({ ...ship, tracking_url: e.target.value })} placeholder="https://" /></Field></div>
              </div>}
              {next === 'delivered' && o.payment_status !== 'paid' && <label className="check"><input type="checkbox" checked={paid} onChange={(e) => setPaid(e.target.checked)} /> Payment of {inr(due)} received</label>}
              {next && o.status !== 'placed' && <div className="acts">
                <button className="b p" disabled={busy} onClick={() => setStatus(next, next === 'shipped' ? ship : next === 'delivered' ? { mark_paid: paid } : {})}>Mark as {label(next)}</button>
                {['confirmed', 'packed'].includes(o.status) && <button className="b d" disabled={busy} onClick={() => window.confirm('Cancel this order? Reserved stock goes back.') && setStatus('cancelled', { note: 'Cancelled by seller' })}>Cancel order</button>}
              </div>}
              {!stall && ['shipped', 'out_for_delivery', 'delivered'].includes(o.status) && <button className="b d s mt" disabled={busy}
                onClick={() => window.confirm('Mark as returned? The pieces go back into online stock.') && setStatus('returned', { note: 'Returned' })}>Mark as returned</button>}
            </div>
            {o.shipment && <div className="box"><h2>Shipment</h2>
              <div className="kv"><span>Courier</span><b>{o.shipment.courier_name}</b><span>Tracking ID</span><b>{o.shipment.tracking_id}</b>
                <span>Shipped</span><b>{fdt(o.shipment.shipped_at)}</b><span>Expected</span><b>{fdate(o.shipment.expected_delivery) || '—'}</b></div>
              <a className="b s" href={o.shipment.tracking_url || trackLink(o.shipment.courier_name, o.shipment.tracking_id)} target="_blank" rel="noreferrer">Track parcel</a>
            </div>}
          </div>
          <div>
            <div className="box"><h2>Items</h2>
              {o.items.map((i) => <div className="row" key={i.id}><div className="m">{i.product_name} ×{i.quantity}</div><div className="r">{inr(i.unit_price * i.quantity)}</div></div>)}
              {Number(o.shipping_fee) > 0 && <div className="row"><div className="m">Shipping</div><div className="r">{inr(o.shipping_fee)}</div></div>}
              <div className="row"><div className="m t">Total</div><div className="r t">{inr(o.total)}</div></div>
              {o.notes && !o.notes.startsWith('ref:') && <p className="muted">Note: {o.notes}</p>}
            </div>
            <Payment o={o} onSaved={state.reload} />
            {o.customer && <div className="box"><h2>Customer</h2>
              <div className="kv"><span>Name</span><b>{o.customer.name}</b><span>Phone</span><b>+91 {o.customer.phone}</b>
                {o.customer.address && <><span>Address</span><b>{[o.customer.address, o.customer.city, o.customer.pincode].filter(Boolean).join(', ')}</b></>}</div>
              <div className="acts"><a className="b s wa" href={waLink(o.customer.phone, `Hi ${o.customer.name}, `)} target="_blank" rel="noreferrer">WhatsApp</a>
                <a className="b s" href={`tel:+91${o.customer.phone}`}>Call</a></div>
            </div>}
          </div>
        </div>
      </>
    }}</Loader>
  )
}

function Payment({ o, onSaved }) {
  const toast = useToast()
  const [f, setF] = useState({ payment_status: o.payment_status, payment_method: o.payment_method || 'upi', advance_amount: o.advance_amount })
  const save = async () => {
    try { await api(`/api/orders/${o.id}/payment`, { method: 'POST', body: { ...f, advance_amount: Number(f.advance_amount) || 0 } }); toast('Payment updated'); onSaved() }
    catch (e) { toast(e.message, 'error') }
  }
  if (o.source === 'stall') return <div className="box"><h2>Payment</h2><p><Pill s="paid" /> {label(o.payment_method)}</p></div>
  return (
    <div className="box"><h2>Payment <Pill s={o.payment_status} /></h2>
      <div className="two"><Field label="Status"><select value={f.payment_status} onChange={(e) => setF({ ...f, payment_status: e.target.value })}>
        <option value="pending">Pending</option><option value="advance">Advance paid</option><option value="paid">Fully paid</option></select></Field>
        <Field label="Method"><select value={f.payment_method} onChange={(e) => setF({ ...f, payment_method: e.target.value })}><option value="upi">UPI</option><option value="cash">Cash</option><option value="card">Card</option></select></Field></div>
      {f.payment_status === 'advance' && <Field label="Advance received ₹"><input type="number" min="0" value={f.advance_amount} onChange={(e) => setF({ ...f, advance_amount: e.target.value })} /></Field>}
      <button className="b s" onClick={save}>Save payment</button>
    </div>
  )
}
