import { useEffect, useRef, useState } from 'react'
import { Badge, Button, Input, Select, Tabs, useToast } from 'prism'
import { Plus } from 'lucide-react'
import { options, PRIORITY, TASK_STATUS } from '../data/lab'
import { api, fmtDate, useApi, type Task } from '../lib/api'
import { Async, PersonChip, PriorityBadge } from './ui'
import { TaskForm } from './TaskForm'

const VIEWS = [
  { id: 'kanban', label: 'Kanban' },
  { id: 'list', label: 'Lista' },
]

export const isLate = (t: Task) => t.status !== 'DONE' && !!t.due_date && t.due_date < new Date().toLocaleDateString('sv')

export const TaskStatusBadge = ({ status }: { status: string }) => (
  <Badge label={TASK_STATUS[status]?.label ?? status} tone={TASK_STATUS[status]?.tone ?? 'neutral'} size="sm" dot />
)

export const DueDate = ({ task }: { task: Task }) => (
  <span className={`mono ${isLate(task) ? 'lab-late' : ''}`}>
    {fmtDate(task.due_date)}
    {isLate(task) ? ' · atrasada' : ''}
  </span>
)

// Visualização salva por projeto neste navegador (Kanban ou lista, responsável, prioridade). Não é dado sensível.
type Saved = { view: string; who: string; prio: string }
const DEFAULT: Saved = { view: 'kanban', who: '', prio: '' }
function loadSaved(slug: string): Saved {
  try {
    const s = JSON.parse(localStorage.getItem(`lab:tasks:${slug}`) ?? '{}') as Partial<Saved>
    return {
      view: VIEWS.some((v) => v.id === s.view) ? s.view! : DEFAULT.view,
      who: typeof s.who === 'string' ? s.who : '',
      prio: typeof s.prio === 'string' && (s.prio === '' || s.prio in PRIORITY) ? s.prio : '',
    }
  } catch {
    return DEFAULT
  }
}

// Regras do SPEC-0.5.0 §1 (o servidor confere de novo): gestor faz tudo; quem participa cria; cada um edita as próprias.
export function TaskBoard({
  slug,
  meId,
  canManage,
  canCreate,
  archived,
  openTask,
  onChanged,
}: {
  slug: string
  meId: number
  canManage: boolean
  canCreate: boolean
  archived: boolean
  openTask?: number
  onChanged?: () => void
}) {
  const { data, error, loading, reload } = useApi<Task[]>(`/api/projects/${encodeURIComponent(slug)}/tasks`)
  const toast = useToast()
  const [saved, setSaved] = useState(() => loadSaved(slug))
  const [q, setQ] = useState('')
  const [form, setForm] = useState<{ task: Task | null } | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const opened = useRef(false)
  const tasks = data ?? []
  const canEdit = (t: Task) => !archived && (canManage || t.created_by?.id === meId || t.assignee?.id === meId)

  const save = (patch: Partial<Saved>) => {
    const next = { ...saved, ...patch }
    setSaved(next)
    try {
      localStorage.setItem(`lab:tasks:${slug}`, JSON.stringify(next))
    } catch {
      /* navegador sem armazenamento: só não lembra */
    }
  }

  // link direto (#/p/<slug>/<id>, vindo da busca, do calendário ou do Overview): abre a tarefa uma vez
  useEffect(() => {
    if (opened.current || !openTask || !data) return
    opened.current = true
    const t = data.find((x) => x.id === openTask)
    if (t) setForm({ task: t })
    else toast.show({ title: 'Tarefa não encontrada neste projeto', tone: 'danger' })
  }, [data, openTask, toast])

  const changed = () => {
    reload()
    onChanged?.()
  }

  async function move(id: number, status: string) {
    const t = tasks.find((x) => x.id === id)
    if (!t || t.status === status) return
    try {
      await api(`/api/tasks/${id}`, { method: 'PATCH', body: { status } })
      changed()
    } catch (e) {
      toast.show({ title: 'Não foi possível mover', description: (e as Error).message, tone: 'danger' })
    }
  }

  const people = [...new Map(tasks.flatMap((t) => (t.assignee ? [[t.assignee.id, t.assignee.name] as const] : []))).entries()]
  // filtro lembrado de alguém que não tem mais tarefa aqui não pode esconder tudo sem aparecer no seletor
  const who = ['', 'me', 'none'].includes(saved.who) || people.some(([id]) => String(id) === saved.who) ? saved.who : ''
  const needle = q.trim().toLocaleLowerCase('pt-BR')
  const shown = tasks.filter(
    (t) =>
      (!needle || t.title.toLocaleLowerCase('pt-BR').includes(needle)) &&
      (!saved.prio || t.priority === saved.prio) &&
      (!who || (who === 'none' ? !t.assignee : String(t.assignee?.id) === (who === 'me' ? String(meId) : who))),
  )
  const filtering = Boolean(needle || who || saved.prio)

  return (
    <section className="lab-tasks" aria-labelledby="tasks-title">
      <div className="lab-tasks-head">
        <h2 id="tasks-title" className="lab-h2">
          Tasks
        </h2>
        {canCreate ? <Button label="Nova tarefa" icon={Plus} size="sm" onClick={() => setForm({ task: null })} /> : null}
      </div>

      <Tabs label="Visualização das tarefas" items={VIEWS} value={saved.view} onChange={(view) => save({ view })}>
        {tasks.length > 0 ? (
          <div className="lab-filters">
            <Input label="Filtrar tarefas" hideLabel type="search" placeholder="Filtrar" value={q} onChange={setQ} />
            <Select
              label="Responsável"
              hideLabel
              variant="compact"
              value={who}
              onChange={(w) => save({ who: w })}
              options={[
                { id: '', label: 'Todos os responsáveis' },
                { id: 'me', label: 'Comigo' },
                { id: 'none', label: 'Sem responsável' },
                ...people.filter(([id]) => id !== meId).map(([id, name]) => ({ id: String(id), label: name })),
              ]}
            />
            <Select
              label="Prioridade"
              hideLabel
              variant="compact"
              value={saved.prio}
              onChange={(prio) => save({ prio })}
              options={[{ id: '', label: 'Todas as prioridades' }, ...options(PRIORITY)]}
            />
            {filtering ? (
              <>
                <span className="lab-hint lab-small mono">
                  {shown.length} de {tasks.length}
                </span>
                <Button
                  label="Limpar filtros"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setQ('')
                    save({ who: '', prio: '' })
                  }}
                />
              </>
            ) : null}
          </div>
        ) : null}
        <Async loading={loading && !data} error={error} onRetry={reload}>
          {tasks.length === 0 ? (
            <section className="lab-card lab-empty">
              <span className="lab-label">Nenhuma tarefa</span>
              <p>{canCreate ? 'Crie a primeira tarefa deste projeto.' : 'Este projeto ainda não tem tarefas.'}</p>
            </section>
          ) : shown.length === 0 ? (
            <p className="lab-hint">Nenhuma tarefa com esses filtros.</p>
          ) : saved.view === 'kanban' ? (
            <div className="lab-board">
              {Object.entries(TASK_STATUS).map(([status, { label }]) => {
                const col = shown.filter((t) => t.status === status)
                return (
                  <section
                    key={status}
                    className={`lab-col ${over === status ? 'is-over' : ''}`}
                    aria-label={label}
                    onDragOver={(e) => (e.preventDefault(), setOver(status))}
                    onDragLeave={() => setOver(null)}
                    onDrop={(e) => {
                      setOver(null)
                      move(Number(e.dataTransfer.getData('text/plain')), status)
                    }}
                  >
                    <header className="lab-col-head">
                      <span className="lab-label">{label}</span>
                      <span className="mono lab-hint">{col.length}</span>
                    </header>
                    <ul className="lab-col-list">
                      {col.map((t) => (
                        <li key={t.id}>
                          <button
                            type="button"
                            className="lab-task"
                            draggable={canEdit(t)}
                            onDragStart={(e) => e.dataTransfer.setData('text/plain', String(t.id))}
                            onClick={() => setForm({ task: t })}
                          >
                            <strong>{t.title}</strong>
                            <span className="lab-task-meta">
                              <PriorityBadge priority={t.priority} />
                              {t.due_date ? <DueDate task={t} /> : null}
                            </span>
                            {t.assignee ? <PersonChip person={t.assignee} /> : null}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </section>
                )
              })}
            </div>
          ) : (
            <div className="lab-tablewrap">
              <table className="lab-table">
                <thead>
                  <tr>
                    <th>Tarefa</th>
                    <th>Status</th>
                    <th>Prioridade</th>
                    <th>Responsável</th>
                    <th>Prazo</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((t) => (
                    <tr key={t.id}>
                      <td>
                        <button type="button" className="lab-textbtn" onClick={() => setForm({ task: t })}>
                          {t.title}
                        </button>
                      </td>
                      <td>
                        <TaskStatusBadge status={t.status} />
                      </td>
                      <td>
                        <PriorityBadge priority={t.priority} />
                      </td>
                      <td>
                        <PersonChip person={t.assignee} />
                      </td>
                      <td>
                        <DueDate task={t} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Async>
      </Tabs>

      {form && (
        <TaskForm
          slug={slug}
          task={form.task}
          readOnly={form.task ? !canEdit(form.task) : false}
          canDelete={canManage && !archived}
          onClose={() => setForm(null)}
          onSaved={() => {
            setForm(null)
            changed()
          }}
        />
      )}
    </section>
  )
}
