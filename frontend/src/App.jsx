import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { api, getToken, setToken } from './api.js'
import { Sheet, ToastProvider, useToast } from './components/ui.jsx'
import { beep, fdt } from './util.js'
import Login from './pages/Login.jsx'
import Home from './pages/Home.jsx'
import Inventory from './pages/Inventory.jsx'
import Products from './pages/Products.jsx'
import Orders from './pages/Orders.jsx'
import OrderDetail from './pages/OrderDetail.jsx'
import Stall from './pages/Stall.jsx'
import QR from './pages/QR.jsx'
import Reports from './pages/Reports.jsx'
import Settings from './pages/Settings.jsx'
import More from './pages/More.jsx'
import Shop from './pages/Shop.jsx'

const AppCtx = createContext(null)
export const useApp = () => useContext(AppCtx)

function parseHash() {
  const h = window.location.hash.slice(1) || '/'
  const [path, qs = ''] = h.split('?')
  return { parts: path.split('/').filter(Boolean), query: new URLSearchParams(qs) }
}
export const go = (to) => { window.location.hash = to }

const ICONS = {
  home: <path d="M3 11l9-7 9 7v9H3z M9 20v-6h6v6" />,
  inventory: <path d="M3 7l9-4 9 4-9 4z M3 7v10l9 4 9-4V7 M12 11v10" />,
  products: <path d="M12 16V4 M7 9l5-5 5 5 M4 16v4h16v-4" />,
  orders: <path d="M6 3h12v18l-3-2-3 2-3-2-3 2z M9 8h6 M9 12h6" />,
  stall: <path d="M3 9l2-5h14l2 5 M3 9h18v2a3 3 0 01-6 0 3 3 0 01-6 0 3 3 0 01-6 0z M5 13v7h14v-7" />,
  more: <path d="M5 12h.01 M12 12h.01 M19 12h.01" strokeWidth="3.5" />,
}
const TABS = [['home', 'Home', '/'], ['inventory', 'Stock', '/inventory'], ['products', 'Products', '/products'],
  ['orders', 'Orders', '/orders'], ['stall', 'Stall', '/stall'], ['more', 'More', '/more']]

function useRoute() {
  const [route, setRoute] = useState(parseHash)
  useEffect(() => {
    const f = () => { setRoute(parseHash()); window.scrollTo(0, 0) }
    window.addEventListener('hashchange', f)
    return () => window.removeEventListener('hashchange', f)
  }, [])
  return route
}

function Shell() {
  const route = useRoute()
  const toast = useToast()
  const [me, setMe] = useState(null)
  const [booting, setBooting] = useState(!!getToken())
  const [notif, setNotif] = useState({ items: [], unread: 0 })
  const [showNotif, setShowNotif] = useState(false)
  const lastNew = useRef(Number(localStorage.getItem('sh_last_new') || 0))

  const logout = useCallback(() => { setToken(null); setMe(null); go('/') }, [])
  useEffect(() => {
    window.addEventListener('sh-logout', logout)
    return () => window.removeEventListener('sh-logout', logout)
  }, [logout])

  const refreshMe = useCallback(() => api('/api/auth/me').then(setMe), [])
  useEffect(() => {
    if (getToken()) refreshMe().catch(() => {}).finally(() => setBooting(false))
  }, [refreshMe])

  // Poll for new orders every 20 seconds while the app is open
  const pollNotif = useCallback(async () => {
    if (!getToken()) return
    try {
      const n = await api('/api/notifications')
      setNotif(n)
      const latest = n.latest_new_order_id || 0
      if (latest > lastNew.current) {
        if (lastNew.current) {
          const item = n.items.find((x) => x.id === latest)
          toast(`🔔 ${item?.title || 'New order'}: ${item?.body || ''}`)
          beep()
          if ('Notification' in window && Notification.permission === 'granted' && document.hidden) {
            new Notification(item?.title || 'New order', { body: item?.body || '', icon: '/icon-192.png' })
          }
          window.dispatchEvent(new Event('sh-refresh'))
        }
        lastNew.current = latest
        localStorage.setItem('sh_last_new', String(latest))
      }
    } catch { /* offline: try again next time */ }
  }, [toast])
  useEffect(() => {
    if (!me) return
    pollNotif()
    const t = setInterval(pollNotif, 20000)
    return () => clearInterval(t)
  }, [me, pollNotif])

  const [p0, p1] = route.parts
  if (p0 === 'shop' && p1) return <Shop slug={p1} refCode={route.query.get('ref') || ''} />
  if (booting) return <div className="boot">Loading…</div>
  if (!me) return <Login onDone={(d) => { setToken(d.token); setMe({ user: d.user, seller: d.seller }); go('/') }} />

  const tab = p0 === 'qr' || p0 === 'reports' || p0 === 'settings' ? 'more' : p0 || 'home'
  let page
  switch (p0) {
    case 'inventory': page = <Inventory />; break
    case 'products': page = <Products />; break
    case 'orders': page = p1 ? <OrderDetail id={p1} /> : <Orders initialStatus={route.query.get('status') || ''} />; break
    case 'stall': page = <Stall />; break
    case 'qr': page = <QR />; break
    case 'reports': page = <Reports />; break
    case 'settings': page = <Settings />; break
    case 'more': page = <More />; break
    default: page = <Home />
  }

  const openNotif = async () => {
    setShowNotif(true)
    if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission()
  }
  const readAll = async () => { await api('/api/notifications/read', { method: 'POST', body: {} }); pollNotif() }
  const openItem = async (n) => {
    await api('/api/notifications/read', { method: 'POST', body: { ids: [n.id] } }).catch(() => {})
    setShowNotif(false); pollNotif()
    go(n.type === 'low_stock' ? '/inventory' : `/orders/${n.reference_id}`)
  }

  return (
    <AppCtx.Provider value={{ me, setMe, refreshMe, logout, isOwner: me.user.role === 'owner', pollNotif }}>
      <header className="top">
        <div className="in">
          <a className="brand" href="#/">{me.seller.business_name}<small>Seller Hub</small></a>
          <button className="bell" onClick={openNotif} aria-label={`Notifications, ${notif.unread} unread`}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M6 16V11a6 6 0 0112 0v5l2 2H4z" /><path d="M10 20a2 2 0 004 0" /></svg>
            {notif.unread > 0 && <b>{notif.unread > 99 ? '99+' : notif.unread}</b>}
          </button>
        </div>
      </header>
      <nav className="tabs" aria-label="Sections">
        <div className="in">
          {TABS.map(([k, l, href]) => (
            <a key={k} href={'#' + href} className={tab === k ? 'on' : ''} aria-current={tab === k ? 'page' : undefined}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICONS[k]}</svg>
              {l}
            </a>
          ))}
        </div>
      </nav>
      <main>{page}</main>
      {showNotif && (
        <Sheet title="Notifications" onClose={() => setShowNotif(false)}>
          {notif.items.length === 0 && <p className="empty">Nothing yet. New orders, low stock and delivery delays show here.</p>}
          {notif.items.map((n) => (
            <button key={n.id} className={`row ${n.is_read ? '' : 'unread'}`} onClick={() => openItem(n)}>
              <div className="m"><div className="t">{n.title}</div><div className="sub">{n.body} · {fdt(n.created_at)}</div></div>
              {!n.is_read && <span className="dot-new" aria-label="unread" />}
            </button>
          ))}
          {notif.unread > 0 && <button className="b" onClick={readAll}>Mark all as read</button>}
        </Sheet>
      )}
    </AppCtx.Provider>
  )
}

export default function App() {
  return <ToastProvider><Shell /></ToastProvider>
}
