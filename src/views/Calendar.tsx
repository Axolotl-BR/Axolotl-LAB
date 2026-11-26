import { useEffect, useRef, useState } from 'react'
import { Button, Input, useToast } from 'prism'
import { CalendarPlus, ChevronLeft, ChevronRight } from 'lucide-react'
import { PRIORITY, STATUS, TASK_STATUS } from '../data/lab'
import { Async } from '../components/ui'
import { api, fmtDate, fmtMonth, monthKey, shiftMonth, useApi, type CalendarItem } from '../lib/api'

const WEEK = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom']
type EventItem = Extract<CalendarItem, { kind: 'event' }>

const key = (it: CalendarItem) => `${it.kind}:${it.id}:${it.date}:${it.title}`
const href = (it: CalendarItem) =>
  it.kind === 'task' ? `#/p/${it.project.slug}/${it.id}` : it.kind === 'project' ? `#/p/${it.project.slug}` : undefined

function describe(it: CalendarItem): string {
  switch (it.kind) {
    case 'holiday':
      return it.national ? `${it.title} · feriado nacional` : `${it.title} · data comemorativa`
    case 'event':
      return `${it.title} · data da equipe${it.created_by ? `, marcada por ${it.created_by.name}` : ''}`
    case 'project':
      return `Entrega do projeto ${it.title} · ${STATUS[it.status]?.label ?? it.status}`
    default:
      return `${it.title} · ${it.project.name} · ${TASK_STATUS[it.status]?.label ?? it.status} · ${PRIORITY[it.priority]?.label}`
  }
}

// Prazos reais (tarefas e projetos), datas importantes marcadas pela equipe e feriados do Brasil.
// Grade no desktop, agenda no celular. Feriado nacional fica com o dia em vermelho, como na folhinha.
export function Calendar({ canManage }: { canManage: boolean }) {
  const [month, setMonth] = useState(() => monthKey(new Date()))
  const { data, error, loading, reload } = useApi<CalendarItem[]>(`/api/calendar?month=${month}`)
  const [adding, setAdding] = useState(false)
  const [open, setOpen] = useState<EventItem | null>(null)
  const today = new Date().toLocaleDateString('sv')
  const [y, m] = month.split('-').map(Number)
  const lead = (new Date(y, m - 1, 1).getDay() + 6) % 7 // segunda = 0
  const days = new Date(y, m, 0).getDate()
  const cells = Array.from({ length: Math.ceil((lead + days) / 7) * 7 }, (_, i) => i - lead + 1)
  const byDay = new Map<number, CalendarItem[]>()
  for (const it of data ?? []) {
    const d = Number(it.date.slice(8, 10))
    byDay.set(d, [...(byDay.get(d) ?? []), it])
  }
  const redDay = (d: number) => (byDay.get(d) ?? []).some((it) => it.kind === 'holiday' && it.national)

  function item(it: CalendarItem) {
    const cls = `lab-cal-item is-${it.kind} ${'status' in it && (it.status === 'DONE' || it.status === 'COMPLETED') ? 'is-done' : ''}`
    const style = 'project' in it ? ({ '--c': it.project.color } as React.CSSProperties) : undefined
    if (it.kind === 'event')
      return (
        <button key={key(it)} type="button" className={cls} title={describe(it)} onClick={() => setOpen(it)}>
          {it.title}
        </button>
      )
    if (it.kind === 'holiday')
      return (
        <span key={key(it)} className={cls} title={describe(it)}>
          {it.title}
        </span>
      )
    return (
      <a key={key(it)} href={href(it)} className={cls} style={style} title={describe(it)}>
        {it.title}
      </a>
    )
  }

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
          {canManage ? <Button label="Marcar data" icon={CalendarPlus} size="sm" onClick={() => setAdding(true)} /> : null}
        </div>
      </div>

      <Async loading={loading && !data} error={error} onRetry={reload}>
        <section className="lab-cal" key={month} aria-label={`Calendário de ${fmtMonth(month)}`}>
          {WEEK.map((w) => (
            <span key={w} className="lab-cal-head" aria-hidden="true">
              {w}
            </span>
          ))}
          {cells.map((d, i) => {
            const iso = `${month}-${String(d).padStart(2, '0')}`
            const inMonth = d >= 1 && d <= days
            return (
              <div key={i} className={`lab-cal-cell ${inMonth ? '' : 'is-out'} ${iso === today ? 'is-today' : ''}`}>
                {inMonth ? <span className={`lab-cal-day mono ${redDay(d) ? 'is-holiday' : ''}`}>{d}</span> : null}
                {(inMonth ? byDay.get(d) ?? [] : []).map((it) => item(it))}
              </div>
            )
          })}
        </section>
        <p className="lab-cal-legend lab-hint lab-small" aria-hidden="true">
          <span className="is-holiday">Feriado</span>
          <span className="is-event">Data da equipe</span>
          <span className="is-project">Entrega de projeto</span>
          <span className="is-task">Tarefa</span>
        </p>

        <section className="lab-agenda" aria-label={`Agenda de ${fmtMonth(month)}`}>
          {data && data.length === 0 ? (
            <section className="lab-card lab-empty">
              <span className="lab-label">Mês livre</span>
              <p>Nenhum prazo, data marcada ou feriado em {fmtMonth(month)}.</p>
            </section>
          ) : (
            <ul className="lab-lines">
              {data?.map((it) => (
                <li key={key(it)} className={`lab-line lab-agenda-row is-${it.kind}`}>
                  <span className="lab-cal-dot" style={'project' in it ? { background: it.project.color } : undefined} aria-hidden="true" />
                  <span className="lab-line-main">
                    {it.kind === 'event' ? (
                      <button type="button" className="lab-textbtn" onClick={() => setOpen(it)}>
                        {it.title}
                      </button>
                    ) : href(it) ? (
                      <a href={href(it)}>{it.kind === 'project' ? `Entrega: ${it.title}` : it.title}</a>
                    ) : (
                      it.title
                    )}
                    <span className="lab-hint lab-clip">{describe(it).split(' · ').slice(1).join(' · ')}</span>
                  </span>
                  <span className="mono lab-hint">{fmtDate(it.date)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </Async>

      {adding ? (
        <EventForm
          month={month}
          onClose={() => setAdding(false)}
          onSaved={(date) => {
            setAdding(false)
            setMonth(date.slice(0, 7))
            reload()
          }}
        />
      ) : null}
      {open ? (
        <EventDialog
          event={open}
          canManage={canManage}
          onClose={() => setOpen(null)}
          onDeleted={() => {
            setOpen(null)
            reload()
          }}
        />
      ) : null}
    </>
  )
}

function useModal() {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  return ref
}

function EventForm({ month, onClose, onSaved }: { month: string; onClose: () => void; onSaved: (date: string) => void }) {
  const ref = useModal()
  const toast = useToast()
  const todayIso = new Date().toLocaleDateString('sv')
  const [title, setTitle] = useState('')
  const [date, setDate] = useState(todayIso.startsWith(month) ? todayIso : `${month}-01`)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await api('/api/calendar/events', { method: 'POST', body: { title, date } })
      toast.show({ title: 'Data marcada', description: `${title} em ${fmtDate(date)}`, tone: 'success' })
      onSaved(date)
    } catch (err) {
      setError((err as Error).message)
      setBusy(false)
    }
  }

  return (
    <dialog ref={ref} className="lab-dialog lab-dialog-sm" onClose={onClose} aria-labelledby="ev-title">
      <form className="lab-form" onSubmit={submit}>
        <h2 id="ev-title" className="lab-h2">
          Marcar data
        </h2>
        <p className="lab-hint">Lançamento, live, evento da comunidade: aparece para toda a equipe no calendário e no histórico.</p>
        <Input label="O que é" value={title} onChange={setTitle} placeholder="Lançamento do site" required />
        <label className="lab-datefield">
          <span>Data</span>
          <input type="date" className="lab-date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </label>
        {error ? (
          <p className="lab-note" role="alert">
            {error}
          </p>
        ) : null}
        <div className="lab-actions">
          <Button label="Cancelar" variant="ghost" onClick={() => ref.current?.close()} />
          <Button label="Marcar" type="submit" loading={busy} />
        </div>
      </form>
    </dialog>
  )
}

function EventDialog({ event, canManage, onClose, onDeleted }: { event: EventItem; canManage: boolean; onClose: () => void; onDeleted: () => void }) {
  const ref = useModal()
  const toast = useToast()
  const [confirming, setConfirming] = useState(false)

  async function remove() {
    try {
      await api(`/api/calendar/events/${event.id}`, { method: 'DELETE' })
      toast.show({ title: 'Data tirada do calendário', tone: 'success' })
      onDeleted()
    } catch (e) {
      toast.show({ title: 'Não foi possível apagar', description: (e as Error).message, tone: 'danger' })
    }
  }

  return (
    <dialog ref={ref} className="lab-dialog lab-dialog-sm" onClose={onClose} aria-labelledby="evd-title">
      <div className="lab-form">
        <span className="lab-label">Data da equipe</span>
        <h2 id="evd-title" className="lab-h2">
          {event.title}
        </h2>
        <p className="lab-hint">
          {new Date(`${event.date}T00:00:00`).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
          {event.created_by ? ` · marcada por ${event.created_by.name}` : ''}
        </p>
        <div className="lab-actions">
          {canManage ? (
            confirming ? (
              <Button label="Confirmar: apagar" variant="destructive" onClick={remove} />
            ) : (
              <Button label="Apagar data" variant="ghost" onClick={() => setConfirming(true)} />
            )
          ) : null}
          <span className="lab-spacer" />
          <Button label="Fechar" variant="outline" onClick={() => ref.current?.close()} />
        </div>
      </div>
    </dialog>
  )
}
