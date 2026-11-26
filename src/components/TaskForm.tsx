import { useEffect, useRef, useState } from 'react'
import { Button, Input, Select, Textarea, useToast } from 'prism'
import { options, PRIORITY, TASK_STATUS } from '../data/lab'
import { api, useApi, type Project, type Task, type TaskInput } from '../lib/api'

// Mesmo padrão do ProjectForm: <dialog> nativo. `task` null = nova tarefa no projeto `slug`.
export function TaskForm({
  slug,
  task,
  readOnly,
  canDelete,
  onClose,
  onSaved,
}: {
  slug: string
  task: Task | null
  readOnly: boolean
  canDelete: boolean
  onClose: () => void
  onSaved: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const toast = useToast()
  const project = useApi<Project>(`/api/projects/${encodeURIComponent(slug)}`).data
  // o servidor só aceita como responsável quem participa do projeto
  const people = project ? [...(project.owner ? [project.owner] : []), ...project.members.filter((m) => m.id !== project.owner?.id)] : []
  const [f, setF] = useState({
    title: task?.title ?? '',
    description: task?.description ?? '',
    status: task?.status ?? 'TODO',
    priority: task?.priority ?? 'MEDIUM',
    assignee_id: task?.assignee ? String(task.assignee.id) : '',
    due_date: task?.due_date ?? '',
  })
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const set = <K extends keyof typeof f>(k: K) => (v: (typeof f)[K]) => setF((s) => ({ ...s, [k]: v }))

  useEffect(() => {
    ref.current?.showModal()
  }, [])

  async function run(action: () => Promise<unknown>, done: string) {
    setSaving(true)
    setError(null)
    try {
      await action()
      toast.show({ title: done, tone: 'success' })
      onSaved()
    } catch (err) {
      setError((err as Error).message)
      setSaving(false)
    }
  }

  function submit(e: React.FormEvent) {
    e.preventDefault()
    const body: TaskInput = {
      title: f.title,
      description: f.description,
      status: f.status,
      priority: f.priority,
      assignee_id: f.assignee_id ? Number(f.assignee_id) : null,
      due_date: f.due_date || null,
    }
    run(
      () =>
        task
          ? api(`/api/tasks/${task.id}`, { method: 'PATCH', body })
          : api(`/api/projects/${encodeURIComponent(slug)}/tasks`, { method: 'POST', body }),
      task ? 'Tarefa atualizada' : 'Tarefa criada',
    )
  }

  return (
    <dialog ref={ref} className="lab-dialog" onClose={onClose} aria-labelledby="tf-title">
      <form onSubmit={submit} className="lab-form">
        <h2 id="tf-title" className="lab-h2">
          {task ? (readOnly ? task.title : 'Editar tarefa') : 'Nova tarefa'}
        </h2>
        {readOnly ? (
          <p className="lab-hint">Você pode ver esta tarefa, mas só quem a criou, o responsável por ela e os gestores podem editar.</p>
        ) : null}

        <fieldset disabled={readOnly} className="lab-form-fields">
          <Input label="Título" value={f.title} onChange={set('title')} required />
          <Textarea label="Descrição" value={f.description} onChange={set('description')} rows={4} maxLength={2000} />
          <div className="lab-grid2">
            <Select label="Status" value={f.status} onChange={set('status')} options={options(TASK_STATUS)} />
            <Select label="Prioridade" value={f.priority} onChange={set('priority')} options={options(PRIORITY)} />
            <Select
              label="Responsável"
              value={f.assignee_id}
              onChange={set('assignee_id')}
              options={[{ id: '', label: 'Ninguém' }, ...people.map((p) => ({ id: String(p.id), label: p.name }))]}
            />
            <label className="lab-datefield">
              <span>Prazo</span>
              <input type="date" className="lab-date" value={f.due_date} onChange={(e) => set('due_date')(e.target.value)} />
            </label>
          </div>
        </fieldset>

        {error ? (
          <p className="lab-note" role="alert">
            {error}
          </p>
        ) : null}
        <div className="lab-actions">
          {task && canDelete ? (
            confirming ? (
              <Button
                label="Confirmar exclusão"
                variant="destructive"
                onClick={() => run(() => api(`/api/tasks/${task.id}`, { method: 'DELETE' }), 'Tarefa apagada')}
              />
            ) : (
              <Button label="Apagar" variant="ghost" onClick={() => setConfirming(true)} />
            )
          ) : null}
          <span className="lab-spacer" />
          <Button label={readOnly ? 'Fechar' : 'Cancelar'} variant="ghost" onClick={() => ref.current?.close()} />
          {readOnly ? null : <Button label={task ? 'Salvar' : 'Criar tarefa'} type="submit" loading={saving} />}
        </div>
      </form>
    </dialog>
  )
}
