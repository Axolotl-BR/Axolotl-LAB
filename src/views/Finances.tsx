import { useState } from 'react'
import { Button, Input, Select, useToast } from 'prism'
import { ChevronLeft, ChevronRight, Plus, Trash2 } from 'lucide-react'
import { Async, CountUp } from '../components/ui'
import { api, fmtDate, fmtMoney, fmtMonth, monthKey, shiftMonth, useApi, type Project } from '../lib/api'

type Totals = { in: number; out: number; balance: number }
type Entry = {
  id: number
  kind: 'IN' | 'OUT'
  amount_cents: number
  description: string
  category: string
  date: string
  project: Pick<Project, 'slug' | 'name' | 'color'> | null
}
type FinanceData = { entries: Entry[]; month: Totals; total: Totals; history: ({ month: string } & Totals)[] }

// "1.234,56" ou "1234.56" -> centavos. null se não for um valor positivo.
export function parseCents(raw: string): number | null {
  const s = raw.trim().replace(/\s|R\$/g, '')
  const normalized = s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null
  const cents = Math.round(Number(normalized) * 100)
  return cents > 0 ? cents : null
}

export function Finances() {
  const [month, setMonth] = useState(() => monthKey(new Date()))
  const { data, error, loading, reload } = useApi<FinanceData>(`/api/finance?month=${month}`)
  const [adding, setAdding] = useState(false)

  return (
    <>
      <div className="lab-tasks-head">
        <h2 className="lab-h2 lab-cap" aria-live="polite">
          {fmtMonth(month)}
        </h2>
        <div className="lab-actions">
          <Button label="Mês anterior" icon={ChevronLeft} variant="outline" size="sm" onClick={() => setMonth(shiftMonth(month, -1))} />
          <Button label="Próximo mês" icon={ChevronRight} iconPosition="end" variant="outline" size="sm" onClick={() => setMonth(shiftMonth(month, 1))} />
          <Button label="Novo lançamento" icon={Plus} size="sm" onClick={() => setAdding(true)} />
        </div>
      </div>

      <Async loading={loading && !data} error={error} onRetry={reload}>
        {data && (
          <>
            <section className="lab-tiles lab-stagger" aria-label="Resumo financeiro">
              {[
                { label: 'Entradas no mês', v: data.month.in, tone: 'is-in' },
                { label: 'Saídas no mês', v: data.month.out, tone: 'is-out' },
                { label: 'Saldo do mês', v: data.month.balance, tone: data.month.balance < 0 ? 'is-out' : '' },
                { label: 'Caixa total', v: data.total.balance, tone: data.total.balance < 0 ? 'is-out' : '' },
              ].map((t) => (
                <article key={t.label} className={`lab-card ${t.tone}`}>
                  <span className="mono lab-label">{t.label}</span>
                  <strong className="lab-value lab-money">
                    <CountUp value={t.v} format={fmtMoney} />
                  </strong>
                </article>
              ))}
            </section>

            <section aria-labelledby="hist-title" className="lab-section">
              <h2 id="hist-title" className="lab-h2">
                Últimos 12 meses
              </h2>
              <MoneyChart history={data.history} current={month} onPick={setMonth} />
            </section>

            <section aria-labelledby="ent-title" className="lab-section">
              <h2 id="ent-title" className="lab-h2">
                Lançamentos
              </h2>
              {data.entries.length === 0 ? (
                <p className="lab-hint">Nada lançado em {fmtMonth(month)}.</p>
              ) : (
                <EntryTable entries={data.entries} onChanged={reload} />
              )}
            </section>
          </>
        )}
      </Async>

      {adding && (
        <EntryForm
          onClose={() => setAdding(false)}
          onSaved={(d) => {
            setAdding(false)
            setMonth(d.slice(0, 7))
            reload()
          }}
        />
      )}
    </>
  )
}

export function MoneyChart({ history, current, onPick }: { history: FinanceData['history']; current?: string; onPick?: (m: string) => void }) {
  const max = Math.max(1, ...history.flatMap((h) => [h.in, h.out]))
  return (
    <div className="lab-chart" role="list">
      {history.map((h, i) => {
        const short = new Date(`${h.month}-01T00:00:00`).toLocaleDateString('pt-BR', { month: 'short' })
        const text = `${fmtMonth(h.month)}: entradas ${fmtMoney(h.in)}, saídas ${fmtMoney(h.out)}`
        const body = (
          <>
            <span className="lab-chart-bars" aria-hidden="true">
              <i className="is-in" style={{ height: `${(h.in / max) * 100}%`, animationDelay: `${i * 35}ms` }} />
              <i className="is-out" style={{ height: `${(h.out / max) * 100}%`, animationDelay: `${i * 35 + 20}ms` }} />
            </span>
            <span className="mono lab-hint">{short.replace('.', '')}</span>
          </>
        )
        return (
          <span key={h.month} role="listitem" className={`lab-chart-col ${h.month === current ? 'is-on' : ''}`}>
            {onPick ? (
              <button type="button" className="lab-chart-btn" aria-label={text} aria-pressed={h.month === current} onClick={() => onPick(h.month)}>
                {body}
              </button>
            ) : (
              <span className="lab-chart-btn" aria-label={text} title={text}>
                {body}
              </span>
            )}
          </span>
        )
      })}
      <span className="lab-legend mono lab-hint" aria-hidden="true">
        <i className="is-in" /> entradas <i className="is-out" /> saídas
      </span>
    </div>
  )
}

function EntryTable({ entries, onChanged }: { entries: Entry[]; onChanged: () => void }) {
  const toast = useToast()
  const [confirm, setConfirm] = useState<number | null>(null)
  async function remove(e: Entry) {
    try {
      await api(`/api/finance/${e.id}`, { method: 'DELETE' })
      toast.show({ title: 'Lançamento apagado', tone: 'success' })
      onChanged()
    } catch (err) {
      toast.show({ title: 'Não foi possível apagar', description: (err as Error).message, tone: 'danger' })
    }
    setConfirm(null)
  }
  return (
    <div className="lab-tablewrap">
      <table className="lab-table">
        <thead>
          <tr>
            <th>Data</th>
            <th>Descrição</th>
            <th>Categoria</th>
            <th>Projeto</th>
            <th className="lab-num">Valor</th>
            <th>
              <span className="lab-sr">Ações</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {entries.map((e) => (
            <tr key={e.id}>
              <td className="mono">{fmtDate(e.date)}</td>
              <td>{e.description}</td>
              <td>{e.category || <span className="lab-hint">—</span>}</td>
              <td>{e.project ? <a href={`#/p/${e.project.slug}`} className="lab-link">{e.project.name}</a> : <span className="lab-hint">—</span>}</td>
              <td className={`lab-num mono ${e.kind === 'IN' ? 'lab-in' : 'lab-out'}`}>
                {e.kind === 'IN' ? '+' : '−'} {fmtMoney(e.amount_cents)}
              </td>
              <td>
                {confirm === e.id ? (
                  <Button label="Confirmar" variant="destructive" size="sm" onClick={() => remove(e)} />
                ) : (
                  <Button label="Apagar" ariaLabel={`Apagar ${e.description}`} icon={Trash2} variant="ghost" size="sm" onClick={() => setConfirm(e.id)} />
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function EntryForm({ onClose, onSaved }: { onClose: () => void; onSaved: (date: string) => void }) {
  const toast = useToast()
  const projects = useApi<Project[]>('/api/projects').data ?? []
  const [f, setF] = useState({ kind: 'OUT', amount: '', description: '', category: '', date: new Date().toLocaleDateString('sv'), project: '' })
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const set = (k: keyof typeof f) => (v: string) => setF((s) => ({ ...s, [k]: v }))

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const cents = parseCents(f.amount)
    if (cents === null) return setError('Valor inválido. Use, por exemplo, 39,90.')
    setSaving(true)
    setError(null)
    try {
      await api('/api/finance', {
        method: 'POST',
        body: { kind: f.kind, amount_cents: cents, description: f.description, category: f.category, date: f.date, project: f.project || null },
      })
      toast.show({ title: 'Lançamento salvo', tone: 'success' })
      onSaved(f.date)
    } catch (err) {
      setError((err as Error).message)
      setSaving(false)
    }
  }

  return (
    <dialog ref={(d) => d && !d.open && d.showModal()} className="lab-dialog" onClose={onClose} aria-labelledby="fe-title">
      <form onSubmit={submit} className="lab-form">
        <h2 id="fe-title" className="lab-h2">
          Novo lançamento
        </h2>
        <div className="lab-grid2">
          <Select
            label="Tipo"
            value={f.kind}
            onChange={set('kind')}
            options={[
              { id: 'OUT', label: 'Saída' },
              { id: 'IN', label: 'Entrada' },
            ]}
          />
          <Input label="Valor" value={f.amount} onChange={set('amount')} prefix="R$" inputMode="decimal" placeholder="0,00" required />
        </div>
        <Input label="Descrição" value={f.description} onChange={set('description')} placeholder="ShardCloud, doação, domínio…" required />
        <div className="lab-grid2">
          <Input label="Categoria" value={f.category} onChange={set('category')} placeholder="Hospedagem" />
          <label className="lab-datefield">
            <span>Data</span>
            <input type="date" className="lab-date" value={f.date} onChange={(e) => set('date')(e.target.value)} required />
          </label>
        </div>
        <Select
          label="Projeto"
          value={f.project}
          onChange={set('project')}
          options={[{ id: '', label: 'Nenhum (geral)' }, ...projects.map((p) => ({ id: p.slug, label: p.name }))]}
        />
        {error ? (
          <p className="lab-note" role="alert">
            {error}
          </p>
        ) : null}
        <div className="lab-actions">
          <Button label="Cancelar" variant="ghost" onClick={onClose} />
          <Button label="Salvar" type="submit" loading={saving} />
        </div>
      </form>
    </dialog>
  )
}
