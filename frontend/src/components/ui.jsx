import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { label } from '../util.js'

const ToastCtx = createContext(() => {})
export const useToast = () => useContext(ToastCtx)

export function ToastProvider({ children }) {
  const [msg, setMsg] = useState(null)
  const timer = useRef()
  const show = useCallback((text, kind = 'info') => {
    setMsg({ text, kind }); clearTimeout(timer.current)
    timer.current = setTimeout(() => setMsg(null), 3200)
  }, [])
  return (
    <ToastCtx.Provider value={show}>
      {children}
      <div className={`toast ${msg ? 'on' : ''} ${msg?.kind === 'error' ? 'err' : ''}`} role="status">{msg?.text}</div>
    </ToastCtx.Provider>
  )
}

export function Sheet({ title, sub, onClose, children, wide }) {
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', k)
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', k); document.body.style.overflow = '' }
  }, [onClose])
  return (
    <div className="sheet-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`sheet ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="sheet-head">
          <div><h2>{title}</h2>{sub && <p className="muted">{sub}</p>}</div>
          <button className="icon-btn" onClick={onClose} aria-label="Close">✕</button>
        </div>
        {children}
      </div>
    </div>
  )
}

const TONE = {
  placed: 'blue', confirmed: 'gold', packed: 'purple', shipped: 'teal', out_for_delivery: 'teal', delivered: 'green',
  cancelled: 'rose', returned: 'rose', declined: 'rose', paid: 'green', advance: 'gold', pending: 'rose',
  live: 'green', simulated: 'green', failed: 'rose', posting: 'gold', low: 'rose', ok: 'green', hidden: 'gold', delayed: 'rose',
}
export const Pill = ({ s, text }) => <span className={`pill ${TONE[s] || ''}`}>{text || label(s)}</span>

export const Empty = ({ children }) => <div className="empty">{children}</div>

export function Field({ label: l, children, hint }) {
  return <label className="field"><span>{l}</span>{children}{hint && <small className="muted">{hint}</small>}</label>
}

export function useLoad(fn, deps = []) {
  const [state, set] = useState({ data: null, error: null, loading: true })
  const run = useCallback(() => {
    set((s) => ({ ...s, loading: true }))
    return fn().then((data) => set({ data, error: null, loading: false }))
      .catch((error) => set({ data: null, error, loading: false }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  useEffect(() => { run() }, [run])
  return { ...state, reload: run }
}

export function Loader({ state, children }) {
  if (state.error) return <div className="box"><Empty>{state.error.message}. <button className="link" onClick={state.reload}>Try again</button></Empty></div>
  if (!state.data) return <div className="box"><Empty>Loading…</Empty></div>
  return children(state.data)
}

export function PageHead({ title, sub, children }) {
  return (
    <div className="vh">
      <div><h1>{title}</h1>{sub && <p>{sub}</p>}</div>
      {children && <div className="acts">{children}</div>}
    </div>
  )
}
