export const inr = (n) => '₹' + Math.round(Number(n) || 0).toLocaleString('en-IN')

export const fdate = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '')
export const fdt = (d) => {
  if (!d) return ''
  const x = new Date(d)
  return `${x.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}, ${x.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}`
}
export const todayISO = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
export const addDaysISO = (n) => {
  const d = new Date(); d.setDate(d.getDate() + n)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export const FLOW = ['placed', 'confirmed', 'packed', 'shipped', 'out_for_delivery', 'delivered']
export const LABEL = {
  placed: 'New', confirmed: 'Confirmed', packed: 'Packed', shipped: 'Shipped', out_for_delivery: 'Out for delivery',
  delivered: 'Delivered', cancelled: 'Cancelled', returned: 'Returned', declined: 'Declined',
  pending: 'Pending', advance: 'Advance', paid: 'Paid',
  shop: 'Shop page', instagram: 'Instagram', whatsapp: 'WhatsApp', phone: 'Phone', stall: 'Stall',
  upi: 'UPI', cash: 'Cash', card: 'Card',
  live: 'Live', simulated: 'Live (demo)', failed: 'Failed', posting: 'Posting…',
  whatsapp_catalog: 'WhatsApp catalogue',
  received: 'Received', order_reserved: 'Reserved for order', order_cancelled: 'Order cancelled', order_returned: 'Returned',
  stall_sale: 'Stall sale', transfer: 'Transfer', bulk_upload: 'Bulk upload', adjustment: 'Adjustment',
}
export const label = (k) => LABEL[k] || (k ? String(k).replace(/_/g, ' ') : '')

export const COURIERS = ['DTDC', 'Delhivery', 'India Post', 'Professional Couriers', 'Blue Dart', 'Other']

export const waLink = (phone, text) => {
  const digits = String(phone || '').replace(/\D/g, '').slice(-10)
  return `https://wa.me/${digits ? '91' + digits : ''}?text=${encodeURIComponent(text)}`
}

export const trackLink = (courier, id) => `https://www.google.com/search?q=${encodeURIComponent(`${courier} tracking ${id}`)}`

export const upiLink = (upi, name, amount, note) =>
  `upi://pay?pa=${encodeURIComponent(upi)}&pn=${encodeURIComponent(name)}&am=${Number(amount).toFixed(2)}&cu=INR&tn=${encodeURIComponent(note)}`

export const shopUrl = (slug, ref) => `${window.location.origin}/#/shop/${slug}${ref ? `?ref=${encodeURIComponent(ref)}` : ''}`

export const makeCaption = (p, seller) =>
  `✨ ${p.name || 'New arrival'} ✨\nPrice: ${inr(p.selling_price)}\n${p.description ? p.description + '\n' : ''}` +
  `Limited stock. Order here: ${shopUrl(seller.shop_slug)}\n${seller.hashtags || ''}`.trim()

// Shrink photos before upload: max 1200px wide, JPEG. Saves data on mobile networks.
export function compressImage(file, max = 1200) {
  return new Promise((resolve) => {
    const image = new Image()
    image.onload = () => {
      const scale = Math.min(1, max / Math.max(image.width, image.height))
      const c = document.createElement('canvas')
      c.width = Math.round(image.width * scale); c.height = Math.round(image.height * scale)
      c.getContext('2d').drawImage(image, 0, 0, c.width, c.height)
      c.toBlob((b) => resolve(b ? new File([b], 'photo.jpg', { type: 'image/jpeg' }) : file), 'image/jpeg', 0.85)
      URL.revokeObjectURL(image.src)
    }
    image.onerror = () => resolve(file)
    image.src = URL.createObjectURL(file)
  })
}

export const beep = () => {
  try {
    const a = new (window.AudioContext || window.webkitAudioContext)()
    const o = a.createOscillator(); const g = a.createGain()
    o.connect(g); g.connect(a.destination); o.frequency.value = 880; g.gain.value = 0.08
    o.start(); o.stop(a.currentTime + 0.18)
  } catch { /* sound is optional */ }
}
