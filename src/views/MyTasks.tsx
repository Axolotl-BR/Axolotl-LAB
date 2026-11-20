import { useState } from 'react'
import { Switch } from 'prism'
import { Async, PriorityBadge, ProjectIcon } from '../components/ui'
import { DueDate, TaskStatusBadge } from '../components/TaskBoard'
import { TaskForm } from '../components/TaskForm'
import { useApi, type Task } from '../lib/api'

// Tarefas designadas a quem está logado, de todos os projetos não arquivados.
export function MyTasks({ canManage }: { canManage: boolean }) {
  const [done, setDone] = useState(false)
  const { data, error, loading, reload } = useApi<Task[]>(`/api/tasks/mine?done=${done}`)
  const [open, setOpen] = useState<Task | null>(null)

  return (
    <>
      <div className="lab-tasks-head">
        <p className="lab-hint">Tarefas com você como responsável, em todos os projetos.</p>
        <Switch label="Mostrar concluídas" checked={done} onChange={setDone} />
      </div>

      <Async loading={loading && !data} error={error} onRetry={reload}>
        {data && data.length === 0 ? (
          <section className="lab-card lab-empty">
            <span className="mono lab-label">nada pendente</span>
            <p>Nenhuma tarefa {done ? '' : 'aberta '}com você como responsável.</p>
          </section>
        ) : (
          <div className="lab-tablewrap">
            <table className="lab-table">
              <thead>
                <tr>
                  <th>Tarefa</th>
                  <th>Projeto</th>
                  <th>Status</th>
                  <th>Prioridade</th>
                  <th>Prazo</th>
                </tr>
              </thead>
              <tbody>
                {data?.map((t) => (
                  <tr key={t.id}>
                    <td>
                      <button type="button" className="lab-textbtn" onClick={() => setOpen(t)}>
                        {t.title}
                      </button>
                    </td>
                    <td>
                      <a href={`#/p/${t.project.slug}`} className="lab-pname">
                        <ProjectIcon project={t.project} size={24} />
                        <span>{t.project.name}</span>
                      </a>
                    </td>
                    <td>
                      <TaskStatusBadge status={t.status} />
                    </td>
                    <td>
                      <PriorityBadge priority={t.priority} />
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

      {open && (
        <TaskForm
          slug={open.project.slug}
          task={open}
          readOnly={false} // tudo aqui tem você como responsável: é tarefa própria
          canDelete={canManage}
          onClose={() => setOpen(null)}
          onSaved={() => {
            setOpen(null)
            reload()
          }}
        />
      )}
    </>
  )
}
