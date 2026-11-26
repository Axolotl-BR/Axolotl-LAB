export type HeatData = { weeks: string[]; rows: { slug: string; name: string; color: string; counts: number[] }[] }

// sem dados, o mapa aparece apagado (mesmo formato) com a explicação por cima
const GHOST = [0, 1, 2, 3].map((i) => ({ slug: `ghost-${i}`, name: '', color: '', counts: Array<number>(12).fill(0) }))

// Mapa de atividade (Reports): tarefas criadas + concluídas por projeto e semana, 12 semanas.
export function Heat({ heat }: { heat: HeatData }) {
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
        {(empty ? GHOST : heat.rows).map((r) => (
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
                style={{ '--k': n / max } as React.CSSProperties}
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
