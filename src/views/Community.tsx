import { useEffect } from 'react'
import { AlertTriangle, Ban, Clock, ShieldCheck, UserX, type LucideIcon } from 'lucide-react'
import { Async, CountUp } from '../components/ui'
import { ago, useApi, type Activity, type CommunityData } from '../lib/api'
import type { Me } from '../lib/auth'

const fmt = new Intl.NumberFormat('pt-BR')
const signed = (n: number) => (n > 0 ? `+${fmt.format(n)}` : fmt.format(n))

const MOD: Record<string, { icon: LucideIcon; verb: string }> = {
  ban: { icon: Ban, verb: 'baniu' },
  unban: { icon: ShieldCheck, verb: 'tirou o ban de' },
  kick: { icon: UserX, verb: 'expulsou' },
  timeout: { icon: Clock, verb: 'deu castigo (timeout) em' },
}

function ModRow({ a }: { a: Activity }) {
  const d = a.detail as { action?: string; moderator?: string | null; reason?: string; level?: string }
  const m = a.action === 'community.mod' ? MOD[d.action ?? ''] : undefined
  const Icon = m?.icon ?? AlertTriangle
  return (
    <li className="lab-timeline-row">
      <span className={`lab-timeline-icon ${a.action === 'community.alert' && d.level === 'error' ? 'is-alert' : ''}`} aria-hidden="true">
        <Icon size={16} strokeWidth={1.75} />
      </span>
      <span className="lab-line-main">
        <span className="lab-timeline-text">
          {m ? (
            <>
              <strong>{d.moderator ?? 'A moderação'} </strong>
              {m.verb}
              <em> {a.subject}</em>
              {d.reason ? `: ${d.reason}` : ''}
            </>
          ) : (
            <>
              <strong>ALT </strong>
              {d.level === 'error' ? 'avisou um erro:' : d.level === 'warning' ? 'avisou:' : 'informou:'}
              <em> {a.subject}</em>
            </>
          )}
        </span>
        <span className="lab-hint lab-small">
          <time dateTime={a.at} title={new Date(a.at).toLocaleString('pt-BR')}>
            {ago(a.at)}
          </time>
        </span>
      </span>
    </li>
  )
}

// Comunidade: o Discord visto pelo ALT. Só contagem (ninguém que entra ou sai é identificado); moderação e erros
// do bot aparecem para ADMIN e MANAGER. Atualiza sozinho a cada minuto.
export function Community({ me }: { me: Me }) {
  const { data, error, loading, reload } = useApi<CommunityData>('/api/community')
  useEffect(() => {
    const t = setInterval(reload, 60_000)
    return () => clearInterval(t)
  }, [reload])
  const canManage = me.role === 'ADMIN' || me.role === 'MANAGER'

  return (
    <Async loading={loading && !data} error={error} onRetry={reload}>
      {data &&
        (data.members === null ? (
          <section className="lab-card lab-empty">
            <span className="lab-label">Esperando o ALT</span>
            <p>
              O bot ainda não mandou nenhum número. Quando o ALT estiver ligado ao Lab, aparecem aqui o total de membros do Discord,
              quem entrou e saiu por dia (só a contagem), as ações de moderação e os erros do próprio bot.
            </p>
            <p className="lab-hint">
              Para ligar: no app do ALT, defina <code className="lab-code">LAB_URL</code> e <code className="lab-code">LAB_INGEST_TOKEN</code> (o
              mesmo segredo do Lab).
            </p>
          </section>
        ) : (
          <div className="lab-stack">
            <p className="lab-infra-state" role="status">
              {fmt.format(data.members)} {data.members === 1 ? 'membro' : 'membros'} no Discord{data.updated_at ? ` · atualizado ${ago(data.updated_at)} pelo ALT` : ''}
            </p>
            <section className="lab-stats" aria-label="Comunidade em números">
              {[
                { label: 'Membros agora', value: data.members, hint: 'contados pelo ALT' },
                { label: 'Entraram em 7 dias', value: data.week.joins, hint: `${data.today.joins} hoje` },
                { label: 'Saíram em 7 dias', value: data.week.leaves, hint: `${data.today.leaves} hoje` },
                { label: 'Saldo em 30 dias', value: data.month.net, hint: `${data.month.joins} ${data.month.joins === 1 ? 'entrada' : 'entradas'}, ${data.month.leaves} ${data.month.leaves === 1 ? 'saída' : 'saídas'}`, text: signed(data.month.net) },
              ].map((t) => (
                <article key={t.label} className="lab-stat">
                  <span className="lab-stat-head">{t.label}</span>
                  <strong className="lab-stat-value">{t.text ?? <CountUp value={t.value} format={fmt.format} />}</strong>
                  <span className="lab-hint">{t.hint}</span>
                </article>
              ))}
            </section>

            <section aria-labelledby="c-days" className="lab-section">
              <h2 id="c-days" className="lab-h2">
                Entradas e saídas · 30 dias
              </h2>
              <div className="lab-chart lab-chart-days" role="list">
                {(() => {
                  const max = Math.max(1, ...data.days.flatMap((d) => [d.joins, d.leaves]))
                  return data.days.map((d, i) => {
                    const day = new Date(`${d.day}T00:00:00`)
                    const label = day.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })
                    return (
                      <span key={d.day} role="listitem" className="lab-chart-col" aria-label={`${label}: ${d.joins} entraram, ${d.leaves} saíram`}>
                        <span className="lab-chart-bars" aria-hidden="true">
                          <i className="is-in" style={{ height: `${(d.joins / max) * 100}%` }} />
                          <i className="is-out" style={{ height: `${(d.leaves / max) * 100}%` }} />
                        </span>
                        <span className="mono lab-hint" aria-hidden="true">
                          {i % 5 === 4 ? label : ''}
                        </span>
                      </span>
                    )
                  })
                })()}
                <span className="lab-legend mono lab-hint" aria-hidden="true">
                  <i className="is-in" /> entraram <i className="is-out" /> saíram
                </span>
              </div>
              <p className="lab-hint lab-small">Dia no horário de Brasília. Quem entra ou sai não fica registrado no Lab, só o número.</p>
            </section>

            {canManage ? (
              <section aria-labelledby="c-mod" className="lab-section">
                <h2 id="c-mod" className="lab-h2">
                  Moderação e avisos do bot
                </h2>
                {data.mod && data.mod.length > 0 ? (
                  <ol className="lab-timeline-list lab-timeline">{data.mod.map((a) => <ModRow key={a.id} a={a} />)}</ol>
                ) : (
                  <p className="lab-hint">Nenhuma ação de moderação ou erro do bot registrado.</p>
                )}
              </section>
            ) : null}
          </div>
        ))}
    </Async>
  )
}
