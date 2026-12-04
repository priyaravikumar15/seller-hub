import { useApp } from '../App.jsx'
import { PageHead } from '../components/ui.jsx'
import { shopUrl } from '../util.js'

export default function More() {
  const { me, logout } = useApp()
  const links = [
    ['#/qr', 'Shop QR code', 'Poster for stalls, with scan counts per event'],
    ['#/reports', 'Reports', 'Sales, profit, best sellers and events'],
    ['#/settings', 'Settings', 'Business profile, UPI, integrations, team, locations'],
  ]
  return (
    <>
      <PageHead title="More" sub={`${me.user.name} · ${me.user.email}`} />
      <div className="box">
        {links.map(([href, t, s]) => <a key={href} className="row" href={href}><div className="m"><div className="t">{t}</div><div className="sub">{s}</div></div><span aria-hidden="true">›</span></a>)}
        <a className="row" href={shopUrl(me.seller.shop_slug)} target="_blank" rel="noreferrer"><div className="m"><div className="t">Open my shop page</div><div className="sub">What customers see</div></div><span aria-hidden="true">↗</span></a>
      </div>
      <button className="b d" onClick={logout}>Log out</button>
    </>
  )
}
