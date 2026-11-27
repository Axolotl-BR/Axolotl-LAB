import { useEffect, useState } from 'react'
import { LogOut, Search } from 'lucide-react'
import { navGroups, type ViewId } from './data/lab'
import { CommandMenu, isMac } from './components/CommandMenu'
import { ProjectForm } from './components/ProjectForm'
import { ProjectIcon } from './components/ui'
import { avatarUrl, useAuth, type Me } from './lib/auth'
import { SLUG, useApi, type Project } from './lib/api'
import { Activity } from './views/Activity'
import { Community } from './views/Community'
import { Site } from './views/Site'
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
const pills = (['overview', 'infra', 'projects', 'tasks', 'calendar'] as const).map((id) => items.find((i) => i.id === id)!)

// rotas por hash: #/overview, #/projects, #/p/<slug>, #/p/<slug>/<id da tarefa>
// O slug passa pelo SLUG antes de virar caminho de API: "#/p/..%2Fadmin" não chama outra rota (path traversal no cliente).
type Route = { view: ViewId } | { space: string; task?: number }
function fromHash(): Route {
  const h = window.location.hash.replace(/^#\/?/, '')
  const [kind, slug, task] = h.split('/')
  if (kind === 'p' && SLUG.test(slug ?? '')) return { space: slug, task: /^\d{1,9}$/.test(task ?? '') ? Number(task) : undefined }
  return { view: (items.find((i) => i.id === h)?.id ?? 'overview') as ViewId }
}

const today = () =>
  new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }).replace(/^./, (c) => c.toUpperCase())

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
  const [searching, setSearching] = useState(false)
  const canManage = me.role === 'ADMIN' || me.role === 'MANAGER'

  useEffect(() => {
    const onHash = () => {
      setRoute(fromHash())
      setNavOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setSearching(true)
      }
    }
    window.addEventListener('hashchange', onHash)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('hashchange', onHash)
      window.removeEventListener('keydown', onKey)
    }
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
          <button type="button" className="lab-menu" aria-expanded={navOpen} aria-controls="lab-nav" onClick={() => setNavOpen((o) => !o)}>
            {navOpen ? 'Fechar' : 'Menu'}
          </button>
        </div>
        <button type="button" className="lab-search" onClick={() => setSearching(true)} aria-keyshortcuts={isMac ? 'Meta+K' : 'Control+K'}>
          <Search size={16} strokeWidth={1.75} aria-hidden="true" />
          <span>Buscar</span>
          <kbd className="lab-kbd">{isMac ? '⌘K' : 'Ctrl K'}</kbd>
        </button>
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
              <span className="lab-label lab-group-title">{g.title}</span>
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
            <span className="lab-label lab-group-title">Project Spaces</span>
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
        <p className="mono lab-foot">v0.6.0-alpha.2</p>
      </aside>

      <main className="lab-main lab-view" id="conteudo" key={isSpace ? `p/${route.space}/${route.task ?? ''}` : route.view}>
        {!isSpace && (
          <header className="lab-top">
            {route.view === 'overview' ? (
              <div className="lab-hello">
                <h1>Command Center</h1>
                <span>{today()}</span>
              </div>
            ) : (
              <h1>{title}</h1>
            )}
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
            key={`${route.space}/${route.task ?? ''}`}
            slug={route.space}
            task={route.task}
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
          <Calendar canManage={canManage} />
        ) : route.view === 'community' ? (
          <Community me={me} />
        ) : route.view === 'site' ? (
          <Site />
        ) : route.view === 'activity' ? (
          <Activity me={me} />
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
          <Infra me={me} />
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
      {searching && <CommandMenu canManage={canManage} onClose={() => setSearching(false)} />}
    </div>
  )
}
