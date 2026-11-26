import { useState } from 'react'
import { Switch } from 'prism'
import { Async, PriorityBadge, ProjectIcon } from '../components/ui'
import { DueDate, TaskStatusBadge } from '../components/TaskBoard'
import { TaskForm } from '../components/TaskForm'
import { TodoList } from '../components/TodoList'
import { useApi, type Task } from '../lib/api'

// Minha lista (afazeres pessoais) e as tarefas designadas a quem está logado, de todos os projetos não arquivados.
export function MyTasks({ canManage }: { canManage: boolean }) {
  const [done, setDone] = useState(false)
  const { data, error, loading, reload } = useApi<Task[]>(`/api/tasks/mine?done=${done}`)
  const [open, setOpen] = useState<Task | null>(null)

  return (
    <div className="lab-stack">
      <section className="lab-panel lab-todo-panel" aria-labelledby="todo-title">
        <header className="lab-panel-head">
          <h2 id="todo-title">Minha lista</h2>
          <span className="lab-hint lab-small">só você vê</span>
        </header>
        <TodoList />
      </section>

      <section aria-labelledby="mine-title">
        <div className="lab-tasks-head">
          <h2 id="mine-title" className="lab-h2">
            Tarefas com você
          </h2>
          <Switch label="Mostrar concluídas" checked={done} onChange={setDone} />
        </div>

        <Async loading={loading && !data} error={error} onRetry={reload}>
          {data && data.length === 0 ? (
            <section className="lab-card lab-empty">
              <span className="lab-label">Nada pendente</span>
              <p>Nenhuma tarefa {done ? '' : 'aberta '}com você como responsável, em nenhum projeto.</p>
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
      </section>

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
    </div>
  )
}
