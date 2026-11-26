import { useEffect, useRef, useState } from 'react'
import { FolderKanban, ListChecks, Search, User, type LucideIcon } from 'lucide-react'
import { navGroups, ROLE_LABEL, STATUS, TASK_STATUS } from '../data/lab'
import { api, type Person, type ProjectBrief } from '../lib/api'

type Results = {
  projects: (ProjectBrief & { status: string })[]
  tasks: { id: number; title: string; status: string; project: ProjectBrief }[]
  people: (Person & { role: string })[]
}
type Hit = { key: string; group: string; label: string; meta?: string; href: string; icon: LucideIcon }

export const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)

// Menu de comandos (Ctrl K / ⌘K): vai para uma seção ou acha projeto, tarefa ou pessoa pelo nome.
// Combobox com lista: setas movem, Enter abre, Esc fecha (o <dialog> nativo cuida do Esc e do foco).
export function CommandMenu({ canManage, onClose }: { canManage: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [q, setQ] = useState('')
  const [res, setRes] = useState<Results | null>(null)
  const [active, setActive] = useState(0)
  const term = q.trim()

  useEffect(() => {
    ref.current?.showModal()
  }, [])

  useEffect(() => {
    setActive(0)
    if (term.length < 2) return setRes(null)
    let alive = true
    const t = setTimeout(() => {
      api<Results>(`/api/search?${new URLSearchParams({ q: term })}`)
        .then((r) => alive && setRes(r))
        .catch(() => alive && setRes(null))
    }, 150)
    return () => {
      alive = false
      clearTimeout(t)
    }
  }, [term])

  const lower = term.toLocaleLowerCase('pt-BR')
  const sections = navGroups
    .flatMap((g) => g.items)
    .filter((n) => !n.phase && (canManage || !n.managers) && n.label.toLocaleLowerCase('pt-BR').includes(lower))
  const hits: Hit[] = [
    ...sections.map((n) => ({ key: `nav-${n.id}`, group: 'Ir para', label: n.label, href: `#/${n.id}`, icon: n.icon })),
    ...(res?.projects ?? []).map((p) => ({
      key: `p-${p.slug}`, group: 'Projetos', label: p.name, meta: STATUS[p.status]?.label, href: `#/p/${p.slug}`, icon: FolderKanban,
    })),
    ...(res?.tasks ?? []).map((t) => ({
      key: `t-${t.id}`, group: 'Tarefas', label: t.title, meta: `${t.project.name} · ${TASK_STATUS[t.status]?.label ?? t.status}`,
      href: `#/p/${t.project.slug}/${t.id}`, icon: ListChecks,
    })),
    ...(res?.people ?? []).map((p) => ({
      key: `u-${p.id}`, group: 'Pessoas', label: p.name, meta: ROLE_LABEL[p.role] ?? p.role, href: '#/members', icon: User,
    })),
  ]
  const current = hits[Math.min(active, hits.length - 1)]

  function go(h: Hit | undefined) {
    if (!h) return
    window.location.hash = h.href
    ref.current?.close()
  }

  function onKey(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const step = e.key === 'ArrowDown' ? 1 : -1
      setActive((a) => (hits.length ? (Math.min(a, hits.length - 1) + step + hits.length) % hits.length : 0))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      go(current)
    }
  }

  return (
    <dialog ref={ref} className="lab-dialog lab-cmd" onClose={onClose} aria-label="Buscar no Lab" onClick={(e) => e.target === ref.current && ref.current?.close()}>
      <div className="lab-cmd-box">
        <label className="lab-cmd-input">
          <Search size={16} strokeWidth={1.75} aria-hidden="true" />
          <span className="lab-sr">Buscar no Lab</span>
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={onKey}
            placeholder="Buscar projeto, tarefa, pessoa ou seção"
            role="combobox"
            aria-expanded="true"
            aria-controls="lab-cmd-list"
            aria-activedescendant={current ? `cmd-${current.key}` : undefined}
            aria-autocomplete="list"
            maxLength={80}
          />
          <kbd className="lab-kbd">Esc</kbd>
        </label>
        <ul id="lab-cmd-list" className="lab-cmd-list" role="listbox" aria-label="Resultados">
          {hits.map((h, i) => (
            <li key={h.key} role="presentation">
              {i === 0 || hits[i - 1].group !== h.group ? (
                <span className="lab-cmd-group" aria-hidden="true">
                  {h.group}
                </span>
              ) : null}
              <div
                id={`cmd-${h.key}`}
                role="option"
                aria-selected={h === current}
                className={`lab-cmd-item ${h === current ? 'is-on' : ''}`}
                onMouseMove={() => setActive(i)}
                onClick={() => go(h)}
              >
                <h.icon size={16} strokeWidth={1.75} aria-hidden="true" />
                <span className="lab-clip">{h.label}</span>
                {h.meta ? <span className="lab-hint lab-small lab-clip">{h.meta}</span> : null}
              </div>
            </li>
          ))}
        </ul>
        {hits.length === 0 ? (
          <p className="lab-hint lab-cmd-empty">{term.length < 2 ? 'Digite pelo menos 2 letras.' : `Nada encontrado para “${term}”.`}</p>
        ) : null}
        <p className="lab-cmd-foot lab-hint lab-small">
          <kbd className="lab-kbd">↑</kbd> <kbd className="lab-kbd">↓</kbd> navegar · <kbd className="lab-kbd">Enter</kbd> abrir
        </p>
      </div>
    </dialog>
  )
}
