import { Button } from 'prism'
import { STATUS } from '../data/lab'
import { Async, CountUp, ProjectIcon, StatusBadge } from '../components/ui'
import { fmtDate, useApi, type Overview as OverviewData } from '../lib/api'

export function Overview({ canManage, onNew }: { canManage: boolean; onNew: () => void }) {
  const { data, error, loading, reload } = useApi<OverviewData>('/api/overview')
  return (
    <Async loading={loading} error={error} onRetry={reload}>
      {data && <Body d={data} canManage={canManage} onNew={onNew} />}
    </Async>
  )
}

function Body({ d, canManage, onNew }: { d: OverviewData; canManage: boolean; onNew: () => void }) {
  const total = Object.values(d.projects).reduce((a, b) => a + b, 0)
  if (total === 0)
    return (
      <section className="lab-card lab-empty">
        <span className="mono lab-label">workspace vazio</span>
        <p>Nenhum projeto cadastrado ainda. Cada projeto ganha uma página própria com status, responsáveis e repositório.</p>
        {canManage ? (
          <div>
            <Button label="Criar o primeiro projeto" onClick={onNew} />
          </div>
        ) : (
          <p className="lab-hint">Peça a um manager ou admin para cadastrar.</p>
        )}
      </section>
    )

  const tiles = [
    { label: 'Ativos', value: d.projects.ACTIVE, hint: 'projetos em andamento' },
    { label: 'Concluídos', value: d.projects.COMPLETED, hint: 'projetos entregues' },
    { label: 'Atrasados', value: d.overdue, hint: 'prazo vencido, ainda abertos', warn: d.overdue > 0 },
    { label: 'Membros', value: d.members, hint: 'já entraram no Lab' },
  ]
  return (
    <>
      <section className="lab-tiles lab-stagger" aria-label="Resumo">
        {tiles.map((t) => (
          <article key={t.label} className={`lab-card ${t.warn ? 'is-warn' : ''}`}>
            <span className="mono lab-label">{t.label}</span>
            <strong className="lab-value">
              <CountUp value={t.value} />
            </strong>
            <span className="lab-hint">{t.hint}</span>
          </article>
        ))}
      </section>

      <div className="lab-cols">
        <section aria-label="Atualizados recentemente">
          <h2 className="lab-h2">Atualizados recentemente</h2>
          <ul className="lab-lines lab-stagger">
            {d.recent.map((p) => (
              <li key={p.id}>
                <a href={`#/p/${p.slug}`} className="lab-line">
                  <ProjectIcon project={p} size={28} />
                  <span className="lab-line-main">{p.name}</span>
                  <StatusBadge status={p.status} />
                  <span className="mono lab-hint">{fmtDate(p.updated_at)}</span>
                </a>
              </li>
            ))}
          </ul>
        </section>

        <section aria-label="Próximos prazos">
          <h2 className="lab-h2">Próximos prazos</h2>
          {d.deadlines.length === 0 ? (
            <p className="lab-hint">Nenhum projeto aberto com prazo futuro.</p>
          ) : (
            <ul className="lab-lines">
              {d.deadlines.map((p) => (
                <li key={p.id}>
                  <a href={`#/p/${p.slug}`} className="lab-line">
                    <ProjectIcon project={p} size={28} />
                    <span className="lab-line-main">{p.name}</span>
                    <span className="mono lab-hint">{fmtDate(p.due_date)}</span>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section aria-label="Projetos por status">
        <h2 className="lab-h2">Por status</h2>
        <ul className="lab-bars">
          {Object.entries(STATUS).map(([id, s]) => (
            <li key={id}>
              <span>{s.label}</span>
              <span className="lab-bar" aria-hidden="true">
                <i style={{ width: `${(d.projects[id] / total) * 100}%`, animationDelay: `${Object.keys(STATUS).indexOf(id) * 60}ms` }} />
              </span>
              <span className="mono">{d.projects[id]}</span>
            </li>
          ))}
        </ul>
      </section>
    </>
  )
}
