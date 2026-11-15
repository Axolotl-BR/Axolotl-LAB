import { useEffect, useState } from 'react'
import { Button, Input, Select } from 'prism'
import { Plus } from 'lucide-react'
import { CATEGORY, options, STATUS } from '../data/lab'
import { Async, PersonChip, PriorityBadge, ProjectIcon, StatusBadge } from '../components/ui'
import { fmtDate, useApi, type Project } from '../lib/api'

const ALL = ''

export function Projects({ canManage, onNew, version }: { canManage: boolean; onNew: () => void; version: number }) {
  const [q, setQ] = useState('')
  const [debounced, setDebounced] = useState('')
  const [status, setStatus] = useState(ALL)
  const [category, setCategory] = useState(ALL)

  useEffect(() => {
    const t = setTimeout(() => setDebounced(q), 250)
    return () => clearTimeout(t)
  }, [q])

  const params = new URLSearchParams({ q: debounced, status, category, v: String(version) })
  const { data, error, loading, reload } = useApi<Project[]>(`/api/projects?${params}`)
  const filtering = Boolean(debounced || status || category)

  return (
    <>
      <div className="lab-toolbar">
        <Input label="Buscar" hideLabel type="search" placeholder="Buscar projetos" value={q} onChange={setQ} />
        <Select
          label="Status"
          hideLabel
          variant="compact"
          value={status}
          onChange={setStatus}
          options={[{ id: ALL, label: 'Abertos (sem arquivados)' }, ...options(STATUS)]}
        />
        <Select
          label="Categoria"
          hideLabel
          variant="compact"
          value={category}
          onChange={setCategory}
          options={[{ id: ALL, label: 'Todas as categorias' }, ...options(CATEGORY)]}
        />
        {canManage ? <Button label="Novo projeto" icon={Plus} onClick={onNew} /> : null}
      </div>

      <Async loading={loading && !data} error={error} onRetry={reload}>
        {data && data.length === 0 ? (
          <section className="lab-card lab-empty">
            <span className="mono lab-label">{filtering ? 'sem resultado' : 'nenhum projeto'}</span>
            <p>{filtering ? 'Nenhum projeto bate com esses filtros.' : 'Ainda não há projetos cadastrados.'}</p>
          </section>
        ) : (
          <div className="lab-tablewrap">
            <table className="lab-table">
              <thead>
                <tr>
                  <th>Projeto</th>
                  <th>Categoria</th>
                  <th>Status</th>
                  <th>Prioridade</th>
                  <th>Responsável</th>
                  <th>Prazo</th>
                  <th>Atualizado</th>
                </tr>
              </thead>
              <tbody>
                {data?.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <a href={`#/p/${p.slug}`} className="lab-pname">
                        <ProjectIcon project={p} size={32} />
                        <span>
                          <strong>{p.name}</strong>
                          <span className="lab-hint lab-clip">{p.description}</span>
                        </span>
                      </a>
                    </td>
                    <td>{CATEGORY[p.category] ?? p.category}</td>
                    <td>
                      <StatusBadge status={p.status} />
                    </td>
                    <td>
                      <PriorityBadge priority={p.priority} />
                    </td>
                    <td>
                      <PersonChip person={p.owner} />
                    </td>
                    <td className="mono">{fmtDate(p.due_date)}</td>
                    <td className="mono">{fmtDate(p.updated_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Async>
    </>
  )
}
