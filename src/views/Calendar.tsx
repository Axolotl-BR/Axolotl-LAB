import { useState } from 'react'
import { Button } from 'prism'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { PRIORITY, STATUS, TASK_STATUS } from '../data/lab'
import { Async } from '../components/ui'
import { fmtDate, fmtMonth, monthKey, shiftMonth, useApi } from '../lib/api'

type Item = {
  kind: 'task' | 'project'
  id: number
  date: string
  title: string
  status: string
  priority: string
  project: { slug: string; name: string; color: string; icon: string }
}

const WEEK = ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom']

// Prazos reais de tarefas e projetos (o que tem due_date no banco). Grade no desktop, agenda no celular.
export function Calendar() {
  const [month, setMonth] = useState(() => monthKey(new Date()))
  const { data, error, loading, reload } = useApi<Item[]>(`/api/calendar?month=${month}`)
  const today = new Date().toLocaleDateString('sv')
  const [y, m] = month.split('-').map(Number)
  const first = new Date(y, m - 1, 1)
  const lead = (first.getDay() + 6) % 7 // segunda = 0
  const days = new Date(y, m, 0).getDate()
  const cells = Array.from({ length: Math.ceil((lead + days) / 7) * 7 }, (_, i) => i - lead + 1)
  const byDay = new Map<number, Item[]>()
  for (const it of data ?? []) {
    const d = Number(it.date.slice(8, 10))
    byDay.set(d, [...(byDay.get(d) ?? []), it])
  }
  const label = (it: Item) =>
    it.kind === 'project'
      ? `Prazo do projeto ${it.title}`
      : `${it.title} · ${it.project.name} · ${TASK_STATUS[it.status]?.label ?? it.status}`

  return (
    <>
      <div className="lab-tasks-head">
        <h2 className="lab-h2 lab-cap" aria-live="polite">
          {fmtMonth(month)}
        </h2>
        <div className="lab-actions">
          <Button label="Mês anterior" icon={ChevronLeft} variant="outline" size="sm" onClick={() => setMonth(shiftMonth(month, -1))} />
          <Button label="Hoje" variant="ghost" size="sm" onClick={() => setMonth(monthKey(new Date()))} />
          <Button label="Próximo mês" icon={ChevronRight} iconPosition="end" variant="outline" size="sm" onClick={() => setMonth(shiftMonth(month, 1))} />
        </div>
      </div>

      <Async loading={loading && !data} error={error} onRetry={reload}>
        <section className="lab-cal lab-enter" key={month} aria-label={`Prazos de ${fmtMonth(month)}`}>
          {WEEK.map((w) => (
            <span key={w} className="lab-cal-head mono" aria-hidden="true">
              {w}
            </span>
          ))}
          {cells.map((d, i) => {
            const iso = `${month}-${String(d).padStart(2, '0')}`
            const inMonth = d >= 1 && d <= days
            return (
              <div
                key={i}
                className={`lab-cal-cell ${inMonth ? '' : 'is-out'} ${iso === today ? 'is-today' : ''}`}
              >
                {inMonth ? <span className="lab-cal-day mono">{d}</span> : null}
                {(inMonth ? byDay.get(d) ?? [] : []).map((it) => (
                  <a
                    key={`${it.kind}${it.id}`}
                    href={`#/p/${it.project.slug}`}
                    className={`lab-cal-item ${it.kind === 'project' ? 'is-project' : ''} ${it.status === 'DONE' || it.status === 'COMPLETED' ? 'is-done' : ''}`}
                    style={{ '--c': it.project.color } as React.CSSProperties}
                    title={label(it)}
                  >
                    {it.title}
                  </a>
                ))}
              </div>
            )
          })}
        </section>

        <section className="lab-agenda" aria-label="Agenda do mês">
          {data && data.length === 0 ? (
            <section className="lab-card lab-empty">
              <span className="mono lab-label">mês livre</span>
              <p>Nenhuma tarefa ou projeto com prazo em {fmtMonth(month)}.</p>
            </section>
          ) : (
            <ul className="lab-lines lab-stagger">
              {data?.map((it) => (
                <li key={`${it.kind}${it.id}`}>
                  <a href={`#/p/${it.project.slug}`} className="lab-line">
                    <span className="lab-cal-dot" style={{ background: it.project.color }} aria-hidden="true" />
                    <span className="lab-line-main">
                      {it.kind === 'project' ? `Entrega: ${it.title}` : it.title}
                      <span className="lab-hint lab-clip">
                        {it.project.name} · {(it.kind === 'project' ? STATUS : TASK_STATUS)[it.status]?.label ?? it.status} ·{' '}
                        {PRIORITY[it.priority]?.label}
                      </span>
                    </span>
                    <span className="mono lab-hint">{fmtDate(it.date)}</span>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </section>
      </Async>
    </>
  )
}
