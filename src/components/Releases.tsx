import { useEffect, useRef, useState } from 'react'
import { Badge, Button, Input, Select, Textarea, useToast } from 'prism'
import { Plus, Rocket, Tag, Trash2 } from 'lucide-react'
import { api, ago, useApi, type Release } from '../lib/api'

// Releases (versão publicada) e deploys (versão posta num ambiente) do projeto. Gestores registram;
// automação (n8n, GitHub Actions) manda pelo /hooks/deploy e aparece como "automático".
export function Releases({ slug, canManage, archived, onChanged }: { slug: string; canManage: boolean; archived: boolean; onChanged: () => void }) {
  const { data, error, reload } = useApi<Release[]>(`/api/releases?${new URLSearchParams({ project: slug, limit: '30' })}`)
  const toast = useToast()
  const [adding, setAdding] = useState(false)
  const [confirm, setConfirm] = useState<number | null>(null)

  async function remove(r: Release) {
    try {
      await api(`/api/releases/${r.id}`, { method: 'DELETE' })
      toast.show({ title: `${r.version} apagada`, tone: 'success' })
      reload()
      onChanged()
    } catch (e) {
      toast.show({ title: 'Não foi possível apagar', description: (e as Error).message, tone: 'danger' })
    }
  }

  return (
    <section className="lab-section" aria-labelledby="rel-title">
      <div className="lab-tasks-head">
        <h2 id="rel-title" className="lab-h2">
          Releases e deploys
        </h2>
        {canManage && !archived ? <Button label="Registrar entrega" icon={Plus} size="sm" variant="outline" onClick={() => setAdding(true)} /> : null}
      </div>
      {error ? (
        <p className="lab-note" role="alert">
          {error}
        </p>
      ) : data && data.length === 0 ? (
        <p className="lab-hint">Nenhuma versão registrada. Cada release ou deploy entra aqui, no histórico e no Command Center.</p>
      ) : (
        <ol className="lab-releases">
          {data?.map((r) => (
            <li key={r.id} className="lab-release">
              <span className="lab-timeline-icon" aria-hidden="true">
                {r.kind === 'DEPLOY' ? <Rocket size={16} strokeWidth={1.75} /> : <Tag size={16} strokeWidth={1.75} />}
              </span>
              <div className="lab-release-main">
                <div className="lab-release-head">
                  <strong className="mono">{r.version}</strong>
                  <Badge label={r.kind === 'DEPLOY' ? `Deploy${r.environment ? ` · ${r.environment}` : ''}` : 'Release'} tone={r.kind === 'DEPLOY' ? 'info' : 'brand'} size="sm" />
                  {r.title ? <span className="lab-clip">{r.title}</span> : null}
                </div>
                {r.notes ? <p className="lab-hint lab-release-notes">{r.notes}</p> : null}
                <span className="lab-hint lab-small">
                  {r.source === 'api' ? 'automático' : r.created_by?.name ?? '—'} · <time dateTime={r.at} title={new Date(r.at).toLocaleString('pt-BR')}>{ago(r.at)}</time>
                </span>
              </div>
              {canManage ? (
                confirm === r.id ? (
                  <Button label="Confirmar" variant="destructive" size="sm" onClick={() => remove(r)} />
                ) : (
                  <Button label="Apagar" icon={Trash2} variant="ghost" size="sm" onClick={() => setConfirm(r.id)} />
                )
              ) : null}
            </li>
          ))}
        </ol>
      )}
      {adding ? (
        <ReleaseForm
          slug={slug}
          onClose={() => setAdding(false)}
          onSaved={() => {
            setAdding(false)
            reload()
            onChanged()
          }}
        />
      ) : null}
    </section>
  )
}

function ReleaseForm({ slug, onClose, onSaved }: { slug: string; onClose: () => void; onSaved: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const toast = useToast()
  const [f, setF] = useState({ kind: 'RELEASE', version: '', environment: 'produção', title: '', notes: '' })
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
      await api(`/api/projects/${encodeURIComponent(slug)}/releases`, {
        method: 'POST',
        body: { kind: f.kind, version: f.version, title: f.title, notes: f.notes, environment: f.kind === 'DEPLOY' ? f.environment : '' },
      })
      toast.show({ title: f.kind === 'DEPLOY' ? 'Deploy registrado' : 'Release registrada', description: f.version, tone: 'success' })
      onSaved()
    } catch (err) {
      setError((err as Error).message)
      setBusy(false)
    }
  }

  return (
    <dialog ref={ref} className="lab-dialog" onClose={onClose} aria-labelledby="rf-title">
      <form className="lab-form" onSubmit={submit}>
        <h2 id="rf-title" className="lab-h2">
          Registrar entrega
        </h2>
        <div className="lab-grid2">
          <Select
            label="O que foi"
            value={f.kind}
            onChange={set('kind')}
            options={[
              { id: 'RELEASE', label: 'Release: versão publicada' },
              { id: 'DEPLOY', label: 'Deploy: versão posta no ar' },
            ]}
          />
          <Input label="Versão" value={f.version} onChange={set('version')} placeholder="v1.4.0" required />
        </div>
        {f.kind === 'DEPLOY' ? <Input label="Ambiente" value={f.environment} onChange={set('environment')} placeholder="produção" /> : null}
        <Input label="Título (opcional)" value={f.title} onChange={set('title')} placeholder="Ranking novo" />
        <Textarea label="Notas (opcional)" value={f.notes} onChange={set('notes')} rows={4} maxLength={2000} />
        {error ? (
          <p className="lab-note" role="alert">
            {error}
          </p>
        ) : null}
        <div className="lab-actions">
          <Button label="Cancelar" variant="ghost" onClick={() => ref.current?.close()} />
          <Button label="Registrar" type="submit" loading={busy} />
        </div>
      </form>
    </dialog>
  )
}
