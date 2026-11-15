import { useEffect, useState } from 'react'
import { Badge } from 'prism'
import { nav, SNAPSHOT_DATE, type ViewId } from './data/lab'
import { avatarUrl, useAuth, type Me } from './lib/auth'
import { Overview } from './views/Overview'
import { Projects } from './views/Projects'
import { Infra } from './views/Infra'
import { Soon } from './views/Soon'
import { Login } from './views/Login'

const ids = nav.map((n) => n.id)

function fromHash(): ViewId {
  const h = window.location.hash.replace(/^#\/?/, '') as ViewId
  return ids.includes(h) ? h : 'overview'
}

export function App() {
  const { auth, logout } = useAuth()
  if (auth.status === 'loading') return null
  if (auth.status === 'anon') return <Login />
  return <Shell me={auth.me} onLogout={logout} />
}

function Shell({ me, onLogout }: { me: Me; onLogout: () => void }) {
  const [view, setView] = useState<ViewId>(fromHash)

  useEffect(() => {
    const onHash = () => setView(fromHash())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  const current = nav.find((n) => n.id === view) ?? nav[0]
  const avatar = avatarUrl(me)

  return (
    <div className="lab">
      <aside className="lab-side">
        <div className="lab-brand">
          <img className="lab-mark" src="/space.png" alt="" width={28} height={28} />
          <div>
            <strong>Axolotl Lab</strong>
            <span className="mono">internal platform</span>
          </div>
        </div>
        <nav aria-label="Seções do Lab">
          {nav.map((n) => (
            <a
              key={n.id}
              href={`#/${n.id}`}
              className={`lab-nav ${n.id === view ? 'is-active' : ''}`}
              aria-current={n.id === view ? 'page' : undefined}
            >
              {n.label}
              {n.phase === 'futuro' ? <span className="mono lab-soon">em breve</span> : null}
            </a>
          ))}
        </nav>
        <div className="lab-user">
          {avatar ? <img src={avatar} alt="" width={28} height={28} /> : <span className="lab-user-dot" aria-hidden="true" />}
          <span className="lab-user-name">{me.name}</span>
          <button type="button" className="lab-logout mono" onClick={onLogout}>
            sair
          </button>
        </div>
        <p className="mono lab-foot">v0.3.0 · login por Discord</p>
      </aside>

      <main className="lab-main" id="conteudo">
        <header className="lab-top">
          <h1>{current.label}</h1>
          <Badge label={`snapshot ${SNAPSHOT_DATE}`} tone="warning" size="sm" dot />
        </header>
        {view === 'overview' && <Overview />}
        {view === 'projects' && <Projects />}
        {view === 'infra' && <Infra />}
        {(view === 'community' || view === 'alt' || view === 'website') && <Soon id={view} />}
      </main>
    </div>
  )
}
