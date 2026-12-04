import { useMemo, useState } from 'react'
import { api, download } from '../api.js'
import { useApp } from '../App.jsx'
import { Empty, Field, Loader, PageHead, Pill, Sheet, useLoad, useToast } from '../components/ui.jsx'
import { fdt, inr, label } from '../util.js'

const lvl = (p, lid) => p.levels.find((l) => l.location_id === lid) || { quantity: 0, reserved: 0 }

function StockForm({ kind, data, preset, onClose, onDone }) {
  const toast = useToast()
  const { locations, products } = data
  const online = locations.find((l) => l.type === 'online')
  const store = locations.find((l) => l.type === 'store') || locations[1]
  const [f, setF] = useState({
    product_id: preset || products[0]?.id || '', location_id: online?.id, from: online?.id, to: store?.id, quantity: kind === 'transfer' ? 5 : 10, change: -1, note: '',
  })
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const save = async () => {
    try {
      if (kind === 'receive') await api('/api/inventory/receive', { method: 'POST', body: { product_id: +f.product_id, location_id: +f.location_id, quantity: +f.quantity, note: f.note } })
      if (kind === 'transfer') await api('/api/inventory/transfer', { method: 'POST', body: { product_id: +f.product_id, from_location_id: +f.from, to_location_id: +f.to, quantity: +f.quantity } })
      if (kind === 'adjust') await api('/api/inventory/adjust', { method: 'POST', body: { product_id: +f.product_id, location_id: +f.location_id, change: +f.change, note: f.note } })
      toast('Stock updated'); onDone()
    } catch (e) { toast(e.message, 'error') }
  }
  const prodSelect = (
    <Field label="Product"><select value={f.product_id} onChange={set('product_id')}>
      {products.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.code})</option>)}</select></Field>
  )
  const locSelect = (k, l) => (
    <Field label={l}><select value={f[k]} onChange={set(k)}>{locations.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
  )
  const titles = { receive: ['Receive stock', 'New pieces from your supplier or maker'], transfer: ['Transfer stock', 'For example, online → stall before an event, and back after'], adjust: ['Adjust stock', 'Damaged, lost or a count correction'] }
  return (
    <Sheet title={titles[kind][0]} sub={titles[kind][1]} onClose={onClose}>
      {prodSelect}
      {kind === 'transfer' ? <div className="two">{locSelect('from', 'From')}{locSelect('to', 'To')}</div> : locSelect('location_id', 'Location')}
      {kind === 'adjust'
        ? <div className="two"><Field label="Change (+ or −)" hint="−2 removes two pieces"><input type="number" value={f.change} onChange={set('change')} /></Field>
          <Field label="Reason"><input value={f.note} onChange={set('note')} placeholder="2 pieces damaged" /></Field></div>
        : <div className="two"><Field label="Pieces"><input type="number" min="1" inputMode="numeric" value={f.quantity} onChange={set('quantity')} /></Field>
          {kind === 'receive' && <Field label="Note"><input value={f.note} onChange={set('note')} placeholder="New batch from supplier" /></Field>}</div>}
      <div className="acts"><button className="b g" onClick={save}>Save</button><button className="b" onClick={onClose}>Cancel</button></div>
    </Sheet>
  )
}

function BulkUpload({ onClose, onDone }) {
  const toast = useToast()
  const [file, setFile] = useState(null)
  const [text, setText] = useState('')
  const [mode, setMode] = useState('add')
  const [preview, setPreview] = useState(null)
  const [busy, setBusy] = useState(false)
  const send = async (dry) => {
    const form = new FormData()
    if (file) form.append('file', file)
    form.append('text', text); form.append('mode', mode); form.append('dry_run', dry ? 'true' : 'false')
    setBusy(true)
    try {
      const r = await api('/api/inventory/bulk', { method: 'POST', form })
      if (dry) setPreview(r)
      else { toast(`Imported: ${r.imported.new} new, ${r.imported.updated} updated`); onDone() }
    } catch (e) { toast(e.message, 'error') } finally { setBusy(false) }
  }
  const ready = preview ? preview.counts.new + preview.counts.update : 0
  return (
    <Sheet wide title="Bulk upload inventory" sub="Add many products or update stock at once. Rows are matched by product code." onClose={onClose}>
      <div className="note-box">
        <b>Columns:</b> <code>code, name, category, selling_price, cost_price, online_qty, store_qty</code> (optional: description, low_stock_threshold).
        For an existing code you can leave name and prices empty to change only the stock.
        <div className="acts" style={{ marginTop: 8 }}><button className="b s" onClick={() => download('/api/inventory/template', 'inventory-template.csv')}>Download template</button></div>
      </div>
      <Field label="Upload CSV or Excel (.xlsx)"><input type="file" accept=".csv,.xlsx,text/csv" onChange={(e) => { setFile(e.target.files[0] || null); setPreview(null) }} /></Field>
      <Field label="Or paste rows (with header)"><textarea value={text} onChange={(e) => { setText(e.target.value); setPreview(null) }} placeholder={'code,name,category,selling_price,cost_price,online_qty,store_qty\nRG21,Rose gold ring,Rings,249,90,20,5'} /></Field>
      <Field label="If the code already exists"><select value={mode} onChange={(e) => { setMode(e.target.value); setPreview(null) }}>
        <option value="add">Add these quantities to current stock</option><option value="set">Replace stock with these quantities</option></select></Field>
      <button className="b p" disabled={busy || (!file && !text.trim())} onClick={() => send(true)}>Check rows</button>
      {preview && <div style={{ marginTop: 14 }}>
        <p className="muted">{preview.counts.new} new · {preview.counts.update} updates · {preview.counts.error} with errors (errors are skipped)</p>
        <table className="tbl stack"><thead><tr><th>Row</th><th>Code</th><th>Name</th><th className="nr">Online</th><th className="nr">Store</th><th>Result</th></tr></thead>
          <tbody>{preview.rows.map((r) => (
            <tr key={r.row}><td data-l="Row">{r.row}</td><td data-l="Code">{r.code}</td><td data-l="Name">{r.name}</td>
              <td data-l="Online" className="nr">{r.online_qty}</td><td data-l="Store" className="nr">{r.store_qty}</td>
              <td data-l="Result">{r.result === 'error' ? <Pill s="failed" text={'Fix: ' + r.errors.join(', ')} /> : <Pill s={r.result === 'new' ? 'live' : 'posting'} text={r.result === 'new' ? 'New' : 'Update'} />}</td></tr>
          ))}</tbody></table>
        {ready > 0 && <button className="b g full" style={{ marginTop: 12 }} disabled={busy} onClick={() => send(false)}>Import {ready} rows</button>}
      </div>}
    </Sheet>
  )
}

export default function Inventory() {
  const { isOwner } = useApp()
  const toast = useToast()
  const state = useLoad(() => api('/api/inventory'), [])
  const moves = useLoad(() => api('/api/inventory/movements?limit=25'), [])
  const [sheet, setSheet] = useState(null)
  const [q, setQ] = useState('')
  const [cat, setCat] = useState('')
  const [lowOnly, setLowOnly] = useState(false)
  const done = () => { setSheet(null); state.reload(); moves.reload() }

  return (
    <>
      <PageHead title="Inventory" sub="One stock record for online and offline selling, split by location.">
        <button className="b g" onClick={() => setSheet({ kind: 'receive' })}>+ Receive stock</button>
        <button className="b" onClick={() => setSheet({ kind: 'transfer' })}>Transfer</button>
        {isOwner && <button className="b" onClick={() => setSheet({ kind: 'adjust' })}>Adjust</button>}
        {isOwner && <button className="b" onClick={() => setSheet({ kind: 'bulk' })}>Bulk upload</button>}
        <button className="b" onClick={() => download('/api/inventory/export', 'inventory.csv').catch((e) => toast(e.message, 'error'))}>Export CSV</button>
      </PageHead>
      <Loader state={state}>{(d) => <InventoryBody d={d} q={q} setQ={setQ} cat={cat} setCat={setCat} lowOnly={lowOnly} setLowOnly={setLowOnly} setSheet={setSheet} />}</Loader>
      <div className="box"><h2>Stock movements</h2>
        <Loader state={moves}>{(m) => m.length ? m.map((x) => (
          <div className="row" key={x.id}>
            <div className="m"><div className="t">{x.product_name}</div><div className="sub">{label(x.reason)}{x.reference ? ` · ${x.reference}` : ''} · {x.location_name} · {fdt(x.created_at)}{x.user_name ? ` · ${x.user_name}` : ''}</div></div>
            <b className={x.change < 0 ? 'neg' : 'plus'}>{x.change > 0 ? '+' : ''}{x.change}</b>
          </div>)) : <Empty>Every stock change is logged here.</Empty>}</Loader>
      </div>
      {sheet?.kind === 'bulk' && <BulkUpload onClose={() => setSheet(null)} onDone={done} />}
      {sheet && sheet.kind !== 'bulk' && state.data && <StockForm kind={sheet.kind} preset={sheet.product} data={state.data} onClose={() => setSheet(null)} onDone={done} />}
    </>
  )
}

function InventoryBody({ d, q, setQ, cat, setCat, lowOnly, setLowOnly, setSheet }) {
  const { locations, products } = d
  const cats = useMemo(() => [...new Set(products.map((p) => p.category))].sort(), [products])
  const rowsData = products.map((p) => {
    const avail = p.levels.reduce((s, l) => s + l.quantity - l.reserved, 0)
    const onl = locations.filter((l) => l.type === 'online').reduce((s, l) => s + lvl(p, l.id).quantity - lvl(p, l.id).reserved, 0)
    return { ...p, avail, onl, total: p.levels.reduce((s, l) => s + l.quantity, 0), reserved: p.levels.reduce((s, l) => s + l.reserved, 0) }
  })
  const list = rowsData.filter((p) => (!q || (p.name + p.code).toLowerCase().includes(q.toLowerCase())) && (!cat || p.category === cat) && (!lowOnly || p.avail <= p.low_stock_threshold))
  const sum = (fn) => rowsData.reduce((s, p) => s + fn(p), 0)
  const typeSum = (t) => sum((p) => locations.filter((l) => (t === 'online' ? l.type === 'online' : l.type !== 'online')).reduce((s, l) => s + lvl(p, l.id).quantity - lvl(p, l.id).reserved, 0))
  return <>
    <div className="tiles">
      <div className="tile hi"><div className="l">Total pieces</div><div className="v">{sum((p) => p.total)}</div><div className="s">worth {inr(sum((p) => p.total * p.cost_price))} at cost</div></div>
      <div className="tile"><div className="l">Online available</div><div className="v">{typeSum('online')}</div><div className="s">shop, Instagram, WhatsApp</div></div>
      <div className="tile"><div className="l">Store / stall available</div><div className="v">{typeSum('store')}</div><div className="s">for stall billing</div></div>
      <div className="tile"><div className="l">Reserved</div><div className="v">{sum((p) => p.reserved)}</div><div className="s">in accepted orders</div></div>
    </div>
    <div className="box">
      <div className="filters">
        <input className="search" type="search" placeholder="Search name or code" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search stock" />
        <select value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Category"><option value="">All categories</option>{cats.map((c) => <option key={c}>{c}</option>)}</select>
        <label className="check"><input type="checkbox" checked={lowOnly} onChange={(e) => setLowOnly(e.target.checked)} /> Low stock only</label>
      </div>
      {list.length === 0 ? <Empty>No products match.</Empty> : (
        <table className="tbl stack">
          <thead><tr><th>Product</th>{locations.map((l) => <th key={l.id} className="nr">{l.name}</th>)}<th className="nr">Reserved</th><th className="nr">Total</th><th>Status</th><th></th></tr></thead>
          <tbody>{list.map((p) => (
            <tr key={p.id}>
              <td data-l="Product"><b>{p.name}</b><div className="sub">{p.code} · {p.category}</div></td>
              {locations.map((l) => <td key={l.id} data-l={l.name} className="nr">{lvl(p, l.id).quantity - lvl(p, l.id).reserved}</td>)}
              <td data-l="Reserved" className="nr">{p.reserved}</td>
              <td data-l="Total" className="nr"><b>{p.total}</b></td>
              <td data-l="Status">{p.avail <= p.low_stock_threshold ? <Pill s="low" text="Low" /> : p.onl <= 0 ? <Pill s="hidden" text="Hidden online" /> : <Pill s="ok" text="OK" />}</td>
              <td data-l=""><button className="b s" onClick={() => setSheet({ kind: 'receive', product: p.id })}>+ Add</button></td>
            </tr>))}</tbody>
        </table>)}
      <p className="muted small">Numbers show pieces available to sell. When online stock reaches 0, the product hides from your shop page.</p>
    </div>
  </>
}
