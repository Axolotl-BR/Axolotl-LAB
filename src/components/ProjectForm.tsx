import { useEffect, useRef, useState } from 'react'
import { Button, Checkbox, Input, Select, Textarea, useToast } from 'prism'
import { CATEGORY, COLORS, ICONS, options, PRIORITY, STATUS } from '../data/lab'
import { api, useApi, type Person, type Project, type ProjectInput } from '../lib/api'
import { ProjectIcon } from './ui'

// Modal nativo (<dialog>): o navegador cuida do foco preso, do Esc e do fundo inerte.
export function ProjectForm({ project, onClose, onSaved }: { project: Project | null; onClose: () => void; onSaved: (p: Project) => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const toast = useToast()
  const people = useApi<Person[]>('/api/members').data ?? []
  const [f, setF] = useState({
    name: project?.name ?? '',
    description: project?.description ?? '',
    icon: project?.icon ?? 'folder',
    color: project?.color ?? COLORS[0],
    category: project?.category ?? 'OTHER',
    status: project?.status ?? 'PLANNING',
    priority: project?.priority ?? 'MEDIUM',
    owner_id: project?.owner ? String(project.owner.id) : '',
    member_ids: project?.members.map((m) => m.id) ?? [],
    tech: project?.tech.join(', ') ?? '',
    repo_url: project?.repo_url ?? '',
    due_date: project?.due_date ?? '',
  })
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const set = <K extends keyof typeof f>(k: K) => (v: (typeof f)[K]) => setF((s) => ({ ...s, [k]: v }))

  useEffect(() => {
    ref.current?.showModal()
  }, [])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    setError(null)
    const body: ProjectInput = {
      name: f.name,
      description: f.description,
      icon: f.icon,
      color: f.color,
      category: f.category,
      status: f.status,
      priority: f.priority,
      owner_id: f.owner_id ? Number(f.owner_id) : null,
      member_ids: f.member_ids,
      tech: f.tech.split(',').map((t) => t.trim()).filter(Boolean),
      repo_url: f.repo_url.trim() || null,
      due_date: f.due_date || null,
    }
    try {
      const saved = project
        ? await api<Project>(`/api/projects/${project.slug}`, { method: 'PATCH', body })
        : await api<Project>('/api/projects', { method: 'POST', body })
      toast.show({ title: project ? 'Projeto atualizado' : 'Projeto criado', description: saved.name, tone: 'success' })
      onSaved(saved)
    } catch (err) {
      setError((err as Error).message)
      setSaving(false)
    }
  }

  const toggleMember = (id: number, on: boolean) =>
    set('member_ids')(on ? [...f.member_ids, id] : f.member_ids.filter((m) => m !== id))

  return (
    <dialog ref={ref} className="lab-dialog" onClose={onClose} aria-labelledby="pf-title">
      <form onSubmit={submit} className="lab-form">
        <h2 id="pf-title" className="lab-h2">
          {project ? `Editar ${project.name}` : 'Novo projeto'}
        </h2>

        <Input label="Nome" value={f.name} onChange={set('name')} required />
        <Textarea label="Descrição" value={f.description} onChange={set('description')} rows={3} maxLength={500} />

        <div className="lab-grid2">
          <Select label="Categoria" value={f.category} onChange={set('category')} options={options(CATEGORY)} />
          <Select label="Status" value={f.status} onChange={set('status')} options={options(STATUS)} />
          <Select label="Prioridade" value={f.priority} onChange={set('priority')} options={options(PRIORITY)} />
          <label className="lab-datefield">
            <span>Prazo</span>
            <input type="date" className="lab-date" value={f.due_date} onChange={(e) => set('due_date')(e.target.value)} />
          </label>
        </div>

        <fieldset className="lab-pick">
          <legend className="lab-label mono">Ícone e cor</legend>
          <div className="lab-swatches" role="radiogroup" aria-label="Ícone">
            {Object.keys(ICONS).map((id) => (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={f.icon === id}
                aria-label={id}
                className={f.icon === id ? 'is-on' : ''}
                onClick={() => set('icon')(id)}
              >
                <ProjectIcon project={{ icon: id, color: f.color }} size={32} />
              </button>
            ))}
          </div>
          <div className="lab-swatches" role="radiogroup" aria-label="Cor">
            {COLORS.map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={f.color === c}
                aria-label={c}
                className={`lab-dot ${f.color === c ? 'is-on' : ''}`}
                style={{ background: c }}
                onClick={() => set('color')(c)}
              />
            ))}
          </div>
        </fieldset>

        <Select
          label="Responsável"
          value={f.owner_id}
          onChange={set('owner_id')}
          options={[{ id: '', label: 'Sem responsável' }, ...people.map((p) => ({ id: String(p.id), label: p.name }))]}
        />
        {people.length > 0 && (
          <fieldset className="lab-pick">
            <legend className="lab-label mono">Colaboradores</legend>
            <div className="lab-checks">
              {people.map((p) => (
                <Checkbox key={p.id} label={p.name} checked={f.member_ids.includes(p.id)} onChange={(on) => toggleMember(p.id, on)} />
              ))}
            </div>
          </fieldset>
        )}

        <Input label="Tecnologias" value={f.tech} onChange={set('tech')} hint="Separe por vírgula. Até 12." placeholder="Python, discord.py" />
        <Input
          label="Repositório GitHub"
          type="url"
          value={f.repo_url}
          onChange={set('repo_url')}
          placeholder="https://github.com/Axolotl-BR/projeto"
        />

        {error ? (
          <p className="lab-note" role="alert">
            {error}
          </p>
        ) : null}
        <div className="lab-actions">
          <Button label="Cancelar" variant="ghost" onClick={() => ref.current?.close()} />
          <Button label={project ? 'Salvar' : 'Criar projeto'} type="submit" loading={saving} />
        </div>
      </form>
    </dialog>
  )
}
