import { CURRENT_PHASE, projects, roadmap, services, SNAPSHOT_DATE } from '../data/lab'

export function Overview() {
  const running = services.filter((s) => s.state === 'rodando').length
  const tiles = [
    { label: 'Projetos', value: String(projects.length), hint: 'no catálogo' },
    { label: 'Serviços rodando', value: `${running} de ${services.length}`, hint: 'apps da ShardCloud' },
    { label: 'Fase atual', value: roadmap[CURRENT_PHASE].name, hint: roadmap[CURRENT_PHASE].desc },
  ]
  return (
    <>
      <p className="lab-note">
        Os números abaixo são um snapshot manual de {SNAPSHOT_DATE}, não monitoramento ao vivo.
        Dado em tempo real entra nas fases Core e Infrastructure.
      </p>
      <section className="lab-tiles" aria-label="Resumo">
        {tiles.map((t) => (
          <article key={t.label} className="lab-card">
            <span className="mono lab-label">{t.label}</span>
            <strong className="lab-value">{t.value}</strong>
            <span className="lab-hint">{t.hint}</span>
          </article>
        ))}
      </section>

      <section aria-label="Roadmap">
        <h2 className="lab-h2">Roadmap</h2>
        <ol className="lab-road">
          {roadmap.map((r, i) => (
            <li key={r.name} className={i === CURRENT_PHASE ? 'is-now' : i < CURRENT_PHASE ? 'is-done' : undefined}>
              <span className="mono lab-step">0{i + 1}</span>
              <strong>{r.name}</strong>
              <span className="lab-hint">{r.desc}</span>
            </li>
          ))}
        </ol>
      </section>
    </>
  )
}
