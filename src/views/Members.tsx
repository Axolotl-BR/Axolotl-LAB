import { useState } from 'react'
import { Avatar, Badge, Button, Input, Select, useToast } from 'prism'
import { Copy, Link2, UserPlus } from 'lucide-react'
import { Async, avatarSrc } from '../components/ui'
import { ROLE_LABEL } from '../data/lab'
import { api, fmtDate, useApi, type Person } from '../lib/api'
import type { Me } from '../lib/auth'

type AdminUser = Person & {
  email: string | null
  role: string
  active: boolean
  has_lab_id: boolean
  last_login_at: string | null
}
type PendingInvite = { id: number; email: string | null; role: string; expires_at: string }

// ADMIN não aparece como opção: ele só nasce de LAB_ALLOWED_IDS (o servidor recusa o resto)
const ROLE_OPTIONS = [
  { id: 'MEMBER', label: 'Member' },
  { id: 'MANAGER', label: 'Manager' },
]

export function Members({ me }: { me: Me }) {
  return me.role === 'ADMIN' ? <AdminMembers me={me} /> : <TeamList />
}

function TeamList() {
  const { data, error, loading, reload } = useApi<Person[]>('/api/members')
  return (
    <Async loading={loading && !data} error={error} onRetry={reload}>
      <ul className="lab-people-grid">
        {data?.map((p) => (
          <li key={p.id} className="lab-card lab-person-card">
            <Avatar name={p.name} src={avatarSrc(p)} size="md" />
            <span>
              <strong>{p.name}</strong>
              <span className="lab-label">{ROLE_LABEL[p.role ?? ''] ?? p.role}</span>
            </span>
          </li>
        ))}
      </ul>
    </Async>
  )
}

// Link mostrado uma vez só, com botão de copiar: é ele que a pessoa vai abrir.
export function OneTimeLink({ url, label, onDone }: { url: string; label: string; onDone: () => void }) {
  const toast = useToast()
  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      toast.show({ title: 'Link copiado', tone: 'success' })
    } catch {
      toast.show({ title: 'Não deu para copiar', description: 'Selecione o link e copie manualmente.', tone: 'danger' })
    }
  }
  return (
    <div className="lab-card lab-onetime lab-enter" role="status">
      <span className="lab-label">{label}</span>
      <code className="lab-url">{url}</code>
      <p className="lab-hint">Este link aparece só agora. Envie para a pessoa por um canal privado.</p>
      <div className="lab-actions">
        <Button label="Copiar link" icon={Copy} size="sm" onClick={copy} />
        <Button label="Fechar" variant="ghost" size="sm" onClick={onDone} />
      </div>
    </div>
  )
}

function AdminMembers({ me }: { me: Me }) {
  const users = useApi<AdminUser[]>('/api/admin/users')
  const invites = useApi<PendingInvite[]>('/api/admin/invites')
  const toast = useToast()
  const [email, setEmail] = useState('')
  const [role, setRole] = useState('MEMBER')
  const [busy, setBusy] = useState(false)
  const [shown, setShown] = useState<{ url: string; label: string } | null>(null)

  async function act(fn: () => Promise<unknown>, ok: string) {
    try {
      await fn()
      toast.show({ title: ok, tone: 'success' })
      users.reload()
      invites.reload()
    } catch (e) {
      toast.show({ title: 'Não foi possível', description: (e as Error).message, tone: 'danger' })
    }
  }

  async function invite(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    try {
      const r = await api<{ url: string }>('/api/admin/invites', { method: 'POST', body: { email: email || null, role } })
      setShown({ url: r.url, label: `Convite ${email || 'sem e-mail definido'} · vale 7 dias` })
      setEmail('')
      invites.reload()
    } catch (err) {
      toast.show({ title: 'Convite não criado', description: (err as Error).message, tone: 'danger' })
    }
    setBusy(false)
  }

  async function resetLink(u: AdminUser) {
    try {
      const r = await api<{ url: string }>(`/api/admin/users/${u.id}/reset`, { method: 'POST' })
      setShown({ url: r.url, label: `Nova senha para ${u.name} · vale 24 horas` })
    } catch (e) {
      toast.show({ title: 'Link não gerado', description: (e as Error).message, tone: 'danger' })
    }
  }

  return (
    <div className="lab-stack">
      <section className="lab-card lab-invite" aria-labelledby="inv-title">
        <h2 id="inv-title" className="lab-h2">
          Lab Access
        </h2>
        <p className="lab-hint">
          O cadastro é fechado. Gere um convite com o papel da pessoa; ela abre o link e cria o próprio Lab ID. Admins
          continuam definidos em LAB_ALLOWED_IDS.
        </p>
        <form className="lab-invite-form" onSubmit={invite}>
          <Input label="E-mail (opcional)" type="email" value={email} onChange={setEmail} hint="Se preencher, só esse e-mail usa o convite." />
          <Select label="Papel" value={role} onChange={setRole} options={ROLE_OPTIONS} />
          <Button label="Gerar convite" icon={UserPlus} type="submit" loading={busy} />
        </form>
        {shown ? <OneTimeLink url={shown.url} label={shown.label} onDone={() => setShown(null)} /> : null}
        {invites.data && invites.data.length > 0 ? (
          <ul className="lab-lines">
            {invites.data.map((i) => (
              <li key={i.id} className="lab-line">
                <Link2 size={16} aria-hidden="true" />
                <span className="lab-line-main">{i.email ?? 'qualquer e-mail'}</span>
                <Badge label={ROLE_LABEL[i.role]} size="sm" />
                <span className="mono lab-hint">até {fmtDate(i.expires_at)}</span>
                <Button
                  label="Revogar"
                  variant="ghost"
                  size="sm"
                  onClick={() => act(() => api(`/api/admin/invites/${i.id}`, { method: 'DELETE' }), 'Convite revogado')}
                />
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      <Async loading={users.loading && !users.data} error={users.error} onRetry={users.reload}>
        <div className="lab-tablewrap">
          <table className="lab-table">
            <thead>
              <tr>
                <th>Pessoa</th>
                <th>Acesso</th>
                <th>Papel</th>
                <th>Último login</th>
                <th>
                  <span className="lab-sr">Ações</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {users.data?.map((u) => {
                const locked = u.id === me.id || u.role === 'ADMIN'
                return (
                  <tr key={u.id} className={u.active ? '' : 'is-off'}>
                    <td>
                      <span className="lab-person">
                        <Avatar name={u.name} src={avatarSrc(u)} size="xs" />
                        <span>
                          <strong>{u.name}</strong>
                          {u.email ? <span className="lab-hint lab-clip">{u.email}</span> : null}
                        </span>
                      </span>
                    </td>
                    <td>
                      {/* flex num <td> quebra a linha da tabela: o flex fica no span de dentro */}
                      <span className="lab-meta">
                        {u.has_lab_id ? <Badge label="Lab ID" tone="brand" size="sm" /> : null}
                        {u.discord_id ? <Badge label="Discord" size="sm" /> : null}
                        {!u.active ? <Badge label="Desativado" tone="danger" size="sm" dot /> : null}
                      </span>
                    </td>
                    <td>
                      {locked || !u.active ? (
                        ROLE_LABEL[u.role] ?? u.role
                      ) : (
                        <Select
                          label={`Papel de ${u.name}`}
                          hideLabel
                          variant="compact"
                          value={u.role}
                          options={ROLE_OPTIONS}
                          onChange={(r) =>
                            act(
                              () => api(`/api/admin/users/${u.id}`, { method: 'PATCH', body: { role: r } }),
                              `${u.name} agora é ${ROLE_LABEL[r]}`,
                            )
                          }
                        />
                      )}
                    </td>
                    <td className="mono">{fmtDate(u.last_login_at)}</td>
                    <td>
                      {locked ? (
                        <span className="lab-hint">{u.id === me.id ? 'você' : 'via LAB_ALLOWED_IDS'}</span>
                      ) : (
                        <div className="lab-actions">
                          {u.active ? <Button label="Gerar link de senha" variant="outline" size="sm" onClick={() => resetLink(u)} /> : null}
                          <Button
                            label={u.active ? 'Desativar' : 'Reativar'}
                            variant={u.active ? 'ghost' : 'outline'}
                            size="sm"
                            onClick={() =>
                              act(
                                () => api(`/api/admin/users/${u.id}`, { method: 'PATCH', body: { active: !u.active } }),
                                u.active ? `${u.name} desativado` : `${u.name} reativado`,
                              )
                            }
                          />
                        </div>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </Async>
    </div>
  )
}
