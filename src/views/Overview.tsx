import { useEffect, useState } from 'react'
import { Button, useToast } from 'prism'
import { Rocket, Tag } from 'lucide-react'
import { PRIORITY } from '../data/lab'
import { Async, CountUp, PersonChip, ProjectIcon, StatusBadge } from '../components/ui'
import { DueDate } from '../components/TaskBoard'
import { FocusTimer } from '../components/FocusTimer'
import { MonthCard } from '../components/MonthCard'
import { StatusDot, UptimeBars } from '../components/Ops'
import { TodoList } from '../components/TodoList'
import { Timeline } from './Activity'
import { ago, api, fmtDate, fmtDuration, fmtPct, useApi, type Overview as OverviewData, type Task } from '../lib/api'

// Command Center: abrir o Lab e entender o estado do ecossistema em segundos. Atualiza sozinho a cada minuto.
export function Overview({ canManage, onNew }: { canManage: boolean; onNew: () => void }) {
  const { data, error, loading, reload } = useApi<OverviewData>('/api/overview')
  useEffect(() => {
    const t = setInterval(reload, 60_000)
    return () => clearInterval(t)
  }, [reload])
  return (
    <Async loading={loading && !data} error={error} onRetry={reload}>
      {data && <Body d={data} canManage={canManage} onNew={onNew} onChanged={reload} />}
    </Async>
  )
}

// Tarefas com a pessoa como responsável: marcar a caixa conclui de verdade (PATCH status DONE).
function MineList({ tasks, total, onChanged }: { tasks: Task[]; total: number; onChanged: () => void }) {
  const toast = useToast()
  const [closing, setClosing] = useState<Set<number>>(new Set())
  async function finish(t: Task) {
    setClosing((s) => new Set(s).add(t.id))
    try {
      await api(`/api/tasks/${t.id}`, { method: 'PATCH', body: { status: 'DONE' } })
      toast.show({ title: 'Tarefa concluída', description: t.title, tone: 'success' })
      onChanged()
    } catch (e) {
      setClosing((s) => new Set([...s].filter((id) => id !== t.id)))
      toast.show({ title: 'Não foi possível concluir', description: (e as Error).message, tone: 'danger' })
    }
  }
  const shown = tasks.filter((t) => !closing.has(t.id))
  if (shown.length === 0) return <p className="lab-hint">Nenhuma tarefa aberta com você como responsável.</p>
  return (
    <ul className="lab-numbered">
      {shown.map((t) => (
        <li key={t.id} className="lab-mine">
          <input type="checkbox" className="lab-check" aria-label={`Concluir ${t.title}`} onChange={() => finish(t)} />
          <a href={`#/p/${t.project.slug}/${t.id}`} className="lab-numbered-row">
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
      {total > tasks.length ? (
        <li>
          <a href="#/tasks" className="lab-link lab-small">
            mais {total - tasks.length} em My Tasks
          </a>
        </li>
      ) : null}
    </ul>
  )
}

const daysLate = (iso: string) => Math.max(1, Math.round((Date.now() - new Date(`${iso}T00:00:00`).getTime()) / 86400000))

// O que pede ação agora: quedas, tarefas atrasadas, urgentes e projetos com prazo vencido. Cada linha leva ao lugar.
function Attention({ d }: { d: OverviewData }) {
  const down = d.infra.monitors.filter((m) => m.incident)
  const { late_tasks, late_total, urgent, late_projects } = d.attention
  if (!down.length && !late_tasks.length && !urgent.length && !late_projects.length)
    return <p className="lab-hint">Nada pedindo atenção agora: nenhum serviço fora do ar, tarefa atrasada ou urgente.</p>
  return (
    <ul className="lab-attn">
      {down.map((m) => (
        <li key={`m${m.id}`}>
          <a href="#/infra" className="lab-attn-row is-down">
            <StatusDot status="DOWN" />
            <span className="lab-line-main">
              <span className="lab-clip">{m.name} fora do ar</span>
              <span className="lab-hint lab-clip">
                há {fmtDuration((Date.now() - new Date(m.incident!.started_at).getTime()) / 1000)} · {m.incident!.cause}
              </span>
            </span>
          </a>
        </li>
      ))}
      {late_projects.map((p) => (
        <li key={`p${p.id}`}>
          <a href={`#/p/${p.slug}`} className="lab-attn-row">
            <ProjectIcon project={p} size={20} />
            <span className="lab-line-main">
              <span className="lab-clip">Prazo de {p.name} venceu</span>
              <span className="lab-hint">{fmtDate(p.due_date)}</span>
            </span>
          </a>
        </li>
      ))}
      {late_tasks.map((t) => (
        <li key={`l${t.id}`}>
          <a href={`#/p/${t.project.slug}/${t.id}`} className="lab-attn-row">
            <ProjectIcon project={t.project} size={20} />
            <span className="lab-line-main">
              <span className="lab-clip">{t.title}</span>
              <span className="lab-hint lab-clip">
                {t.project.name} · atrasada há {daysLate(t.due_date!)} {daysLate(t.due_date!) === 1 ? 'dia' : 'dias'}
                {t.assignee ? ` · ${t.assignee.name}` : ''}
              </span>
            </span>
          </a>
        </li>
      ))}
      {urgent.map((t) => (
        <li key={`u${t.id}`}>
          <a href={`#/p/${t.project.slug}/${t.id}`} className="lab-attn-row">
            <ProjectIcon project={t.project} size={20} />
            <span className="lab-line-main">
              <span className="lab-clip">{t.title}</span>
              <span className="lab-hint lab-clip">
                {t.project.name} · urgente{t.due_date ? ` · ${fmtDate(t.due_date)}` : ''}
              </span>
            </span>
          </a>
        </li>
      ))}
      {late_total > late_tasks.length ? <li className="lab-hint lab-small">e mais {late_total - late_tasks.length} tarefas atrasadas</li> : null}
    </ul>
  )
}

function Body({ d, canManage, onNew, onChanged }: { d: OverviewData; canManage: boolean; onNew: () => void; onChanged: () => void }) {
  const total = Object.values(d.projects).reduce((a, b) => a + b, 0)
  const s = d.infra.summary
  if (total === 0 && s.total === 0)
    return (
      <section className="lab-card lab-empty">
        <span className="lab-label">Ecossistema vazio</span>
        <p>Nenhum projeto nem serviço cadastrado ainda. Projetos ganham página com tarefas, releases e arquivos; serviços são monitorados em Infrastructure.</p>
        {canManage ? (
          <div className="lab-actions">
            <Button label="Criar o primeiro projeto" onClick={onNew} />
            <Button label="Abrir Infrastructure" variant="outline" href="#/infra" />
          </div>
        ) : (
          <p className="lab-hint">Peça a um manager ou admin para cadastrar.</p>
        )}
      </section>
    )

  const attention = d.attention.late_total + d.attention.urgent.length + d.attention.late_projects.length + s.down
  const tiles = [
    { label: 'Serviços no ar', value: s.total ? `${s.up}/${s.total}` : '—', hint: s.total ? (s.down ? `${s.down} fora do ar` : 'todos respondendo') : 'nenhum monitorado', warn: s.down > 0 },
    d.community.members === null
      ? { label: 'Membros no Discord', value: '—', hint: 'esperando o ALT' }
      : { label: 'Membros no Discord', value: d.community.members, hint: `${d.community.week.joins} entraram em 7 dias` },
    { label: 'Precisa de atenção', value: attention, hint: 'atrasos, urgências e quedas', warn: attention > 0 },
    { label: 'Entregas em 7 dias', value: d.shipped_7d, hint: 'releases e deploys registrados' },
  ]
  const services = d.infra.monitors.slice(0, 6)

  return (
    <div className="lab-dash">
      <section className="lab-stats" aria-label="Estado do ecossistema">
        {tiles.map((t) => (
          <article key={t.label} className={`lab-stat ${t.warn ? 'is-warn' : ''}`}>
            <span className="lab-stat-head">{t.label}</span>
            <strong className="lab-stat-value">{typeof t.value === 'number' ? <CountUp value={t.value} format={(n) => n.toLocaleString('pt-BR')} /> : t.value}</strong>
            <span className="lab-hint">{t.hint}</span>
          </article>
        ))}
      </section>

      <div className="lab-dash-grid">
        <section className="lab-panel lab-span-2" aria-labelledby="cc-services">
          <header className="lab-panel-head">
            <h2 id="cc-services">Serviços</h2>
            <a href="#/infra" className="lab-link lab-small">
              Infrastructure
            </a>
          </header>
          {services.length === 0 ? (
            <p className="lab-hint">
              Nenhum serviço monitorado ainda. Em Infrastructure um admin cadastra o site, a API (o Lab chama a URL) ou o bot (o bot
              chama o Lab, heartbeat).
            </p>
          ) : (
            <ul className="lab-svc-list">
              {services.map((m) => (
                <li key={m.id}>
                  <a href="#/infra" className="lab-svc-row">
                    <StatusDot status={m.status} />
                    <span className="lab-line-main">
                      <span className="lab-clip">{m.name}</span>
                      <span className="lab-hint lab-clip">
                        {m.incident ? `fora do ar · ${m.incident.cause}` : m.status === 'UNKNOWN' ? 'esperando a primeira checagem' : m.status === 'PAUSED' ? 'pausado' : `uptime 24 h ${fmtPct(m.uptime['24h'])}`}
                      </span>
                    </span>
                    <UptimeBars bars={m.bars} label={`${m.name}: últimas 24 horas`} />
                    <span className="mono lab-hint lab-svc-num">
                      {m.kind === 'HTTP' ? (m.last_latency_ms === null ? '—' : `${m.last_latency_ms} ms`) : m.last_ok_at ? ago(m.last_ok_at) : '—'}
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="lab-panel" aria-labelledby="cc-attn">
          <header className="lab-panel-head">
            <h2 id="cc-attn">Precisa de atenção</h2>
          </header>
          <Attention d={d} />
        </section>

        <section className="lab-panel lab-span-2" aria-labelledby="ov-mine">
          <header className="lab-panel-head">
            <h2 id="ov-mine">Pra fazer agora</h2>
            <a href="#/tasks" className="lab-link lab-small">
              My Tasks
            </a>
          </header>
          <div className="lab-todo-split">
            <section aria-labelledby="ov-mine-tasks">
              <h3 id="ov-mine-tasks" className="lab-subhead">
                Tarefas com você
              </h3>
              <MineList tasks={d.mine.tasks} total={d.mine.total} onChanged={onChanged} />
            </section>
            <section aria-labelledby="ov-mine-list">
              <h3 id="ov-mine-list" className="lab-subhead">
                Minha lista
              </h3>
              <TodoList compact />
            </section>
          </div>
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

        <section className="lab-panel lab-span-2" aria-labelledby="ov-recent">
          <header className="lab-panel-head">
            <h2 id="ov-recent">Projetos em andamento</h2>
            <a href="#/projects" className="lab-link lab-small">
              todos os projetos
            </a>
          </header>
          <ul className="lab-pcards">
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

        <section className="lab-panel" aria-labelledby="cc-activity">
          <header className="lab-panel-head">
            <h2 id="cc-activity">Atividade recente</h2>
            <a href="#/activity" className="lab-link lab-small">
              Activity Center
            </a>
          </header>
          <Timeline size={6} paged={false} />
        </section>

        <section className="lab-panel" aria-labelledby="cc-deploys">
          <header className="lab-panel-head">
            <h2 id="cc-deploys">Últimas entregas</h2>
          </header>
          {d.releases.length === 0 ? (
            <p className="lab-hint">Nenhuma release ou deploy registrado. Registre no Project Space ou mande pela automação (/hooks/deploy).</p>
          ) : (
            <ul className="lab-numbered">
              {d.releases.map((r) => (
                <li key={r.id}>
                  <a href={`#/p/${r.project.slug}`} className="lab-numbered-row">
                    <span className="lab-feed-icon" aria-hidden="true">
                      {r.kind === 'DEPLOY' ? <Rocket size={14} /> : <Tag size={14} />}
                    </span>
                    <span className="lab-line-main">
                      <span className="lab-clip">
                        {r.project.name} <span className="mono">{r.version}</span>
                      </span>
                      <span className="lab-hint lab-clip">
                        {r.kind === 'DEPLOY' ? `deploy${r.environment ? ` em ${r.environment}` : ''}` : 'release'}
                        {r.source === 'api' ? ' · automático' : r.created_by ? ` · ${r.created_by.name}` : ''} · {ago(r.at)}
                      </span>
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="lab-panel" aria-labelledby="ov-due">
          <header className="lab-panel-head">
            <h2 id="ov-due">Vencendo em 7 dias</h2>
            <a href="#/calendar" className="lab-link lab-small">
              calendário
            </a>
          </header>
          {d.due_tasks.length === 0 ? (
            <p className="lab-hint">Nenhuma tarefa aberta vence nesta semana.</p>
          ) : (
            <ul className="lab-numbered">
              {d.due_tasks.map((t) => (
                <li key={t.id}>
                  <a href={`#/p/${t.project.slug}/${t.id}`} className="lab-numbered-row">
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
