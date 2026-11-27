import { useEffect } from 'react'
import { Async, CountUp } from '../components/ui'
import { ago, useApi, type SiteData } from '../lib/api'
import { Bars } from './Reports'

const fmt = new Intl.NumberFormat('pt-BR')
const pct = new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 1 })

// nome amigável das origens que o servidor do site reconhece; o resto aparece como veio (domínio)
const SOURCE: Record<string, string> = {
  direct: 'Direto (link digitado ou app)',
  google: 'Google',
  bing: 'Bing',
  duckduckgo: 'DuckDuckGo',
  discord: 'Discord',
  youtube: 'YouTube',
  tiktok: 'TikTok',
  instagram: 'Instagram',
  x: 'X / Twitter',
  github: 'GitHub',
  reddit: 'Reddit',
  whatsapp: 'WhatsApp',
}

// Site: visitas do axolotl-br somadas pelo servidor do site. Só total (sem visitante individual, IP ou cookie).
// Sessão = aba nova, não pessoa. Atualiza sozinho a cada minuto.
export function Site() {
  const { data, error, loading, reload } = useApi<SiteData>('/api/site')
  useEffect(() => {
    const t = setInterval(reload, 60_000)
    return () => clearInterval(t)
  }, [reload])

  return (
    <Async loading={loading && !data} error={error} onRetry={reload}>
      {data &&
        (data.updated_at === null ? (
          <section className="lab-card lab-empty">
            <span className="lab-label">Esperando o site</span>
            <p>
              O site ainda não mandou nenhuma visita. Quando o servidor do axolotl-br estiver ligado ao Lab, aparecem aqui visitas, sessões,
              páginas mais vistas, de onde as pessoas vêm e os cliques no convite do Discord.
            </p>
            <p className="lab-hint">
              Para ligar: no app do site, defina <code className="lab-code">LAB_URL</code> e <code className="lab-code">LAB_INGEST_TOKEN</code> (o
              mesmo segredo do Lab).
            </p>
          </section>
        ) : (
          <div className="lab-stack">
            <p className="lab-infra-state" role="status">
              {data.online === null ? 'Online agora: sem envio recente do site' : `${fmt.format(data.online)} ${data.online === 1 ? 'aba aberta' : 'abas abertas'} no site agora`}
              {` · atualizado ${ago(data.updated_at)}`}
            </p>
            <section className="lab-stats" aria-label="Site em números">
              {[
                { label: 'Visualizações em 7 dias', value: data.week.pageviews, hint: `${fmt.format(data.today.pageviews)} hoje` },
                { label: 'Sessões em 7 dias', value: data.week.sessions, hint: `${fmt.format(data.today.sessions)} hoje · aba nova, não pessoa` },
                { label: 'Cliques no Discord em 7 dias', value: data.week.discord_clicks, hint: `${fmt.format(data.today.discord_clicks)} hoje` },
                {
                  label: 'Conversão em 30 dias',
                  value: 0,
                  text: data.conversion === null ? '—' : pct.format(data.conversion),
                  hint: 'cliques no convite ÷ sessões',
                },
              ].map((t) => (
                <article key={t.label} className="lab-stat">
                  <span className="lab-stat-head">{t.label}</span>
                  <strong className="lab-stat-value">{t.text ?? <CountUp value={t.value} format={fmt.format} />}</strong>
                  <span className="lab-hint">{t.hint}</span>
                </article>
              ))}
            </section>

            <section aria-labelledby="s-days" className="lab-section">
              <h2 id="s-days" className="lab-h2">
                Visitas · 30 dias
              </h2>
              <div className="lab-chart lab-chart-days" role="list">
                {(() => {
                  const max = Math.max(1, ...data.days.map((d) => d.pageviews))
                  return data.days.map((d, i) => {
                    const label = new Date(`${d.day}T00:00:00`).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })
                    return (
                      <span
                        key={d.day}
                        role="listitem"
                        className="lab-chart-col"
                        aria-label={`${label}: ${d.pageviews} visualizações, ${d.sessions} sessões, ${d.discord_clicks} cliques no Discord`}
                      >
                        <span className="lab-chart-bars" aria-hidden="true">
                          <i className="is-new" style={{ height: `${(d.pageviews / max) * 100}%` }} />
                          <i className="is-in" style={{ height: `${(d.sessions / max) * 100}%` }} />
                        </span>
                        <span className="mono lab-hint" aria-hidden="true">
                          {i % 5 === 4 ? label : ''}
                        </span>
                      </span>
                    )
                  })
                })()}
                <span className="lab-legend mono lab-hint" aria-hidden="true">
                  <i className="is-new" /> visualizações <i className="is-in" /> sessões
                </span>
              </div>
              <p className="lab-hint lab-small">Dia no horário de Brasília. Robôs (Google, Lighthouse e afins) não entram na conta.</p>
            </section>

            <div className="lab-split">
              <section aria-labelledby="s-pages" className="lab-section">
                <h2 id="s-pages" className="lab-h2">
                  Páginas mais vistas · 30 dias
                </h2>
                {data.pages.length ? (
                  <Bars wide rows={data.pages.map((p) => ({ label: p.path, value: p.views }))} total={data.pages[0].views} />
                ) : (
                  <p className="lab-hint">Nenhuma visualização ainda.</p>
                )}
              </section>
              <section aria-labelledby="s-src" className="lab-section">
                <h2 id="s-src" className="lab-h2">
                  De onde vieram · 30 dias
                </h2>
                {data.sources.length ? (
                  <Bars
                    wide
                    rows={data.sources.map((s) => ({
                      label: `${SOURCE[s.source] ?? s.source}${s.campaign ? ` · ${s.campaign}` : ''}`,
                      value: s.sessions,
                    }))}
                    total={data.sources[0].sessions}
                  />
                ) : (
                  <p className="lab-hint">Nenhuma sessão ainda.</p>
                )}
                <p className="lab-hint lab-small">
                  Por sessão. Campanha vem de <code className="lab-code">?utm_source=</code> e <code className="lab-code">utm_campaign</code> no link.
                </p>
              </section>
            </div>

            <section aria-labelledby="s-dev" className="lab-section">
              <h2 id="s-dev" className="lab-h2">
                Celular ou computador · 30 dias
              </h2>
              <Bars
                wide
                rows={[
                  { label: 'Celular', value: data.devices.mobile },
                  { label: 'Computador', value: data.devices.desktop },
                ]}
                total={data.devices.mobile + data.devices.desktop}
              />
            </section>
          </div>
        ))}
    </Async>
  )
}
