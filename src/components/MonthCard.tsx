import { fmtMonth, monthKey, useApi, type CalendarItem } from '../lib/api'

const WEEK = ['S', 'T', 'Q', 'Q', 'S', 'S', 'D']

// Mês atual com o dia em destaque, progresso por semana, ponto nos dias com prazo ou data da equipe
// e feriado nacional em vermelho, como na folhinha.
export function MonthCard() {
  const now = new Date()
  const month = monthKey(now)
  const { data } = useApi<CalendarItem[]>(`/api/calendar?month=${month}`)
  const [y, m] = month.split('-').map(Number)
  const today = now.getDate()
  const lead = (new Date(y, m - 1, 1).getDay() + 6) % 7 // segunda = 0
  const days = new Date(y, m, 0).getDate()
  const weeks = Math.ceil((lead + days) / 7)
  const open = new Map<number, boolean>() // dia -> ainda tem algo aberto
  const marks = new Map<number, string[]>() // dia -> nomes (feriados e datas da equipe), para o leitor de tela
  const red = new Set<number>()
  for (const it of data ?? []) {
    const d = Number(it.date.slice(8, 10))
    if (it.kind === 'holiday' || it.kind === 'event') {
      marks.set(d, [...(marks.get(d) ?? []), it.title])
      if (it.kind === 'holiday' && it.national) red.add(d)
      if (it.kind === 'event') open.set(d, true)
    } else open.set(d, (open.get(d) ?? false) || (it.status !== 'DONE' && it.status !== 'COMPLETED'))
  }
  const next = (data ?? []).find((it) => (it.kind === 'holiday' || it.kind === 'event') && Number(it.date.slice(8, 10)) >= today)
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
      <div className="lab-mcard-grid" role="grid" aria-label={`Prazos e datas de ${fmtMonth(month)}`}>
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
          const names = marks.get(d)
          const cls = [
            'lab-mcard-d mono',
            d === today ? 'is-today' : '',
            red.has(d) ? 'is-holiday' : '',
            open.has(d) ? (open.get(d) ? 'has-open' : 'has-done') : '',
          ].join(' ')
          return (
            <span key={d} role="gridcell" className={cls} title={names?.join(', ')} aria-label={names ? `${d}: ${names.join(', ')}` : open.has(d) ? `${d}, com prazo` : String(d)}>
              {d}
            </span>
          )
        })}
      </div>
      {next ? (
        <p className="lab-hint lab-small">
          {Number(next.date.slice(8, 10)) === today ? 'Hoje' : `Dia ${Number(next.date.slice(8, 10))}`}: {next.title}
        </p>
      ) : null}
    </div>
  )
}
