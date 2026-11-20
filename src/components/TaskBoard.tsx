import { useState } from 'react'
import { Badge, Button, Tabs, useToast } from 'prism'
import { Plus } from 'lucide-react'
import { TASK_STATUS } from '../data/lab'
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

// Regras do SPEC-0.5.0 §1 (o servidor confere de novo): gestor faz tudo; quem participa cria; cada um edita as próprias.
export function TaskBoard({
  slug,
  meId,
  canManage,
  canCreate,
  archived,
}: {
  slug: string
  meId: number
  canManage: boolean
  canCreate: boolean
  archived: boolean
}) {
  const { data, error, loading, reload } = useApi<Task[]>(`/api/projects/${slug}/tasks`)
  const toast = useToast()
  const [view, setView] = useState('kanban')
  const [form, setForm] = useState<{ task: Task | null } | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const tasks = data ?? []
  const canEdit = (t: Task) => !archived && (canManage || t.created_by?.id === meId || t.assignee?.id === meId)

  async function move(id: number, status: string) {
    const t = tasks.find((x) => x.id === id)
    if (!t || t.status === status) return
    try {
      await api(`/api/tasks/${id}`, { method: 'PATCH', body: { status } })
      reload()
    } catch (e) {
      toast.show({ title: 'Não foi possível mover', description: (e as Error).message, tone: 'danger' })
    }
  }

  return (
    <section className="lab-tasks" aria-labelledby="tasks-title">
      <div className="lab-tasks-head">
        <h2 id="tasks-title" className="lab-h2">
          Tasks
        </h2>
        {canCreate ? <Button label="Nova tarefa" icon={Plus} size="sm" onClick={() => setForm({ task: null })} /> : null}
      </div>

      <Tabs label="Visualização das tarefas" items={VIEWS} value={view} onChange={setView}>
        <Async loading={loading && !data} error={error} onRetry={reload}>
          {tasks.length === 0 ? (
            <section className="lab-card lab-empty">
              <span className="mono lab-label">nenhuma tarefa</span>
              <p>{canCreate ? 'Crie a primeira tarefa deste projeto.' : 'Este projeto ainda não tem tarefas.'}</p>
            </section>
          ) : view === 'kanban' ? (
            <div className="lab-board">
              {Object.entries(TASK_STATUS).map(([status, { label }]) => {
                const col = tasks.filter((t) => t.status === status)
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
                      <span className="mono lab-label">{label}</span>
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
                  {tasks.map((t) => (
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
            reload()
          }}
        />
      )}
    </section>
  )
}
