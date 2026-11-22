import { Button } from 'prism'
import { AlertTriangle, CheckCircle2, ChevronRight, FolderPlus, Paperclip, Plus, Rocket, Users } from 'lucide-react'
import { PRIORITY, STATUS } from '../data/lab'
import { Async, CountUp, PersonChip, ProjectIcon, StatusBadge } from '../components/ui'
import { DueDate } from '../components/TaskBoard'
import { FocusTimer } from '../components/FocusTimer'
import { MonthCard } from '../components/MonthCard'
import { fmtDate, useApi, type Overview as OverviewData } from '../lib/api'

export function Overview({ canManage, onNew }: { canManage: boolean; onNew: () => void }) {
  const { data, error, loading, reload } = useApi<OverviewData>('/api/overview')
  return (
    <Async loading={loading} error={error} onRetry={reload}>
      {data && <Body d={data} canManage={canManage} onNew={onNew} />}
    </Async>
  )
}

const rtf = new Intl.RelativeTimeFormat('pt-BR', { numeric: 'auto' })
function ago(iso: string) {
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000)
  if (min < 1) return 'agora'
  if (min < 60) return rtf.format(-min, 'minute')
  if (min < 60 * 24) return rtf.format(-Math.round(min / 60), 'hour')
  if (min < 60 * 24 * 30) return rtf.format(-Math.round(min / 1440), 'day')
  return fmtDate(iso)
}

// sem dados, o mapa aparece apagado (mesmo formato) com a explicação por cima
const GHOST = [0, 1, 2, 3].map((i) => ({ slug: `ghost-${i}`, name: '', color: '', counts: Array<number>(12).fill(0) }))

function Heat({ heat }: { heat: OverviewData['heat'] }) {
  const max = Math.max(1, ...heat.rows.flatMap((r) => r.counts))
  const label = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })
  const empty = heat.rows.length === 0
  return (
    <div className="lab-heat-wrap">
      <div
        className={`lab-heat ${empty ? 'is-ghost' : ''}`}
        role={empty ? undefined : 'table'}
        aria-hidden={empty || undefined}
        aria-label={empty ? undefined : 'Tarefas criadas e concluídas por projeto e semana'}
      >
      {(empty ? GHOST : heat.rows).map((r, ri) => (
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
      {empty && (
        <div className="lab-heat-empty">
          <strong>O mapa acende com o trabalho</strong>
          <p className="lab-hint">Cada quadrado é uma semana de um projeto: quanto mais tarefas criadas e concluídas, mais forte o roxo.</p>
          <a href="#/projects" className="lab-link lab-small">
            abrir um projeto e criar tarefas
          </a>
        </div>
      )}
    </div>
  )
}

const FEED = {
  task_new: { icon: Plus, verb: 'criou a tarefa', verbMany: 'criou', fallback: 'Tarefa criada' },
  task_done: { icon: CheckCircle2, verb: '', verbMany: '', fallback: 'Tarefa concluída' },
  project: { icon: FolderPlus, verb: '', verbMany: '', fallback: 'Projeto criado' },
  file: { icon: Paperclip, verb: 'enviou', verbMany: 'enviou', fallback: 'Arquivo enviado' },
} as const

// "enviou 8 arquivos", "3 tarefas concluídas": o texto do evento só aparece quando é um só
const MANY = {
  task_new: (n: number) => `${n} tarefas`,
  task_done: (n: number) => `${n} tarefas concluídas`,
  project: (n: number) => `${n} projetos`,
  file: (n: number) => `${n} arquivos`,
} as const

function Feed({ feed }: { feed: OverviewData['feed'] }) {
  if (feed.length === 0)
    return <p className="lab-hint">Nada por aqui ainda. Tarefas, arquivos e projetos novos aparecem aqui conforme a equipe trabalha.</p>
  return (
    <ol className="lab-feed lab-stagger">
      {feed.map((e, i) => {
        const k = FEED[e.kind]
        return (
          <li key={i}>
            <a href={e.project ? `#/p/${e.project.slug}` : '#/files'} className={`lab-feed-row is-${e.kind}`}>
              <span className="lab-feed-icon" aria-hidden="true">
                <k.icon size={14} />
              </span>
              <span className="lab-line-main">
                <span className="lab-feed-text">
                  {e.count > 1 ? (
                    <>
                      {e.who && k.verbMany ? <strong>{e.who.name} </strong> : null}
                      {k.verbMany ? `${k.verbMany} ` : ''}
                      <em>{MANY[e.kind](e.count)}</em>
                    </>
                  ) : e.who && k.verb ? (
                    <>
                      <strong>{e.who.name}</strong> {k.verb} <em>{e.text}</em>
                    </>
                  ) : (
                    <>
                      {k.fallback}: <em>{e.text}</em>
                    </>
                  )}
                </span>
                <span className="lab-hint lab-clip">
                  {e.project && e.kind !== 'project' ? `${e.project.name} · ` : ''}
                  <time dateTime={e.at}>{ago(e.at)}</time>
                </span>
              </span>
            </a>
          </li>
        )
      })}
    </ol>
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
        <section className="lab-panel lab-span-2" aria-labelledby="ov-mine">
          <header className="lab-panel-head">
            <h2 id="ov-mine">Pra fazer agora</h2>
            <a href="#/tasks" className="lab-link lab-small">
              {d.mine.total > d.mine.tasks.length ? `ver as ${d.mine.total} tarefas` : 'minhas tarefas'}
            </a>
          </header>
          {d.mine.tasks.length === 0 ? (
            <p className="lab-hint">Nenhuma tarefa aberta com você como responsável.</p>
          ) : (
            <ul className="lab-numbered lab-stagger">
              {d.mine.tasks.map((t) => (
                <li key={t.id}>
                  <a href={`#/p/${t.project.slug}`} className="lab-numbered-row">
                    <ProjectIcon project={t.project} size={26} />
                    <span className="lab-line-main">
                      <span className="lab-clip">{t.title}</span>
                      <span className="lab-hint lab-clip">
                        {t.project.name} · {PRIORITY[t.priority].label}
                      </span>
                    </span>
                    <DueDate task={t} />
                  </a>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="lab-panel" aria-labelledby="ov-month">
          <header className="lab-panel-head">
            <h2 id="ov-month">Este mês</h2>
            <a href="#/calendar" className="lab-link lab-small">
              calendário
            </a>
          </header>
          <MonthCard />
        </section>

        <section className="lab-panel lab-span-2" aria-labelledby="ov-heat">
          <header className="lab-panel-head">
            <h2 id="ov-heat">Atividade</h2>
            <span className="mono lab-hint">tarefas criadas + concluídas · 12 semanas</span>
          </header>
          <Heat heat={d.heat} />
        </section>

        <section className="lab-panel" aria-labelledby="ov-feed">
          <header className="lab-panel-head">
            <h2 id="ov-feed">O que aconteceu</h2>
          </header>
          <Feed feed={d.feed} />
        </section>

        <section className="lab-panel lab-span-2" aria-labelledby="ov-recent">
          <header className="lab-panel-head">
            <h2 id="ov-recent">Projetos em movimento</h2>
            <a href="#/projects" className="lab-link lab-small">
              todos os projetos
            </a>
          </header>
          <ul className="lab-pcards lab-stagger">
            {d.recent.map((p) => {
              const pct = p.tasks.total ? Math.round((p.tasks.done / p.tasks.total) * 100) : 0
              return (
                <li key={p.id}>
                  <a href={`#/p/${p.slug}`} className="lab-pcard">
                    <span className="lab-pcard-head">
                      <ProjectIcon project={p} size={32} />
                      <strong className="lab-clip">{p.name}</strong>
                      <StatusBadge status={p.status} />
                    </span>
                    <span className="lab-hint lab-pcard-desc">{p.description || 'Sem descrição ainda.'}</span>
                    <span className="lab-pcard-pill">
                      <span className="mono lab-small">{p.tasks.total ? `${p.tasks.done} de ${p.tasks.total}` : 'sem tarefas'}</span>
                      <span className="lab-bar" aria-hidden="true">
                        <i style={{ width: `${pct}%` }} />
                      </span>
                      <span className="mono lab-small">{pct}%</span>
                    </span>
                    {p.open.length > 0 && (
                      <ul className="lab-pcard-todo">
                        {p.open.map((t, k) => (
                          <li key={k}>
                            <span className="lab-clip">{t}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                    <span className="lab-pcard-foot">
                      <PersonChip person={p.owner} />
                      <span className="lab-hint lab-small">
                        <time dateTime={p.updated_at}>{ago(p.updated_at)}</time>
                      </span>
                    </span>
                  </a>
                </li>
              )
            })}
          </ul>
        </section>

        <section className="lab-panel" aria-labelledby="ov-status">
          <header className="lab-panel-head">
            <h2 id="ov-status">Por status</h2>
          </header>
          <ul className="lab-bars">
            {Object.entries(STATUS).map(([id, st], i) => (
              <li key={id}>
                <span>{st.label}</span>
                <span className="lab-bar" aria-hidden="true">
                  <i style={{ width: `${(d.projects[id] / total) * 100}%`, animationDelay: `${i * 60}ms` }} />
                </span>
                <span className="mono">{d.projects[id]}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="lab-panel" aria-labelledby="ov-due">
          <header className="lab-panel-head">
            <h2 id="ov-due">Vencendo em 7 dias</h2>
            <a href="#/tasks" className="lab-link lab-small">
              minhas tarefas
            </a>
          </header>
          {d.due_tasks.length === 0 ? (
            <p className="lab-hint">Nenhuma tarefa aberta vence nesta semana.</p>
          ) : (
            <ul className="lab-numbered lab-stagger">
              {d.due_tasks.map((t) => (
                <li key={t.id}>
                  <a href={`#/p/${t.project.slug}`} className="lab-numbered-row">
                    <ProjectIcon project={t.project} size={26} />
                    <span className="lab-line-main">
                      <span className="lab-clip">{t.title}</span>
                      <span className="lab-hint lab-clip">
                        {t.project.name}
                        {t.assignee ? ` · ${t.assignee.name}` : ' · sem responsável'}
                      </span>
                    </span>
                    <DueDate task={t} />
                  </a>
                </li>
              ))}
            </ul>
          )}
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

        <section className="lab-panel" aria-labelledby="ov-focus">
          <header className="lab-panel-head">
            <h2 id="ov-focus">Foco</h2>
            <span className="mono lab-hint">25 · 5 · 25 · 15 min</span>
          </header>
          <FocusTimer />
        </section>
      </div>
    </div>
  )
}
