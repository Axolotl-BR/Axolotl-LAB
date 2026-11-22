import { useEffect, useState } from 'react'
import { Badge } from 'prism'
import { LogOut } from 'lucide-react'
import { navGroups, SNAPSHOT_DATE, type ViewId } from './data/lab'
import { ProjectForm } from './components/ProjectForm'
import { ProjectIcon } from './components/ui'
import { avatarUrl, useAuth, type Me } from './lib/auth'
import { useApi, type Project } from './lib/api'
import { Overview } from './views/Overview'
import { Projects } from './views/Projects'
import { ProjectSpace } from './views/ProjectSpace'
import { Infra } from './views/Infra'
import { MyTasks } from './views/MyTasks'
import { Soon } from './views/Soon'
import { Login } from './views/Login'
import { Invite } from './views/Invite'
import { Members } from './views/Members'
import { Settings } from './views/Settings'
import { Calendar } from './views/Calendar'
import { Finances } from './views/Finances'
import { Reports } from './views/Reports'
import { FileBox } from './components/FileBox'

const items = navGroups.flatMap((g) => g.items)
const INVITE = '#/convite/'
const pills = (['overview', 'projects', 'tasks', 'calendar', 'members'] as const).map((id) => items.find((i) => i.id === id)!)

// rotas por hash: #/overview, #/projects, #/p/<slug>, ...
type Route = { view: ViewId } | { space: string }
function fromHash(): Route {
  const h = window.location.hash.replace(/^#\/?/, '')
  if (h.startsWith('p/') && h.length > 2) return { space: decodeURIComponent(h.slice(2)) }
  return { view: (items.find((i) => i.id === h)?.id ?? 'overview') as ViewId }
}

export function App() {
  const { auth, logout } = useAuth()
  // link de convite/redefinição abre antes de tudo (logado ou não)
  if (window.location.hash.startsWith(INVITE)) return <Invite token={window.location.hash.slice(INVITE.length)} />
  if (auth.status === 'loading') return null
  if (auth.status === 'anon') return <Login />
  return <Shell me={auth.me} onLogout={logout} />
}

function Shell({ me, onLogout }: { me: Me; onLogout: () => void }) {
  const [route, setRoute] = useState<Route>(fromHash)
  const [form, setForm] = useState<{ project: Project | null } | null>(null)
  const [navOpen, setNavOpen] = useState(false) // só importa no celular: a navegação recolhe
  const [version, setVersion] = useState(0) // sobe a cada gravação: recarrega listas e páginas
  const canManage = me.role === 'ADMIN' || me.role === 'MANAGER'

  useEffect(() => {
    const onHash = () => {
      setRoute(fromHash())
      setNavOpen(false)
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  const spaces = useApi<Project[]>(`/api/projects?v=${version}`).data ?? []
  const avatar = avatarUrl(me)
  const isSpace = 'space' in route
  const current = !isSpace ? items.find((i) => i.id === route.view) : undefined
  const title = isSpace ? 'Project Space' : (current?.label ?? 'Overview')
  const openNew = () => setForm({ project: null })

  return (
    <div className="lab">
      <aside className={`lab-side ${navOpen ? 'is-open' : ''}`}>
        <div className="lab-brand">
          <img className="lab-mark" src="/space.png" alt="" width={32} height={32} />
          <div>
            <strong>LAB</strong>
            <span className="mono">Axolotl BR</span>
          </div>
          <button type="button" className="lab-menu mono" aria-expanded={navOpen} aria-controls="lab-nav" onClick={() => setNavOpen((o) => !o)}>
            {navOpen ? 'fechar' : 'menu'}
          </button>
        </div>
        <div className="lab-user">
          {avatar ? <img src={avatar} alt="" width={36} height={36} /> : <span className="lab-user-dot" aria-hidden="true">{me.name.slice(0, 1)}</span>}
          <span className="lab-user-name">
            {me.name}
            <span className="lab-user-role">{me.role.toLowerCase()}</span>
          </span>
          <button type="button" className="lab-logout" onClick={onLogout} aria-label="Sair do Lab" title="Sair">
            <LogOut size={16} aria-hidden="true" />
          </button>
        </div>
        <nav id="lab-nav" aria-label="Seções do Lab">
          {navGroups.map((g) => (
            <div key={g.title} className="lab-group">
              <span className="mono lab-label lab-group-title">{g.title}</span>
              {g.items.filter((n) => canManage || !n.managers).map((n) => (
                <a
                  key={n.id}
                  href={`#/${n.id}`}
                  className={`lab-nav ${!isSpace && route.view === n.id ? 'is-active' : ''}`}
                  aria-current={!isSpace && route.view === n.id ? 'page' : undefined}
                >
                  <span className="lab-nav-label">
                    <n.icon size={18} aria-hidden="true" />
                    {n.label}
                  </span>
                  {n.phase ? <span className="mono lab-soon">{n.phase}</span> : null}
                </a>
              ))}
            </div>
          ))}
          <div className="lab-group">
            <span className="mono lab-label lab-group-title">Project Spaces</span>
            {spaces.length === 0 ? <span className="lab-hint lab-nav-empty">Nenhum projeto ainda</span> : null}
            {spaces.map((p) => (
              <a
                key={p.id}
                href={`#/p/${p.slug}`}
                className={`lab-nav ${isSpace && route.space === p.slug ? 'is-active' : ''}`}
                aria-current={isSpace && route.space === p.slug ? 'page' : undefined}
              >
                <span className="lab-nav-proj">
                  <ProjectIcon project={p} size={20} />
                  <span className="lab-clip">{p.name}</span>
                </span>
              </a>
            ))}
          </div>
        </nav>
        <p className="mono lab-foot">v0.5.0-alpha.3 · Lab ID</p>
      </aside>

      <main className="lab-main lab-view" id="conteudo" key={isSpace ? `p/${route.space}` : route.view}>
        {!isSpace && (
          <header className="lab-top">
            {route.view === 'overview' ? (
              <div className="lab-hello">
                <span>Bem-vindo de volta,</span>
                <h1>
                  {me.name.split(' ')[0]} <span className="lab-wave" aria-hidden="true">👋</span>
                </h1>
              </div>
            ) : (
              <h1>{title}</h1>
            )}
            {route.view === 'infra' ? <Badge label={`snapshot ${SNAPSHOT_DATE}`} tone="warning" size="sm" dot /> : null}
            <nav className="lab-pills" aria-label="Atalhos">
              {pills.map((n) => (
                <a key={n.id} href={`#/${n.id}`} className={route.view === n.id ? 'is-active' : ''} aria-current={route.view === n.id ? 'page' : undefined}>
                  {n.label}
                </a>
              ))}
            </nav>
          </header>
        )}
        {isSpace ? (
          <ProjectSpace
            key={route.space}
            slug={route.space}
            meId={me.id}
            canManage={canManage}
            version={version}
            onEdit={(p) => setForm({ project: p })}
            onChanged={() => setVersion((v) => v + 1)}
          />
        ) : route.view === 'overview' ? (
          <Overview key={version} canManage={canManage} onNew={openNew} />
        ) : route.view === 'projects' ? (
          <Projects canManage={canManage} onNew={openNew} version={version} />
        ) : route.view === 'tasks' ? (
          <MyTasks canManage={canManage} />
        ) : route.view === 'calendar' ? (
          <Calendar />
        ) : route.view === 'files' ? (
          <FileBox meId={me.id} canManage={canManage} />
        ) : route.view === 'reports' ? (
          <Reports />
        ) : route.view === 'members' ? (
          <Members me={me} />
        ) : route.view === 'finance' ? (
          canManage ? <Finances /> : <p className="lab-note">Finanças é restrito a admins e managers.</p>
        ) : route.view === 'settings' ? (
          <Settings me={me} onChanged={() => window.location.reload()} />
        ) : route.view === 'infra' ? (
          <Infra />
        ) : (
          <Soon id={route.view} />
        )}
      </main>

      {form && (
        <ProjectForm
          project={form.project}
          onClose={() => setForm(null)}
          onSaved={(p) => {
            setForm(null)
            setVersion((v) => v + 1)
            window.location.hash = `#/p/${p.slug}`
          }}
        />
      )}
    </div>
  )
}
