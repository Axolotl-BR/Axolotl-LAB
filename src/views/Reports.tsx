import { Async, CountUp, ProjectIcon } from '../components/ui'
import { Heat, type HeatData } from '../components/Heat'
import { STATUS, TASK_STATUS } from '../data/lab'
import { fmtMoney, useApi, type Project } from '../lib/api'
import { MoneyChart } from './Finances'

type ReportData = {
  tasks_by_status: Record<string, number>
  overdue_tasks: number
  projects_by_status: Record<string, number>
  weeks: { week: string; created: number; completed: number }[]
  projects: (Pick<Project, 'slug' | 'name' | 'color' | 'icon'> & { total: number; done: number })[]
  people: { name: string; open: number }[]
  finance: { month: string; in: number; out: number; balance: number }[] | null
  heat: HeatData
}

// Tudo calculado no servidor, na hora, a partir do banco. Sem dado: a seção diz que não há dado.
export function Reports() {
  const { data, error, loading, reload } = useApi<ReportData>('/api/reports')
  return (
    <Async loading={loading && !data} error={error} onRetry={reload}>
      {data && <Body d={data} />}
    </Async>
  )
}

export function Bars({ rows, total, wide }: { rows: { label: string; value: number }[]; total: number; wide?: boolean }) {
  return (
    <ul className={`lab-bars ${wide ? 'is-wide' : ''}`}>
      {rows.map((r) => (
        <li key={r.label}>
          <span>{r.label}</span>
          <span className="lab-bar" aria-hidden="true">
            <i style={{ width: `${total ? (r.value / total) * 100 : 0}%` }} />
          </span>
          <span className="mono">{r.value}</span>
        </li>
      ))}
    </ul>
  )
}

function Body({ d }: { d: ReportData }) {
  const totalTasks = Object.values(d.tasks_by_status).reduce((a, b) => a + b, 0)
  const open = totalTasks - (d.tasks_by_status.DONE ?? 0)
  const last = d.weeks[d.weeks.length - 1]
  const maxWeek = Math.max(1, ...d.weeks.flatMap((w) => [w.created, w.completed]))
  const totalProjects = Object.values(d.projects_by_status).reduce((a, b) => a + b, 0)
  const tiles = [
    { label: 'Tarefas abertas', value: open },
    { label: 'Concluídas na semana', value: last?.completed ?? 0 },
    { label: 'Criadas na semana', value: last?.created ?? 0 },
    { label: 'Tarefas atrasadas', value: d.overdue_tasks, warn: d.overdue_tasks > 0 },
  ]

  return (
    <div className="lab-stack">
      <section className="lab-tiles" aria-label="Indicadores">
        {tiles.map((t) => (
          <article key={t.label} className={`lab-card ${t.warn ? 'is-warn' : ''}`}>
            <span className="lab-label">{t.label}</span>
            <strong className="lab-value">
              <CountUp value={t.value} />
            </strong>
          </article>
        ))}
      </section>

      <section aria-labelledby="r-weeks" className="lab-section">
        <h2 id="r-weeks" className="lab-h2">
          Ritmo das últimas 8 semanas
        </h2>
        {totalTasks === 0 ? (
          <p className="lab-hint">Ainda não há tarefas. O gráfico aparece quando os projetos ganharem tarefas.</p>
        ) : (
          <div className="lab-chart" role="list">
            {d.weeks.map((w) => {
              const day = new Date(`${w.week}T00:00:00`).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })
              return (
                <span key={w.week} role="listitem" className="lab-chart-col" aria-label={`Semana de ${day}: ${w.created} criadas, ${w.completed} concluídas`}>
                  <span className="lab-chart-bars" aria-hidden="true">
                    <i className="is-new" style={{ height: `${(w.created / maxWeek) * 100}%` }} />
                    <i className="is-in" style={{ height: `${(w.completed / maxWeek) * 100}%` }} />
                  </span>
                  <span className="mono lab-hint" aria-hidden="true">
                    {day}
                  </span>
                </span>
              )
            })}
            <span className="lab-legend mono lab-hint" aria-hidden="true">
              <i className="is-new" /> criadas <i className="is-in" /> concluídas
            </span>
          </div>
        )}
      </section>

      <section aria-labelledby="r-heat" className="lab-section">
        <h2 id="r-heat" className="lab-h2">
          Atividade por projeto · 12 semanas
        </h2>
        <Heat heat={d.heat} />
      </section>

      <div className="lab-cols">
        <section aria-labelledby="r-tasks">
          <h2 id="r-tasks" className="lab-h2">
            Tarefas por status
          </h2>
          <Bars rows={Object.entries(TASK_STATUS).map(([id, s]) => ({ label: s.label, value: d.tasks_by_status[id] ?? 0 }))} total={totalTasks} />
        </section>
        <section aria-labelledby="r-projs">
          <h2 id="r-projs" className="lab-h2">
            Projetos por status
          </h2>
          <Bars rows={Object.entries(STATUS).map(([id, s]) => ({ label: s.label, value: d.projects_by_status[id] ?? 0 }))} total={totalProjects} />
        </section>
      </div>

      <div className="lab-cols">
        <section aria-labelledby="r-progress">
          <h2 id="r-progress" className="lab-h2">
            Progresso por projeto
          </h2>
          {d.projects.length === 0 ? (
            <p className="lab-hint">Nenhum projeto com tarefas ainda.</p>
          ) : (
            <ul className="lab-progress">
              {d.projects.map((p) => {
                const pct = Math.round((p.done / p.total) * 100)
                return (
                  <li key={p.slug}>
                    <a href={`#/p/${p.slug}`} className="lab-line">
                      <ProjectIcon project={p} size={24} />
                      <span className="lab-line-main">
                        {p.name}
                        <span className="lab-bar" aria-hidden="true">
                          <i style={{ width: `${pct}%`, background: p.color }} />
                        </span>
                      </span>
                      <span className="mono lab-hint">
                        {p.done}/{p.total} · {pct}%
                      </span>
                    </a>
                  </li>
                )
              })}
            </ul>
          )}
        </section>
        <section aria-labelledby="r-people">
          <h2 id="r-people" className="lab-h2">
            Tarefas abertas por pessoa
          </h2>
          {d.people.length === 0 ? (
            <p className="lab-hint">Nenhuma tarefa aberta com responsável.</p>
          ) : (
            <Bars rows={d.people.map((p) => ({ label: p.name, value: p.open }))} total={Math.max(...d.people.map((p) => p.open))} />
          )}
        </section>
      </div>

      {d.finance ? (
        <section aria-labelledby="r-money" className="lab-section">
          <h2 id="r-money" className="lab-h2">
            Finanças · 6 meses
          </h2>
          <p className="lab-hint">
            Saldo no período: {fmtMoney(d.finance.reduce((a, m) => a + m.balance, 0))}.{' '}
            <a href="#/finance" className="lab-link">
              Abrir Finanças
            </a>
          </p>
          <MoneyChart history={d.finance} />
        </section>
      ) : null}
    </div>
  )
}
