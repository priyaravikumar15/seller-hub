import { useEffect, useState } from 'react'
import { api, img } from '../api.js'
import { Empty, Field, Sheet, ToastProvider, useToast } from '../components/ui.jsx'
import { inr, waLink } from '../util.js'

function ShopInner({ slug, refCode }) {
  const toast = useToast()
  const [data, setData] = useState(null)
  const [err, setErr] = useState('')
  const [cat, setCat] = useState('')
  const [cart, setCart] = useState(() => { try { return JSON.parse(localStorage.getItem('cart_' + slug)) || {} } catch { return {} } })
  const [view, setView] = useState(null)
  const [checkout, setCheckout] = useState(false)
  const [done, setDone] = useState(null)
  const [f, setF] = useState({ name: '', phone: '', address: '', city: '', pincode: '', note: '' })
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const key = `scan_${slug}_${refCode}`
    const countScan = refCode && !sessionStorage.getItem(key)
    api(`/api/public/shop/${slug}${countScan ? `?ref=${encodeURIComponent(refCode)}` : ''}`, { auth: false })
      .then((d) => { setData(d); document.title = d.seller.business_name; if (countScan) sessionStorage.setItem(key, '1') })
      .catch((e) => setErr(e.message))
  }, [slug, refCode])
  useEffect(() => { localStorage.setItem('cart_' + slug, JSON.stringify(cart)) }, [cart, slug])

  if (err) return <div className="shop"><div className="box"><Empty>{err}</Empty></div></div>
  if (!data) return <div className="boot">Loading shop…</div>
  const { seller, products } = data
  const byId = Object.fromEntries(products.map((p) => [p.id, p]))
  const lines = Object.entries(cart).filter(([id]) => byId[id]).map(([id, q]) => ({ p: byId[id], q: Math.min(q, byId[id].available) }))
  const total = lines.reduce((s, x) => s + x.p.selling_price * x.q, 0)
  const count = lines.reduce((s, x) => s + x.q, 0)
  const cats = [...new Set(products.map((p) => p.category))]
  const add = (p, n = 1) => {
    const q = Math.max(0, Math.min(p.available, (cart[p.id] || 0) + n))
    const c = { ...cart }; if (q) c[p.id] = q; else delete c[p.id]
    setCart(c); if (n > 0) toast(`Added ${p.name}`)
  }
  const place = async (e) => {
    e.preventDefault(); setBusy(true)
    try {
      const r = await api(`/api/public/shop/${slug}/orders`, { method: 'POST', auth: false, body: { ...f, items: lines.map((x) => ({ product_id: x.p.id, quantity: x.q })) } })
      setDone({ ...r, lines, total }); setCart({}); setCheckout(false)
    } catch (x) { toast(x.message, 'error') } finally { setBusy(false) }
  }

  if (done) {
    const msg = `Hi ${seller.business_name}, I placed order ${done.order_number} on your shop page:\n${done.lines.map((x) => `${x.p.name} x${x.q}`).join('\n')}\nTotal ${inr(done.total)}. Name: ${f.name}`
    return (
      <div className="shop"><div className="box center done">
        <h1>Thank you, {f.name.split(' ')[0]}!</h1>
        <p>Your order <b>{done.order_number}</b> for {inr(done.total)} has been sent to {seller.business_name}. They will confirm it with you on WhatsApp, including shipping and payment details.</p>
        {seller.whatsapp_number && <a className="b wa" href={waLink(seller.whatsapp_number, msg)} target="_blank" rel="noreferrer">Message {seller.business_name} on WhatsApp</a>}
        <button className="b mt" onClick={() => setDone(null)}>Continue shopping</button>
      </div></div>
    )
  }

  return (
    <div className="shop">
      <header className="shop-head">
        <div><h1>{seller.business_name}</h1><p>{seller.address}</p></div>
        <div className="acts">
          {seller.whatsapp_number && <a className="b wa s" href={waLink(seller.whatsapp_number, `Hi ${seller.business_name}, `)} target="_blank" rel="noreferrer">WhatsApp</a>}
          {seller.instagram_handle && <a className="b s" href={`https://instagram.com/${seller.instagram_handle}`} target="_blank" rel="noreferrer">Instagram</a>}
        </div>
      </header>
      {cats.length > 1 && <div className="chips"><button className={`chip ${!cat ? 'on' : ''}`} onClick={() => setCat('')}>All</button>
        {cats.map((c) => <button key={c} className={`chip ${cat === c ? 'on' : ''}`} onClick={() => setCat(c)}>{c}</button>)}</div>}
      {products.length === 0 ? <div className="box"><Empty>New collection coming soon. Message us on WhatsApp.</Empty></div> : (
        <div className="pgrid">{products.filter((p) => !cat || p.category === cat).map((p) => (
          <div key={p.id} className="pcard">
            <button className="pimg" onClick={() => setView(p)} style={p.photo_urls[0] ? { backgroundImage: `url("${img(p.photo_urls[0])}")` } : undefined} aria-label={`View ${p.name}`}>{!p.photo_urls[0] && p.category}</button>
            <div className="pbody"><div className="t">{p.name}</div><div className="price">{inr(p.selling_price)}</div>
              {p.available <= 3 && <div className="sub warn-t">Only {p.available} left</div>}
              {cart[p.id] ? <div className="qty"><button onClick={() => add(p, -1)} aria-label="One less">−</button><b>{cart[p.id]}</b><button onClick={() => add(p, 1)} aria-label="One more">+</button></div>
                : <button className="b g s full" onClick={() => add(p)}>Add to cart</button>}</div>
          </div>))}</div>)}
      {count > 0 && <button className="cart-bar" onClick={() => setCheckout(true)}>{count} item{count > 1 ? 's' : ''} · {inr(total)} <b>Checkout →</b></button>}
      {view && <Sheet title={view.name} onClose={() => setView(null)}>
        {view.photo_urls.map((u) => <img key={u} className="big-img" src={img(u)} alt={view.name} />)}
        <p className="price">{inr(view.selling_price)}</p>{view.description && <p>{view.description}</p>}
        <button className="b g full" onClick={() => { add(view); setView(null) }}>Add to cart</button>
      </Sheet>}
      {checkout && <Sheet title="Checkout" sub="Pay after the seller confirms your order on WhatsApp" onClose={() => setCheckout(false)}>
        <form onSubmit={place}>
          {lines.map((x) => <div className="row" key={x.p.id}><div className="m">{x.p.name} ×{x.q}</div><div className="r">{inr(x.p.selling_price * x.q)}</div></div>)}
          <div className="row"><div className="m t">Total</div><div className="r t">{inr(total)}</div></div>
          <p className="muted small">Shipping charges, if any, are confirmed by the seller.</p>
          <div className="two"><Field label="Name"><input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoComplete="name" /></Field>
            <Field label="WhatsApp number"><input required inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} autoComplete="tel" placeholder="98xxxxxxxx" /></Field></div>
          <Field label="Address"><input required minLength={5} value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} autoComplete="street-address" /></Field>
          <div className="two"><Field label="City"><input value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} /></Field>
            <Field label="Pincode"><input inputMode="numeric" value={f.pincode} onChange={(e) => setF({ ...f, pincode: e.target.value })} /></Field></div>
          <Field label="Note (optional)"><input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
          <button className="b g full" disabled={busy}>{busy ? 'Placing order…' : `Place order · ${inr(total)}`}</button>
        </form>
      </Sheet>}
      <footer className="shop-foot">Powered by Seller Hub</footer>
    </div>
  )
}

export default function Shop(props) {
  return <ToastProvider><ShopInner {...props} /></ToastProvider>
}
