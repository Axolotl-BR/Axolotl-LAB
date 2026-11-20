import { useState } from 'react'
import { AuthButton, AuthField, AuthShell } from '../components/AuthShell'
import { api, useApi } from '../lib/api'

type InviteInfo = { kind: 'INVITE' | 'RESET'; role: string; email: string | null; name: string | null }

// Link de convite (cria o Lab ID) ou de redefinição de senha. O token vem do #/convite/<token>.
export function Invite({ token }: { token: string }) {
  const { data, error, loading } = useApi<InviteInfo>(`/auth/invite/${encodeURIComponent(token)}`)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [fail, setFail] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const reset = data?.kind === 'RESET'

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (password !== again) return setFail('As senhas não são iguais.')
    setBusy(true)
    setFail(null)
    try {
      await api(`/auth/invite/${encodeURIComponent(token)}`, {
        method: 'POST',
        body: reset ? { password, ...(data?.email ? {} : { email }) } : { name, email: data?.email ?? email, password },
      })
      window.location.replace('/')
    } catch (err) {
      setFail((err as Error).message)
      setBusy(false)
    }
  }

  return (
    <AuthShell step={2}>
      {loading ? (
        <p className="auth-note" role="status">
          Conferindo o link…
        </p>
      ) : error || !data ? (
        <>
          <header className="auth-head">
            <h1>Link inválido</h1>
            <p>{error ?? 'Este link não vale mais.'}</p>
          </header>
          <a href="/" className="auth-social">
            Ir para o login
          </a>
        </>
      ) : (
        <>
          <header className="auth-head">
            <span className="auth-kicker mono">{reset ? 'redefinir senha' : `Lab Access · ${data.role.toLowerCase()}`}</span>
            <h1>{reset ? (data.email ? `Oi, ${data.name}` : 'Seu Lab ID de admin') : 'Criar seu Lab ID'}</h1>
            <p>
              {reset
                ? data.email
                  ? 'Escolha uma senha nova. Os logins abertos com a senha antiga caem.'
                  : 'Defina o e-mail e a senha para entrar no Lab sem depender do Discord.'
                : 'Você foi convidado para o Axolotl Lab. O link vale uma vez só.'}
            </p>
          </header>
          <form className="auth-form" onSubmit={submit}>
            {reset && data.email ? (
              <input type="email" hidden readOnly value={data.email} autoComplete="username" />
            ) : reset ? (
              <AuthField label="E-mail" type="email" value={email} onChange={setEmail} autoComplete="username" placeholder="voce@axolotl.br" hint="É com ele que você vai entrar." />
            ) : (
              <>
                <AuthField label="Seu nome" value={name} onChange={setName} autoComplete="name" placeholder="Como a equipe te chama" />
                <AuthField
                  label="E-mail"
                  type="email"
                  value={data.email ?? email}
                  onChange={setEmail}
                  readOnly={!!data.email}
                  autoComplete="username"
                  placeholder="voce@axolotl.br"
                />
              </>
            )}
            <AuthField
              label="Senha"
              type="password"
              value={password}
              onChange={setPassword}
              autoComplete="new-password"
              placeholder="Crie uma senha"
              hint="Pelo menos 10 caracteres."
            />
            <AuthField label="Repita a senha" type="password" value={again} onChange={setAgain} autoComplete="new-password" placeholder="De novo" />
            {fail ? (
              <p className="auth-error" role="alert">
                {fail}
              </p>
            ) : null}
            <AuthButton label={reset ? 'Salvar senha e entrar' : 'Criar conta e entrar'} busy={busy} busyLabel="Salvando…" />
          </form>
          <p className="auth-foot">
            Já tem conta?{' '}
            <a href="/" className="auth-link">
              Entrar
            </a>
          </p>
        </>
      )}
    </AuthShell>
  )
}
