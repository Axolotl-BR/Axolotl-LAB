import { Button } from 'prism'
import { AlertTriangle, CheckCircle2, ChevronRight, Rocket, Users } from 'lucide-react'
import { STATUS } from '../data/lab'
import { Async, CountUp, PersonChip, ProjectIcon, StatusBadge } from '../components/ui'
import { fmtDate, useApi, type Overview as OverviewData } from '../lib/api'

export function Overview({ canManage, onNew }: { canManage: boolean; onNew: () => void }) {
  const { data, error, loading, reload } = useApi<OverviewData>('/api/overview')
  return (
    <Async loading={loading} error={error} onRetry={reload}>
      {data && <Body d={data} canManage={canManage} onNew={onNew} />}
    </Async>
  )
}

function Heat({ heat }: { heat: OverviewData['heat'] }) {
  const max = Math.max(1, ...heat.rows.flatMap((r) => r.counts))
  const label = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })
  if (heat.rows.length === 0)
    return <p className="lab-hint">Sem atividade nas últimas 12 semanas. O mapa acende quando os projetos ganham e concluem tarefas.</p>
  return (
    <div className="lab-heat" role="table" aria-label="Tarefas criadas e concluídas por projeto e semana">
      {heat.rows.map((r, ri) => (
        <div key={r.slug} className="lab-heat-row" role="row">
          <a href={`#/p/${r.slug}`} className="lab-heat-name lab-clip" role="rowheader">
            {r.name}
          </a>
          {r.counts.map((n, i) => (
            <span
              key={i}
              role="cell"
              className="lab-heat-cell"
              title={`${r.name}, semana de ${label(heat.weeks[i])}: ${n}`}
              aria-label={`semana de ${label(heat.weeks[i])}: ${n}`}
              style={{ '--k': n / max, animationDelay: `${(ri * 12 + i) * 12}ms` } as React.CSSProperties}
            />
          ))}
        </div>
      ))}
      <div className="lab-heat-row lab-heat-axis" aria-hidden="true">
        <span />
        {heat.weeks.map((w, i) => (
          <span key={w} className="mono">
            {i % 2 === 0 ? label(w) : ''}
          </span>
        ))}
      </div>
    </div>
  )
}

function Body({ d, canManage, onNew }: { d: OverviewData; canManage: boolean; onNew: () => void }) {
  const total = Object.values(d.projects).reduce((a, b) => a + b, 0)
  if (total === 0)
    return (
      <section className="lab-card lab-empty">
        <span className="mono lab-label">workspace vazio</span>
        <p>Nenhum projeto cadastrado ainda. Cada projeto ganha uma página própria com status, responsáveis, tarefas e arquivos.</p>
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
    { label: 'Ativos', value: d.projects.ACTIVE, hint: 'projetos em andamento', icon: Rocket, tone: 'is-brand' },
    { label: 'Concluídos', value: d.projects.COMPLETED, hint: 'projetos entregues', icon: CheckCircle2, tone: 'is-ok' },
    { label: 'Atrasados', value: d.overdue, hint: 'prazo vencido, ainda abertos', icon: AlertTriangle, tone: d.overdue > 0 ? 'is-warn' : '' },
    { label: 'Membros', value: d.members, hint: 'já entraram no Lab', icon: Users, tone: '' },
  ]
  return (
    <div className="lab-dash">
      <section className="lab-stats lab-stagger" aria-label="Resumo">
        {tiles.map((t) => (
          <article key={t.label} className={`lab-stat ${t.tone}`}>
            <span className="lab-stat-head">
              <span className="lab-chip" aria-hidden="true">
                <t.icon size={16} />
              </span>
              {t.label}
            </span>
            <strong className="lab-stat-value">
              <CountUp value={t.value} />
            </strong>
            <span className="lab-hint">{t.hint}</span>
          </article>
        ))}
      </section>

      <div className="lab-dash-grid">
        <section className="lab-panel lab-span-2" aria-labelledby="ov-heat">
          <header className="lab-panel-head">
            <h2 id="ov-heat">Atividade</h2>
            <span className="mono lab-hint">tarefas criadas + concluídas · 12 semanas</span>
          </header>
          <Heat heat={d.heat} />
        </section>

        <section className="lab-panel" aria-labelledby="ov-dead">
          <header className="lab-panel-head">
            <h2 id="ov-dead">Próximos prazos</h2>
            <a href="#/calendar" className="lab-link lab-small">
              calendário
            </a>
          </header>
          {d.deadlines.length === 0 ? (
            <p className="lab-hint">Nenhum projeto aberto com prazo futuro.</p>
          ) : (
            <ol className="lab-numbered lab-stagger">
              {d.deadlines.map((p, i) => (
                <li key={p.id}>
                  <a href={`#/p/${p.slug}`} className="lab-numbered-row">
                    <span className="lab-num-badge mono">{i + 1}</span>
                    <span className="lab-line-main">
                      <span className="lab-clip">{p.name}</span>
                      <span className="lab-hint">{fmtDate(p.due_date)}</span>
                    </span>
                    <ChevronRight size={16} aria-hidden="true" />
                  </a>
                </li>
              ))}
            </ol>
          )}
        </section>

        <section className="lab-panel" aria-labelledby="ov-status">
          <header className="lab-panel-head">
            <h2 id="ov-status">Por status</h2>
          </header>
          <ul className="lab-bars">
            {Object.entries(STATUS).map(([id, s], i) => (
              <li key={id}>
                <span>{s.label}</span>
                <span className="lab-bar" aria-hidden="true">
                  <i style={{ width: `${(d.projects[id] / total) * 100}%`, animationDelay: `${i * 60}ms` }} />
                </span>
                <span className="mono">{d.projects[id]}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="lab-panel lab-span-2 lab-panel-flush" aria-labelledby="ov-recent">
          <header className="lab-panel-head">
            <h2 id="ov-recent">Atualizados recentemente</h2>
            <a href="#/projects" className="lab-link lab-small">
              todos os projetos
            </a>
          </header>
          <div className="lab-tablewrap">
            <table className="lab-table">
              <thead>
                <tr>
                  <th>Projeto</th>
                  <th>Responsável</th>
                  <th>Status</th>
                  <th>Atualizado</th>
                </tr>
              </thead>
              <tbody>
                {d.recent.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <a href={`#/p/${p.slug}`} className="lab-pname">
                        <ProjectIcon project={p} size={30} />
                        <span>
                          <strong>{p.name}</strong>
                          <span className="lab-hint lab-clip">{p.description || '—'}</span>
                        </span>
                      </a>
                    </td>
                    <td>
                      <PersonChip person={p.owner} />
                    </td>
                    <td>
                      <StatusBadge status={p.status} />
                    </td>
                    <td className="mono">{fmtDate(p.updated_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  )
}
