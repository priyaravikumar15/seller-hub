import QRCode from 'qrcode'
import { useEffect, useState } from 'react'
import { api } from '../api.js'
import { useApp } from '../App.jsx'
import { Field, PageHead, useLoad, useToast } from '../components/ui.jsx'
import { shopUrl } from '../util.js'

function wrap(ctx, text, x, y, maxW, lh) {
  const words = text.split(' '); let line = ''
  for (const w of words) {
    if (ctx.measureText(line + w).width > maxW && line) { ctx.fillText(line.trim(), x, y); line = ''; y += lh }
    line += w + ' '
  }
  ctx.fillText(line.trim(), x, y)
}

export default function QR() {
  const toast = useToast()
  const { me } = useApp()
  const s = me.seller
  const events = useLoad(() => api('/api/stall/events'), [])
  const [ref, setRef] = useState('')
  const [line, setLine] = useState('Scan to see our full collection')
  const [qr, setQr] = useState('')
  const url = shopUrl(s.shop_slug, ref)

  useEffect(() => { QRCode.toDataURL(url, { width: 600, margin: 1, color: { dark: '#1d1a2b', light: '#ffffff' } }).then(setQr) }, [url])

  const downloadPng = async () => {
    const c = document.createElement('canvas'); c.width = 1240; c.height = 1754 // A4 at 150 dpi
    const x = c.getContext('2d')
    x.fillStyle = '#1d1a2b'; x.fillRect(0, 0, c.width, c.height)
    x.textAlign = 'center'; x.fillStyle = '#e0b24a'; x.font = '110px Marcellus, Georgia, serif'
    x.fillText(s.business_name, 620, 260)
    x.fillStyle = '#ffffff'; x.font = '48px Outfit, sans-serif'; wrap(x, line, 620, 360, 1000, 62)
    x.fillStyle = '#ffffff'; x.fillRect(270, 470, 700, 700)
    const image = new Image(); image.src = qr; await image.decode()
    x.drawImage(image, 300, 500, 640, 640)
    x.font = '42px Outfit, sans-serif'; x.fillStyle = '#e8e3d6'
    if (s.whatsapp_number) x.fillText(`WhatsApp: +91 ${s.whatsapp_number}`, 620, 1300)
    if (s.instagram_handle) x.fillText(`Instagram: @${s.instagram_handle}`, 620, 1370)
    x.font = '34px Outfit, sans-serif'; x.fillStyle = '#aaa4b4'; x.fillText(url.replace(/^https?:\/\//, ''), 620, 1480)
    const a = Object.assign(document.createElement('a'), { href: c.toDataURL('image/png'), download: `${s.shop_slug}-qr-poster.png` })
    document.body.appendChild(a); a.click(); a.remove()
  }
  const copy = async () => { try { await navigator.clipboard.writeText(url); toast('Link copied') } catch { toast('Copy is blocked here. Long-press the link to copy.', 'error') } }

  return (
    <>
      <PageHead title="Shop QR code" sub="Show it at stalls, print it on bills and packaging, so customers can visit your shop.">
        <button className="b g" onClick={downloadPng} disabled={!qr}>Download PNG poster</button>
        <button className="b" onClick={() => window.print()}>Print / save as PDF</button>
        <button className="b" onClick={copy}>Copy link</button>
      </PageHead>
      <div className="g2">
        <div className="box no-print">
          <Field label="Count scans for event" hint="Each event gets its own link so you can see which stall brings visitors">
            <select value={ref} onChange={(e) => setRef(e.target.value)}><option value="">No event (general link)</option>
              {(events.data || []).map((e) => <option key={e.id} value={e.ref_code}>{e.name} · {e.qr_scans} scans</option>)}</select></Field>
          <Field label="Poster line"><input value={line} onChange={(e) => setLine(e.target.value)} /></Field>
          <Field label="Shop link"><input readOnly value={url} onFocus={(e) => e.target.select()} /></Field>
          <a className="b s" href={url} target="_blank" rel="noreferrer">Open shop page</a>
        </div>
        <div className="poster print-area">
          <h2>{s.business_name}</h2>
          <p>{line}</p>
          <div className="qr-box">{qr && <img src={qr} alt={`QR code for ${url}`} />}</div>
          {s.whatsapp_number && <p className="small">WhatsApp +91 {s.whatsapp_number}</p>}
          {s.instagram_handle && <p className="small">Instagram @{s.instagram_handle}</p>}
        </div>
      </div>
    </>
  )
}
