import { useState } from 'react'
import { api } from '../api.js'
import { useApp } from '../App.jsx'
import { Empty, Field, Loader, PageHead, Pill, useLoad, useToast } from '../components/ui.jsx'
import { label } from '../util.js'

function Profile() {
  const toast = useToast()
  const { me, refreshMe, isOwner } = useApp()
  const s = me.seller
  const [f, setF] = useState({ business_name: s.business_name, whatsapp_number: s.whatsapp_number || '', instagram_handle: s.instagram_handle || '',
    upi_id: s.upi_id || '', address: s.address || '', hashtags: s.hashtags || '', bill_footer: s.bill_footer || '', demo_integrations: s.demo_integrations })
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })
  const save = async () => {
    try { await api('/api/settings', { method: 'PUT', body: f }); await refreshMe(); toast('Settings saved') } catch (e) { toast(e.message, 'error') }
  }
  return (
    <div className="box"><h2>Business profile</h2>
      <div className="two"><Field label="Business name"><input value={f.business_name} onChange={set('business_name')} disabled={!isOwner} /></Field>
        <Field label="Shop link"><input value={`/#/shop/${s.shop_slug}`} readOnly /></Field></div>
      <div className="two"><Field label="WhatsApp number"><input inputMode="tel" value={f.whatsapp_number} onChange={set('whatsapp_number')} disabled={!isOwner} /></Field>
        <Field label="Instagram handle"><input value={f.instagram_handle} onChange={set('instagram_handle')} disabled={!isOwner} placeholder="cheapokart" /></Field></div>
      <div className="two"><Field label="UPI ID" hint="Shows a payment QR on stall bills"><input value={f.upi_id} onChange={set('upi_id')} disabled={!isOwner} placeholder="name@upi" /></Field>
        <Field label="Address"><input value={f.address} onChange={set('address')} disabled={!isOwner} /></Field></div>
      <Field label="Default hashtags"><input value={f.hashtags} onChange={set('hashtags')} disabled={!isOwner} /></Field>
      <Field label="Bill footer"><input value={f.bill_footer} onChange={set('bill_footer')} disabled={!isOwner} /></Field>
      <label className="check"><input type="checkbox" checked={f.demo_integrations} onChange={set('demo_integrations')} disabled={!isOwner} /> Demo mode: simulate Instagram and WhatsApp posting (for showing clients)</label>
      {isOwner && <button className="b g mt" onClick={save}>Save</button>}
    </div>
  )
}

function Integration({ item, onSaved }) {
  const toast = useToast()
  const [f, setF] = useState({ account_id: item.account_id || '', catalog_id: item.catalog_id || '', access_token: '', connected: item.connected })
  const ig = item.kind === 'instagram'
  const save = async () => {
    try { await api(`/api/integrations/${item.kind}`, { method: 'PUT', body: f }); toast('Saved'); onSaved() } catch (e) { toast(e.message, 'error') }
  }
  return (
    <div className="integ">
      <h3>{ig ? 'Instagram (Business or Creator account)' : 'WhatsApp Business catalogue'} <Pill s={item.connected ? 'live' : 'pending'} text={item.connected ? 'Connected' : 'Not connected'} /></h3>
      <div className="two">
        {ig ? <Field label="Instagram user ID"><input value={f.account_id} onChange={(e) => setF({ ...f, account_id: e.target.value })} /></Field>
          : <Field label="Commerce catalogue ID"><input value={f.catalog_id} onChange={(e) => setF({ ...f, catalog_id: e.target.value })} /></Field>}
        <Field label="Access token" hint={item.has_token ? 'A token is saved. Leave empty to keep it.' : 'Long-lived token from Meta'}><input type="password" value={f.access_token} onChange={(e) => setF({ ...f, access_token: e.target.value })} autoComplete="off" /></Field>
      </div>
      <label className="check"><input type="checkbox" checked={f.connected} onChange={(e) => setF({ ...f, connected: e.target.checked })} /> Use this connection when publishing</label>
      <button className="b s" onClick={save}>Save</button>
    </div>
  )
}

function Staff() {
  const toast = useToast()
  const list = useLoad(() => api('/api/staff'), [])
  const [f, setF] = useState({ name: '', email: '', password: '' })
  const add = async () => {
    try { await api('/api/staff', { method: 'POST', body: f }); toast('Staff added. Share the email and password with them.'); setF({ name: '', email: '', password: '' }); list.reload() } catch (e) { toast(e.message, 'error') }
  }
  const remove = async (u) => {
    if (!window.confirm(`Remove ${u.name}'s access?`)) return
    try { await api(`/api/staff/${u.id}`, { method: 'DELETE' }); list.reload() } catch (e) { toast(e.message, 'error') }
  }
  return (
    <div className="box"><h2>Team</h2>
      <p className="muted small">Staff can bill at stalls, accept orders, update tracking and receive stock. They cannot change prices, settings or delete products.</p>
      <Loader state={list}>{(us) => us.map((u) => (
        <div className="row" key={u.id}><div className="m"><div className="t">{u.name}</div><div className="sub">{u.email} · {label(u.role)}</div></div>
          {u.role === 'staff' ? <button className="b s d" onClick={() => remove(u)}>Remove</button> : <Pill s="live" text="Owner" />}</div>))}</Loader>
      <div className="two mt"><Field label="Name"><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Email"><input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field></div>
      <Field label="Temporary password"><input value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} minLength={6} /></Field>
      <button className="b s" onClick={add}>Add staff</button>
    </div>
  )
}

function Locations() {
  const toast = useToast()
  const list = useLoad(() => api('/api/locations'), [])
  const [f, setF] = useState({ name: '', type: 'store' })
  const add = async () => {
    try { await api('/api/locations', { method: 'POST', body: f }); setF({ name: '', type: 'store' }); list.reload(); toast('Location added') } catch (e) { toast(e.message, 'error') }
  }
  return (
    <div className="box"><h2>Stock locations</h2>
      <Loader state={list}>{(ls) => ls.length ? ls.map((l) => <div className="row" key={l.id}><div className="m t">{l.name}</div><Pill s="posting" text={l.type} /></div>) : <Empty>No locations.</Empty>}</Loader>
      <p className="muted small">Online orders use online stock; stall bills use the first store location. Add a shop or warehouse when you open one.</p>
      <div className="two"><Field label="New location"><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="T. Nagar store" /></Field>
        <Field label="Type"><select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}><option value="store">Store</option><option value="warehouse">Warehouse</option></select></Field></div>
      <button className="b s" onClick={add} disabled={!f.name.trim()}>Add location</button>
    </div>
  )
}

export default function Settings() {
  const { isOwner } = useApp()
  const integ = useLoad(() => (isOwner ? api('/api/integrations') : Promise.resolve([])), [isOwner])
  return (
    <>
      <PageHead title="Settings" />
      <Profile />
      {isOwner && <div className="box"><h2>Integrations</h2>
        <p className="muted small">Connect your Meta accounts to post for real. You need a Meta developer app, an Instagram Business/Creator account and a commerce catalogue linked to WhatsApp Business. Turn off demo mode above when connected.</p>
        <Loader state={integ}>{(list) => list.map((i) => <Integration key={i.kind} item={i} onSaved={integ.reload} />)}</Loader></div>}
      {isOwner && <Staff />}
      {isOwner && <Locations />}
    </>
  )
}
