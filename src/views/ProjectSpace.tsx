import { useState } from 'react'
import { Badge, Button, useToast } from 'prism'
import { Archive, ExternalLink, Pencil, RotateCcw } from 'lucide-react'
import { CATEGORY } from '../data/lab'
import { TaskBoard } from '../components/TaskBoard'
import { FileBox } from '../components/FileBox'
import { Async, PersonChip, PriorityBadge, ProjectIcon, StatusBadge } from '../components/ui'
import { api, fmtDate, useApi, type Project } from '../lib/api'
import { Timeline } from './Activity'

export function ProjectSpace({
  slug,
  task,
  meId,
  canManage,
  version,
  onEdit,
  onChanged,
}: {
  slug: string
  task?: number
  meId: number
  canManage: boolean
  version: number
  onEdit: (p: Project) => void
  onChanged: () => void
}) {
  const path = `/api/projects/${encodeURIComponent(slug)}`
  const { data: p, error, loading, reload } = useApi<Project>(`${path}?v=${version}`)
  const toast = useToast()
  const [confirming, setConfirming] = useState(false)
  const [tick, setTick] = useState(0) // gravou algo: a linha do tempo do projeto recarrega

  async function setStatus(status: string) {
    try {
      await api(path, { method: 'PATCH', body: { status } })
      toast.show({ title: status === 'ARCHIVED' ? 'Projeto arquivado' : 'Projeto restaurado', tone: 'success' })
      setConfirming(false)
      onChanged()
      reload()
    } catch (e) {
      toast.show({ title: 'Não foi possível alterar', description: (e as Error).message, tone: 'danger' })
    }
  }

  return (
    <Async loading={loading && !p} error={error} onRetry={reload}>
      {p && (
        <>
          <header className="lab-space-head">
            <ProjectIcon project={p} size={56} />
            <div className="lab-space-title">
              <span className="lab-label">
                Axolotl BR / {CATEGORY[p.category] ?? p.category}
              </span>
              <h1>{p.name}</h1>
              {p.description ? <p className="lab-hint">{p.description}</p> : null}
              <div className="lab-meta">
                <StatusBadge status={p.status} />
                <PriorityBadge priority={p.priority} />
                {p.tech.map((t) => (
                  <Badge key={t} label={t} size="sm" />
                ))}
              </div>
            </div>
            {canManage ? (
              <div className="lab-actions">
                <Button label="Editar" icon={Pencil} variant="outline" size="sm" onClick={() => onEdit(p)} />
                {p.status === 'ARCHIVED' ? (
                  <Button label="Restaurar" icon={RotateCcw} variant="outline" size="sm" onClick={() => setStatus('ACTIVE')} />
                ) : confirming ? (
                  <>
                    <Button label="Confirmar arquivamento" variant="destructive" size="sm" onClick={() => setStatus('ARCHIVED')} />
                    <Button label="Cancelar" variant="ghost" size="sm" onClick={() => setConfirming(false)} />
                  </>
                ) : (
                  <Button label="Arquivar" icon={Archive} variant="outline" size="sm" onClick={() => setConfirming(true)} />
                )}
              </div>
            ) : null}
          </header>

          <dl className="lab-facts">
            <div>
              <dt className="lab-label">Responsável</dt>
              <dd>
                <PersonChip person={p.owner} />
              </dd>
            </div>
            <div>
              <dt className="lab-label">Colaboradores</dt>
              <dd className="lab-people">
                {p.members.length ? p.members.map((m) => <PersonChip key={m.id} person={m} />) : <span className="lab-hint">—</span>}
              </dd>
            </div>
            <div>
              <dt className="lab-label">Repositório</dt>
              <dd>
                {p.repo_url ? (
                  <a href={p.repo_url} target="_blank" rel="noopener noreferrer" className="lab-link">
                    {p.repo_url.replace('https://github.com/', '')} <ExternalLink size={14} aria-hidden="true" />
                  </a>
                ) : (
                  <span className="lab-hint">Nenhum repositório associado</span>
                )}
              </dd>
            </div>
            <div>
              <dt className="lab-label">Prazo</dt>
              <dd className="mono">{fmtDate(p.due_date)}</dd>
            </div>
            <div>
              <dt className="lab-label">Criado em</dt>
              <dd className="mono">{fmtDate(p.created_at)}</dd>
            </div>
            <div>
              <dt className="lab-label">Atualizado em</dt>
              <dd className="mono">{fmtDate(p.updated_at)}</dd>
            </div>
          </dl>

          <TaskBoard
            slug={p.slug}
            meId={meId}
            canManage={canManage}
            archived={p.status === 'ARCHIVED'}
            canCreate={p.status !== 'ARCHIVED' && (canManage || p.owner?.id === meId || p.members.some((m) => m.id === meId))}
            openTask={task}
            onChanged={() => setTick((t) => t + 1)}
          />

          <section className="lab-section" aria-labelledby="pfiles-title">
            <h2 id="pfiles-title" className="lab-h2">
              Files
            </h2>
            <FileBox project={p.slug} meId={meId} canManage={canManage} />
          </section>

          <section className="lab-section" aria-labelledby="pact-title">
            <h2 id="pact-title" className="lab-h2">
              Atividade
            </h2>
            <Timeline key={`${version}-${tick}`} project={p.slug} size={15} />
          </section>
        </>
      )}
    </Async>
  )
}
