import { useEffect, useState } from 'react'
import { api, img } from '../api.js'
import { useApp } from '../App.jsx'
import { Empty, Field, Loader, PageHead, Pill, Sheet, useLoad, useToast } from '../components/ui.jsx'
import { compressImage, inr, label, makeCaption, shopUrl, waLink } from '../util.js'

const CHANNELS = [
  ['shop', 'Shop page', 'Customers can order from your shop link'],
  ['instagram', 'Instagram post', 'Posts the first photo and caption to your business account'],
  ['whatsapp_catalog', 'WhatsApp catalogue', 'Adds the product to your WhatsApp Business catalogue'],
]
const CATS = ['Earrings', 'Necklace', 'Bangles', 'Rings', 'Chains', 'Anklets', 'Hair', 'Nose pins', 'Other']

async function shareToWhatsApp(p, seller) {
  const text = makeCaption(p, seller)
  try {
    if (p.photo_urls?.[0] && navigator.canShare) {
      const blob = await (await fetch(img(p.photo_urls[0]))).blob()
      const file = new File([blob], `${p.code}.jpg`, { type: blob.type || 'image/jpeg' })
      if (navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], text }); return }
    }
    if (navigator.share) { await navigator.share({ text }); return }
  } catch (e) { if (e.name === 'AbortError') return }
  window.open(waLink('', text), '_blank')
}

function Editor({ product, onClose, onSaved }) {
  const toast = useToast()
  const { me } = useApp()
  const isNew = !product
  const [f, setF] = useState(product ? { ...product, selling_price: String(product.selling_price), cost_price: String(product.cost_price) }
    : { code: '', name: '', category: 'Earrings', description: '', selling_price: '', cost_price: '', low_stock_threshold: 5, online_qty: 10, store_qty: 0, is_live: true })
  const [files, setFiles] = useState([])
  const [photos, setPhotos] = useState(product?.photo_urls || [])
  const [chans, setChans] = useState(() => { try { return JSON.parse(localStorage.getItem('sh_channels')) || ['shop', 'instagram', 'whatsapp_catalog'] } catch { return ['shop'] } })
  const [caption, setCaption] = useState('')
  const [edited, setEdited] = useState(false)
  const [status, setStatus] = useState({})
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(product)
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })
  useEffect(() => { if (!edited) setCaption(makeCaption(f, me.seller)) }, [f.name, f.selling_price, f.description, edited, me.seller])
  const previews = [...photos.map(img), ...files.map((x) => URL.createObjectURL(x))]

  const save = async (publish) => {
    if (!f.name.trim() || !(Number(f.selling_price) > 0)) { toast('Add a product name and selling price', 'error'); return }
    setBusy(true)
    try {
      const body = { code: f.code || '', name: f.name, category: f.category, description: f.description || '', selling_price: Number(f.selling_price),
        cost_price: Number(f.cost_price) || 0, low_stock_threshold: Number(f.low_stock_threshold) || 0, is_live: publish ? chans.includes('shop') || f.is_live : f.is_live }
      let p = isNew && !saved ? await api('/api/products', { method: 'POST', body: { ...body, online_qty: Number(f.online_qty) || 0, store_qty: Number(f.store_qty) || 0 } })
        : await api(`/api/products/${saved.id}`, { method: 'PUT', body })
      for (const file of files) {
        const form = new FormData(); form.append('file', await compressImage(file))
        p = await api(`/api/products/${p.id}/photos`, { method: 'POST', form })
      }
      setFiles([]); setPhotos(p.photo_urls); setSaved(p); setF((x) => ({ ...x, code: p.code }))
      if (publish && chans.length) {
        localStorage.setItem('sh_channels', JSON.stringify(chans))
        setStatus(Object.fromEntries(chans.map((c) => [c, { status: 'posting' }])))
        const r = await api(`/api/products/${p.id}/publish`, { method: 'POST', body: { channels: chans, caption } })
        setStatus(Object.fromEntries(r.results.map((x) => [x.channel, x])))
        const failed = r.results.filter((x) => x.status === 'failed')
        toast(failed.length ? `Saved. ${failed.length} channel(s) failed. See details.` : `${p.name} published`, failed.length ? 'error' : 'info')
        p = r.product
      } else toast('Product saved')
      onSaved(p)
    } catch (e) { toast(e.message, 'error'); setStatus({}) } finally { setBusy(false) }
  }
  const removePhoto = async (i) => {
    try { const p = await api(`/api/products/${saved.id}/photos/${i}`, { method: 'DELETE' }); setPhotos(p.photo_urls); onSaved(p) } catch (e) { toast(e.message, 'error') }
  }
  const del = async () => {
    if (!saved || !window.confirm(`Delete ${saved.name}? Its stock history is removed too.`)) return
    try { await api(`/api/products/${saved.id}`, { method: 'DELETE' }); toast('Product deleted'); onSaved(null); onClose() } catch (e) { toast(e.message, 'error') }
  }

  return (
    <Sheet wide title={isNew && !saved ? 'Add product' : `Edit ${saved.name}`} sub="Add once. Publish to your shop page, Instagram and WhatsApp together." onClose={onClose}>
      <div className="g2">
        <div>
          <Field label="Photos (up to 5)"><input type="file" accept="image/*" multiple onChange={(e) => setFiles([...files, ...e.target.files].slice(0, 5 - photos.length))} /></Field>
          {previews.length > 0 && <div className="thumbs">{previews.map((u, i) => (
            <div key={u} className="thumb" style={{ backgroundImage: `url("${u}")` }}>
              {i < photos.length && <button className="x" onClick={() => removePhoto(i)} aria-label="Remove photo">✕</button>}
            </div>))}</div>}
          <div className="two"><Field label="Product name"><input value={f.name} onChange={set('name')} placeholder="Kundan drop earrings" /></Field>
            <Field label="Category"><select value={f.category} onChange={set('category')}>{[...new Set([...CATS, f.category])].map((c) => <option key={c}>{c}</option>)}</select></Field></div>
          <div className="two"><Field label="Selling price ₹"><input type="number" inputMode="decimal" value={f.selling_price} onChange={set('selling_price')} /></Field>
            <Field label="Cost price ₹" hint="Used for profit reports"><input type="number" inputMode="decimal" value={f.cost_price} onChange={set('cost_price')} /></Field></div>
          {isNew && !saved && <div className="two"><Field label="Online stock"><input type="number" min="0" inputMode="numeric" value={f.online_qty} onChange={set('online_qty')} /></Field>
            <Field label="Store / stall stock"><input type="number" min="0" inputMode="numeric" value={f.store_qty} onChange={set('store_qty')} /></Field></div>}
          <div className="two"><Field label="Code" hint="Leave empty to create one"><input value={f.code} onChange={set('code')} placeholder="KE01" /></Field>
            <Field label="Low stock alert at"><input type="number" min="0" value={f.low_stock_threshold} onChange={set('low_stock_threshold')} /></Field></div>
          <Field label="Description"><textarea value={f.description} onChange={set('description')} placeholder="Gold-plated, lightweight, with screw back" /></Field>
          {!isNew && <label className="check"><input type="checkbox" checked={f.is_live} onChange={set('is_live')} /> Show on shop page</label>}
        </div>
        <div>
          <Field label="Caption"><textarea rows={6} value={caption} onChange={(e) => { setCaption(e.target.value); setEdited(true) }} /></Field>
          <div className="ig"><div className="ig-hd"><span className="av" />{me.seller.instagram_handle || me.seller.shop_slug}</div>
            <div className="ig-img" style={previews[0] ? { backgroundImage: `url("${previews[0]}")` } : undefined}>{!previews[0] && 'Product photo'}</div>
            <div className="ig-cap">{caption}</div></div>
          <h3 className="mt">Publish to</h3>
          {CHANNELS.map(([k, t, s]) => (
            <label key={k} className="chan">
              <input type="checkbox" checked={chans.includes(k)} onChange={(e) => setChans(e.target.checked ? [...chans, k] : chans.filter((x) => x !== k))} />
              <div className="m"><div className="t">{t}</div><div className="sub">{status[k]?.error || s}</div></div>
              {status[k] && <Pill s={status[k].status} />}
            </label>))}
          {me.seller.demo_integrations && <p className="muted small">Demo mode is on: Instagram and WhatsApp posting is simulated. Connect real accounts in Settings.</p>}
        </div>
      </div>
      <div className="acts sticky-acts">
        <button className="b g" disabled={busy} onClick={() => save(true)}>{busy ? 'Working…' : 'Save and publish'}</button>
        <button className="b" disabled={busy} onClick={() => save(false)}>Save only</button>
        {saved && <button className="b wa" onClick={() => shareToWhatsApp({ ...saved, ...f, photo_urls: photos }, me.seller)}>Share to WhatsApp groups / status</button>}
        {saved && <button className="b d" onClick={del}>Delete</button>}
      </div>
    </Sheet>
  )
}

export default function Products() {
  const { isOwner, me } = useApp()
  const [q, setQ] = useState('')
  const state = useLoad(() => api(`/api/products?q=${encodeURIComponent(q)}`), [q])
  const [edit, setEdit] = useState(() => (window.location.hash.includes('new=1') ? 'new' : null))
  const close = () => { setEdit(null); if (window.location.hash.includes('new=1')) window.history.replaceState(null, '', '#/products') }
  return (
    <>
      <PageHead title="Products" sub="Publish once to your shop page, Instagram and WhatsApp.">
        {isOwner && <button className="b g" onClick={() => setEdit('new')}>+ Add product</button>}
        <a className="b" href={shopUrl(me.seller.shop_slug)} target="_blank" rel="noreferrer">View shop page</a>
      </PageHead>
      <input className="search" type="search" placeholder="Search name or code" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search products" />
      <Loader state={state}>{(list) => list.length === 0 ? <div className="box"><Empty>No products yet. Add your first one, or use Bulk upload in Inventory.</Empty></div> : (
        <div className="pgrid">{list.map((p) => (
          <button key={p.id} className="pcard" onClick={() => isOwner && setEdit(p)}>
            <div className="pimg" style={p.photo_urls[0] ? { backgroundImage: `url("${img(p.photo_urls[0])}")` } : undefined}>{!p.photo_urls[0] && p.category}</div>
            <div className="pbody">
              <div className="t">{p.name}</div>
              <div className="sub">{p.code} · {inr(p.selling_price)}</div>
              <div className="sub">{p.online_available} online · {p.store_available} store</div>
              <div className="chips-s">{p.channels.length ? p.channels.map((c) => <Pill key={c.channel} s={c.status} text={label(c.channel === 'whatsapp_catalog' ? 'whatsapp' : c.channel)} />)
                : <Pill s="pending" text="Not posted" />}{!p.is_live && <Pill s="hidden" text="Hidden" />}</div>
            </div>
          </button>))}</div>)}</Loader>
      {edit && <Editor product={edit === 'new' ? null : edit} onClose={close} onSaved={() => state.reload()} />}
    </>
  )
}
