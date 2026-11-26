import { useEffect, useRef, useState } from 'react'
import { Badge, Button, Input, Select, useToast } from 'prism'
import { Pause, Play, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { MONITOR } from '../data/lab'
import { Async } from '../components/ui'
import { StatusDot, UptimeBars } from '../components/Ops'
import { OneTimeLink } from './Members'
import { ago, api, fmtDate, fmtDuration, fmtPct, useApi, type InfraData, type Monitor, type Project } from '../lib/api'
import type { Me } from '../lib/auth'

const INTERVALS = [
  { id: '60', label: 'A cada 1 min' },
  { id: '300', label: 'A cada 5 min' },
  { id: '900', label: 'A cada 15 min' },
  { id: '3600', label: 'A cada 1 h' },
]
const every = (s: number) => INTERVALS.find((i) => Number(i.id) === s)?.label.toLowerCase() ?? `a cada ${s} s`

function sentence(d: InfraData) {
  const { total, up, down, unknown } = d.summary
  if (total === 0) return 'Nenhum serviço monitorado ainda.'
  if (down) return `${down} de ${total} ${total === 1 ? 'serviço' : 'serviços'} fora do ar agora.`
  if (unknown) return `${up} de ${total} no ar; ${unknown} ainda sem a primeira checagem.`
  return `Todos os ${total} serviços no ar.`
}

// Infrastructure: estado real dos serviços do ecossistema (checado pelo servidor), uptime e incidentes.
export function Infra({ me }: { me: Me }) {
  const isAdmin = me.role === 'ADMIN'
  const { data, error, loading, reload } = useApi<InfraData>('/api/infra')
  const toast = useToast()
  const [adding, setAdding] = useState(false)
  const [link, setLink] = useState<{ url: string; name: string } | null>(null)
  const [confirm, setConfirm] = useState<number | null>(null)

  useEffect(() => {
    const t = setInterval(reload, 30_000) // o servidor checa sozinho; a tela só acompanha
    return () => clearInterval(t)
  }, [reload])

  async function act(fn: () => Promise<unknown>, ok?: string) {
    try {
      await fn()
      if (ok) toast.show({ title: ok, tone: 'success' })
      reload()
    } catch (e) {
      toast.show({ title: 'Não foi possível', description: (e as Error).message, tone: 'danger' })
    }
  }

  return (
    <Async loading={loading && !data} error={error} onRetry={reload}>
      {data && (
        <div className="lab-stack">
          <div className="lab-tasks-head">
            <p className={`lab-infra-state ${data.summary.down ? 'is-down' : ''}`} role="status">
              {data.summary.total ? <StatusDot status={data.summary.down ? 'DOWN' : data.summary.up ? 'UP' : 'UNKNOWN'} /> : null}
              {sentence(data)}
            </p>
            {isAdmin ? <Button label="Adicionar serviço" icon={Plus} size="sm" onClick={() => setAdding(true)} /> : null}
          </div>

          {link ? (
            <div className="lab-stack">
              <OneTimeLink url={link.url} label={`Link de heartbeat de ${link.name}`} onDone={() => setLink(null)} />
              <p className="lab-hint">
                O serviço chama esse link a cada intervalo (GET ou POST). Exemplo num cron ou no bot:{' '}
                <code className="lab-code">curl -fsS -m 10 {link.url}</code>
              </p>
            </div>
          ) : null}

          {data.monitors.length === 0 ? (
            <section className="lab-card lab-empty">
              <span className="lab-label">Nada monitorado</span>
              <p>
                Dois jeitos de acompanhar um serviço: <strong>HTTP</strong>, em que o Lab chama a URL do site ou da API e mede o
                tempo de resposta; e <strong>heartbeat</strong>, em que o próprio serviço (bot, cron, servidor) chama um link do
                Lab a cada intervalo. Sem sinal, o Lab abre um incidente.
              </p>
              {isAdmin ? null : <p className="lab-hint">Peça a um admin para cadastrar os serviços.</p>}
            </section>
          ) : (
            <ul className="lab-services" aria-label="Serviços">
              {data.monitors.map((m) => (
                <li key={m.id} className={`lab-card lab-service is-${m.status.toLowerCase()}`}>
                  <div className="lab-service-head">
                    <StatusDot status={m.status} />
                    <span className="lab-service-name">
                      <strong>{m.name}</strong>
                      <span className="lab-hint lab-small lab-clip">
                        {m.kind === 'HTTP' ? m.url : 'heartbeat'} · {every(m.interval_s)}
                        {m.project ? (
                          <>
                            {' · '}
                            <a href={`#/p/${m.project.slug}`} className="lab-timeline-proj">
                              {m.project.name}
                            </a>
                          </>
                        ) : null}
                      </span>
                    </span>
                    <Badge label={MONITOR[m.status].label} tone={MONITOR[m.status].tone} size="sm" dot />
                  </div>
                  <div className="lab-service-body">
                    <UptimeBars bars={m.bars} label={`${m.name}: últimas 24 horas`} />
                    <dl className="lab-service-nums">
                      <div>
                        <dt>24 h</dt>
                        <dd className="mono">{fmtPct(m.uptime['24h'])}</dd>
                      </div>
                      <div>
                        <dt>7 dias</dt>
                        <dd className="mono">{fmtPct(m.uptime['7d'])}</dd>
                      </div>
                      <div>
                        <dt>30 dias</dt>
                        <dd className="mono">{fmtPct(m.uptime['30d'])}</dd>
                      </div>
                      <div>
                        <dt>{m.kind === 'HTTP' ? 'Resposta' : 'Último sinal'}</dt>
                        <dd className="mono">
                          {m.kind === 'HTTP' ? (m.last_latency_ms === null ? '—' : `${m.last_latency_ms} ms`) : m.last_ok_at ? ago(m.last_ok_at) : '—'}
                        </dd>
                      </div>
                    </dl>
                  </div>
                  <div className="lab-service-foot">
                    <span className="lab-hint lab-small">
                      {m.incident
                        ? `Fora do ar desde ${new Date(m.incident.started_at).toLocaleString('pt-BR')}: ${m.incident.cause}`
                        : m.last_error
                          ? `Última falha: ${m.last_error}`
                          : m.last_check_at
                            ? `Checado ${ago(m.last_check_at)}`
                            : 'Esperando a primeira checagem'}
                    </span>
                    {isAdmin ? (
                      <span className="lab-actions">
                        {m.kind === 'HTTP' && !m.paused ? (
                          <Button label="Checar agora" icon={RefreshCw} variant="ghost" size="sm" onClick={() => act(() => api(`/api/infra/monitors/${m.id}/check`, { method: 'POST' }))} />
                        ) : null}
                        {m.kind === 'HEARTBEAT' ? (
                          <Button
                            label="Novo link"
                            variant="ghost"
                            size="sm"
                            onClick={() =>
                              act(async () => {
                                const r = await api<{ heartbeat_url: string }>(`/api/infra/monitors/${m.id}/token`, { method: 'POST' })
                                setLink({ url: r.heartbeat_url, name: m.name })
                              }, 'Link novo gerado: o antigo parou de valer')
                            }
                          />
                        ) : null}
                        <Button
                          label={m.paused ? 'Retomar' : 'Pausar'}
                          icon={m.paused ? Play : Pause}
                          variant="ghost"
                          size="sm"
                          onClick={() => act(() => api(`/api/infra/monitors/${m.id}`, { method: 'PATCH', body: { paused: !m.paused } }))}
                        />
                        {confirm === m.id ? (
                          <Button
                            label="Confirmar remoção"
                            variant="destructive"
                            size="sm"
                            onClick={() => act(() => api(`/api/infra/monitors/${m.id}`, { method: 'DELETE' }), `${m.name} removido`)}
                          />
                        ) : (
                          <Button label="Remover" icon={Trash2} variant="ghost" size="sm" onClick={() => setConfirm(m.id)} />
                        )}
                      </span>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )}

          <section aria-labelledby="inc-title">
            <h2 id="inc-title" className="lab-h2">
              Incidentes
            </h2>
            {data.incidents.length === 0 ? (
              <p className="lab-hint">Nenhuma queda registrada.</p>
            ) : (
              <div className="lab-tablewrap">
                <table className="lab-table">
                  <thead>
                    <tr>
                      <th>Serviço</th>
                      <th>Início</th>
                      <th>Duração</th>
                      <th>Causa</th>
                      <th>Estado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.incidents.map((i) => (
                      <tr key={i.id}>
                        <td>{i.monitor}</td>
                        <td className="mono">{new Date(i.started_at).toLocaleString('pt-BR')}</td>
                        <td className="mono">{fmtDuration(i.duration_s)}</td>
                        <td>
                          <span className="lab-clip" style={{ maxWidth: 360 }} title={i.cause}>
                            {i.cause || '—'}
                          </span>
                        </td>
                        <td>{i.ended_at ? <Badge label={`Resolvido ${fmtDate(i.ended_at)}`} size="sm" /> : <Badge label="Em aberto" tone="danger" size="sm" dot />}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}
      {adding ? (
        <MonitorForm
          onClose={() => setAdding(false)}
          onSaved={(m) => {
            setAdding(false)
            if (m.heartbeat_url) setLink({ url: m.heartbeat_url, name: m.name })
            reload()
          }}
        />
      ) : null}
    </Async>
  )
}

function MonitorForm({ onClose, onSaved }: { onClose: () => void; onSaved: (m: Monitor) => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const toast = useToast()
  const projects = useApi<Project[]>('/api/projects').data ?? []
  const [f, setF] = useState({ name: '', kind: 'HTTP', url: 'https://', interval_s: '300', project: '' })
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const set = (k: keyof typeof f) => (v: string) => setF((s) => ({ ...s, [k]: v }))

  useEffect(() => {
    ref.current?.showModal()
  }, [])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const m = await api<Monitor>('/api/infra/monitors', {
        method: 'POST',
        body: { name: f.name, kind: f.kind, url: f.kind === 'HTTP' ? f.url : null, interval_s: Number(f.interval_s), project: f.project || null },
      })
      toast.show({ title: `${m.name} adicionado`, description: m.kind === 'HTTP' ? 'A primeira checagem sai em até 30 s.' : 'Copie o link e configure o serviço.', tone: 'success' })
      onSaved(m)
    } catch (err) {
      setError((err as Error).message)
      setBusy(false)
    }
  }

  return (
    <dialog ref={ref} className="lab-dialog" onClose={onClose} aria-labelledby="mf-title">
      <form className="lab-form" onSubmit={submit}>
        <h2 id="mf-title" className="lab-h2">
          Adicionar serviço
        </h2>
        <Input label="Nome" value={f.name} onChange={set('name')} placeholder="Site Axolotl BR" required />
        <div className="lab-grid2">
          <Select
            label="Como checar"
            value={f.kind}
            onChange={set('kind')}
            options={[
              { id: 'HTTP', label: 'HTTP: o Lab chama a URL' },
              { id: 'HEARTBEAT', label: 'Heartbeat: o serviço chama o Lab' },
            ]}
          />
          <Select label="Intervalo" value={f.interval_s} onChange={set('interval_s')} options={INTERVALS} />
        </div>
        {f.kind === 'HTTP' ? (
          <Input label="URL" type="url" value={f.url} onChange={set('url')} hint="Pública, http ou https, portas 80/443. Endereço de rede interna é recusado." required />
        ) : (
          <p className="lab-hint">O Lab gera um link secreto; o bot, cron ou servidor chama esse link a cada intervalo. O link aparece uma vez só.</p>
        )}
        <Select
          label="Projeto (opcional)"
          value={f.project}
          onChange={set('project')}
          options={[{ id: '', label: 'Nenhum' }, ...projects.map((p) => ({ id: p.slug, label: p.name }))]}
        />
        {error ? (
          <p className="lab-note" role="alert">
            {error}
          </p>
        ) : null}
        <div className="lab-actions">
          <Button label="Cancelar" variant="ghost" onClick={() => ref.current?.close()} />
          <Button label="Adicionar" type="submit" loading={busy} />
        </div>
      </form>
    </dialog>
  )
}
