import { useState } from 'react'
import { api, download } from '../api.js'
import { Empty, Loader, PageHead, useLoad, useToast } from '../components/ui.jsx'
import { fdate, inr, label } from '../util.js'

const Bars = ({ rows, max, color = 'var(--gold)' }) => (
  <div className="bars">{rows.map((r) => (
    <div className="br" key={r.k}><span>{r.k}</span>
      <div className="track">{(r.parts || [[r.v, color]]).map(([v, c], i) => <i key={i} style={{ width: `${max ? (v / max) * 100 : 0}%`, background: c }} />)}</div>
      <span className="n">{r.label}</span></div>))}</div>
)

export default function Reports() {
  const toast = useToast()
  const [period, setPeriod] = useState('month')
  const state = useLoad(() => api(`/api/reports?period=${period}`), [period])
  return (
    <>
      <PageHead title="Reports" sub="Sales count delivered orders and stall bills.">
        <select className="sel" value={period} onChange={(e) => setPeriod(e.target.value)} aria-label="Period">
          <option value="month">This month</option><option value="30d">Last 30 days</option><option value="year">This year</option></select>
        <button className="b" onClick={() => download('/api/reports/orders.csv', 'orders.csv').catch((e) => toast(e.message, 'error'))}>Export orders</button>
        <button className="b" onClick={() => download('/api/inventory/export', 'inventory.csv').catch((e) => toast(e.message, 'error'))}>Export stock</button>
      </PageHead>
      <Loader state={state}>{(d) => {
        const mmax = Math.max(1, ...d.monthly.map((m) => Number(m.online) + Number(m.stall)))
        const smax = Math.max(1, ...d.by_source.map((x) => Number(x.amount)))
        const tmax = Math.max(1, ...d.top_products.map((x) => x.qty))
        const sm = d.summary
        return <>
          <div className="tiles">
            <div className="tile hi"><div className="l">Sales</div><div className="v">{inr(sm.revenue)}</div><div className="s">{sm.orders} orders · {sm.pieces} pieces</div></div>
            <div className="tile"><div className="l">Profit</div><div className="v">{inr(sm.profit)}</div><div className="s">{Number(sm.revenue) ? Math.round(sm.profit / sm.revenue * 100) : 0}% margin (before shipping)</div></div>
            <div className="tile"><div className="l">Customers</div><div className="v">{d.customers}</div><div className="s">{d.repeat_customers} bought more than once</div></div>
            <div className="tile"><div className="l">Average order</div><div className="v">{inr(sm.orders ? sm.revenue / sm.orders : 0)}</div><div className="s">items only</div></div>
          </div>
          <div className="box"><h2>Sales by month</h2>
            <div className="legend"><span><b style={{ background: 'var(--gold)' }} />Online orders</span><span><b style={{ background: '#1f8aae' }} />Stalls</span></div>
            <Bars max={mmax} rows={d.monthly.map((m) => ({ k: m.label, label: inr(Number(m.online) + Number(m.stall)), parts: [[Number(m.online), 'var(--gold)'], [Number(m.stall), '#1f8aae']] }))} /></div>
          <div className="g2">
            <div className="box"><h2>By source</h2>{d.by_source.length ? <Bars max={smax} color="var(--rose)" rows={d.by_source.map((x) => ({ k: label(x.source), v: Number(x.amount), label: inr(x.amount) }))} /> : <Empty>No sales in this period.</Empty>}</div>
            <div className="box"><h2>Best sellers</h2>{d.top_products.length ? <Bars max={tmax} rows={d.top_products.map((x) => ({ k: x.product_name, v: x.qty, label: `${x.qty} pcs` }))} /> : <Empty>No sales in this period.</Empty>}</div>
          </div>
          <div className="box"><h2>Best events</h2>{d.events.length ? d.events.map((e) => (
            <div className="row" key={e.name + e.event_date}><div className="m"><div className="t">{e.name}</div><div className="sub">{e.place} · {fdate(e.event_date)} · {e.bills} bills · {e.qr_scans} QR scans</div></div><div className="r t">{inr(e.sales)}</div></div>))
            : <Empty>No events yet.</Empty>}</div>
        </>
      }}</Loader>
    </>
  )
}
