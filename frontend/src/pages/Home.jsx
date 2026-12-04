import { useEffect, useState } from 'react'
import { api } from '../api.js'
import { go, useApp } from '../App.jsx'
import { Empty, Loader, PageHead, Pill, Sheet, useLoad, useToast } from '../components/ui.jsx'
import { fdt, inr, label, waLink } from '../util.js'

export function OrderRow({ o }) {
  const delayed = ['shipped', 'out_for_delivery'].includes(o.status) && o.expected_delivery && new Date(o.expected_delivery) < new Date(new Date().toDateString())
  return (
    <button className="row" onClick={() => go(`/orders/${o.id}`)}>
      <div className="m">
        <div className="t">{o.customer_name || 'Customer'} <span className="sub">· {o.order_number}</span></div>
        <div className="sub">{o.items_text}</div>
        <div className="sub">{fdt(o.created_at)} · {label(o.source)}</div>
      </div>
      <div className="r">
        <div className="t">{inr(o.total)}</div>
        <Pill s={delayed ? 'delayed' : o.status} text={delayed ? 'Delayed' : undefined} /> <Pill s={o.payment_status} />
      </div>
    </button>
  )
}

export function NewOrderActions({ o, onDone }) {
  const toast = useToast()
  const { pollNotif, me } = useApp()
  const [decline, setDecline] = useState(false)
  const [reason, setReason] = useState('Sorry, this item is out of stock')
  const accept = async () => {
    try { await api(`/api/orders/${o.id}/accept`, { method: 'POST' }); toast(`${o.order_number} confirmed. Stock reserved.`); onDone(); pollNotif() }
    catch (e) { toast(e.message, 'error') }
  }
  const doDecline = async (sendMsg) => {
    // open WhatsApp first, inside the tap, so the browser does not block it
    if (sendMsg) window.open(waLink(o.customer_phone, `Hi ${o.customer_name}, about your ${me.seller.business_name} order ${o.order_number}: ${reason}. Sorry for the trouble!`), '_blank')
    try {
      await api(`/api/orders/${o.id}/status`, { method: 'POST', body: { status: 'declined', note: reason } })
      setDecline(false); toast('Order declined'); onDone(); pollNotif()
    } catch (e) { toast(e.message, 'error') }
  }
  return (
    <div className="row">
      <div className="m" onClick={() => go(`/orders/${o.id}`)} style={{ cursor: 'pointer' }}>
        <div className="t">{o.customer_name} <Pill s="placed" /></div>
        <div className="sub">{o.items_text} · {inr(o.total)}</div>
        <div className="sub">{o.order_number} · {label(o.source)} · {fdt(o.created_at)}</div>
      </div>
      <div className="acts end">
        <button className="b g s" onClick={accept}>Accept</button>
        <button className="b s" onClick={() => setDecline(true)}>Decline</button>
      </div>
      {decline && (
        <Sheet title={`Decline ${o.order_number}`} sub="Tell the customer why" onClose={() => setDecline(false)}>
          <label className="field"><span>Reason</span><input value={reason} onChange={(e) => setReason(e.target.value)} /></label>
          <div className="acts">
            <button className="b wa" onClick={() => doDecline(true)}>Decline and message on WhatsApp</button>
            <button className="b" onClick={() => doDecline(false)}>Decline only</button>
          </div>
        </Sheet>
      )}
    </div>
  )
}

export default function Home() {
  const { me } = useApp()
  const state = useLoad(() => api('/api/dashboard'), [])
  useEffect(() => {
    const f = () => state.reload()
    window.addEventListener('sh-refresh', f)
    return () => window.removeEventListener('sh-refresh', f)
  }, [state.reload])

  return (
    <>
      <PageHead title={`Hello, ${me.user.name.split(' ')[0]}`}
        sub={new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}>
        <a className="b g" href="#/products?new=1">+ Add product</a>
        <a className="b" href="#/orders?new=1">+ New order</a>
        <a className="b" href="#/stall">Stall billing</a>
      </PageHead>
      <Loader state={state}>{(d) => {
        const ch = Number(d.sales_last_month_same_days) ? Math.round((d.sales_month - d.sales_last_month_same_days) / d.sales_last_month_same_days * 100) : null
        return <>
          <div className="tiles">
            <div className="tile hi"><div className="l">Sales this month</div><div className="v">{inr(d.sales_month)}</div>
              <div className="s">{ch === null ? `Today ${inr(d.sales_today)}` : `${ch >= 0 ? '▲' : '▼'} ${Math.abs(ch)}% vs same days last month`}</div></div>
            <button className="tile" onClick={() => go('/orders?status=placed')}><div className="l">New orders</div><div className="v">{d.new_orders}</div><div className="s">waiting for you</div></button>
            <button className="tile" onClick={() => go('/orders?status=in_transit')}><div className="l">In transit</div><div className="v">{d.in_transit}</div><div className="s">{d.delayed ? `${d.delayed} delayed` : 'all on time'}</div></button>
            <div className="tile"><div className="l">Payments due</div><div className="v">{inr(d.payments_due)}</div><div className="s">{d.to_ship} orders to pack and ship</div></div>
          </div>
          <div className="g2">
            <div>
              <div className="box"><h2>New order alerts</h2>
                {d.new_order_list.length ? d.new_order_list.map((o) => <NewOrderActions key={o.id} o={o} onDone={state.reload} />)
                  : <Empty>No new orders. You're all caught up.</Empty>}
              </div>
              <div className="box"><h2>Latest orders <a href="#/orders">See all</a></h2>
                {d.recent.length ? d.recent.map((o) => <OrderRow key={o.id} o={o} />) : <Empty>No orders yet.</Empty>}
              </div>
            </div>
            <div className="box"><h2>Low stock <a href="#/inventory">Inventory</a></h2>
              {d.low_stock.length ? d.low_stock.map((p) => (
                <div className="row" key={p.id}><div className="m"><div className="t">{p.name}</div><div className="sub">{p.code}</div></div>
                  <Pill s="low" text={`${p.available} left`} /></div>
              )) : <Empty>Everything is well stocked.</Empty>}
            </div>
          </div>
        </>
      }}</Loader>
    </>
  )
}
