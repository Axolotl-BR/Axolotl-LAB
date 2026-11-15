import { useEffect, useState } from 'react'
import { Badge } from 'prism'
import { nav, SNAPSHOT_DATE, type ViewId } from './data/lab'
import { Overview } from './views/Overview'
import { Projects } from './views/Projects'
import { Infra } from './views/Infra'
import { Soon } from './views/Soon'

const ids = nav.map((n) => n.id)

function fromHash(): ViewId {
  const h = window.location.hash.replace(/^#\/?/, '') as ViewId
  return ids.includes(h) ? h : 'overview'
}

export function App() {
  const [view, setView] = useState<ViewId>(fromHash)

  useEffect(() => {
    const onHash = () => setView(fromHash())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  const current = nav.find((n) => n.id === view) ?? nav[0]

  return (
    <div className="lab">
      <aside className="lab-side">
        <div className="lab-brand">
          <span className="lab-mark" aria-hidden="true" />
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
        <p className="mono lab-foot">v0.1.0 · só a casca</p>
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
