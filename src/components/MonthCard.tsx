import { fmtMonth, monthKey, useApi } from '../lib/api'

type Item = { date: string; status: string }

const WEEK = ['S', 'T', 'Q', 'Q', 'S', 'S', 'D']

// Mês atual com o dia em destaque, progresso por semana e um ponto nos dias com prazo.
export function MonthCard() {
  const now = new Date()
  const month = monthKey(now)
  const { data } = useApi<Item[]>(`/api/calendar?month=${month}`)
  const [y, m] = month.split('-').map(Number)
  const today = now.getDate()
  const lead = (new Date(y, m - 1, 1).getDay() + 6) % 7 // segunda = 0
  const days = new Date(y, m, 0).getDate()
  const weeks = Math.ceil((lead + days) / 7)
  const open = new Map<number, boolean>() // dia -> ainda tem algo aberto
  for (const it of data ?? []) {
    const d = Number(it.date.slice(8, 10))
    open.set(d, (open.get(d) ?? false) || (it.status !== 'DONE' && it.status !== 'COMPLETED'))
  }
  return (
    <div className="lab-mcard">
      <div className="lab-mcard-head">
        <strong className="lab-mcard-day">{today}</strong>
        <span className="lab-mcard-month lab-cap">{fmtMonth(month)}</span>
      </div>
      <div className="lab-mcard-weeks" aria-hidden="true">
        {Array.from({ length: weeks }, (_, i) => (
          <i key={i}>
            <b style={{ width: `${Math.min(1, Math.max(0, (lead + today - i * 7) / 7)) * 100}%` }} />
          </i>
        ))}
      </div>
      <div className="lab-mcard-grid" role="grid" aria-label={`Prazos de ${fmtMonth(month)}`}>
        {WEEK.map((w, i) => (
          <span key={i} className="lab-mcard-wd mono" aria-hidden="true">
            {w}
          </span>
        ))}
        {Array.from({ length: lead }, (_, i) => (
          <span key={`l${i}`} />
        ))}
        {Array.from({ length: days }, (_, i) => {
          const d = i + 1
          const has = open.has(d)
          return (
            <span
              key={d}
              role="gridcell"
              className={`lab-mcard-d mono ${d === today ? 'is-today' : ''} ${has ? (open.get(d) ? 'has-open' : 'has-done') : ''}`}
              aria-label={has ? `${d}, com prazo` : String(d)}
            >
              {d}
            </span>
          )
        })}
      </div>
    </div>
  )
}
