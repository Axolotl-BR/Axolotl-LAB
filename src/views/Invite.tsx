import { useState } from 'react'
import { Button, Input } from 'prism'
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
        body: reset ? { password } : { name, email: data?.email ?? email, password },
      })
      window.location.replace('/')
    } catch (err) {
      setFail((err as Error).message)
      setBusy(false)
    }
  }

  return (
    <main className="lab-login">
      <img className="lab-login-banner" src="/banner.jpg" alt="" />
      <section className="lab-login-body lab-enter">
        <img className="lab-mark" src="/logo.png" alt="Axolotl BR" width={56} height={56} />
        {loading ? (
          <p className="lab-hint" role="status">
            Conferindo o link…
          </p>
        ) : error || !data ? (
          <>
            <h1>Link inválido</h1>
            <p className="lab-note" role="alert">
              {error ?? 'Este link não vale mais.'}
            </p>
            <Button href="/" label="Ir para o login" variant="outline" />
          </>
        ) : (
          <>
            <span className="mono lab-label">{reset ? 'redefinir senha' : `Lab Access · ${data.role.toLowerCase()}`}</span>
            <h1>{reset ? `Oi, ${data.name}` : 'Criar seu Lab ID'}</h1>
            <p className="lab-hint">
              {reset
                ? 'Escolha uma senha nova. Os logins abertos com a senha antiga caem.'
                : 'Você foi convidado para o Axolotl Lab. Crie sua conta: o link vale uma vez só.'}
            </p>
            <form className="lab-login-form" onSubmit={submit}>
              {reset ? null : (
                <>
                  <Input label="Seu nome" value={name} onChange={setName} autoComplete="name" required />
                  <Input
                    label="E-mail"
                    type="email"
                    value={data.email ?? email}
                    onChange={setEmail}
                    readOnly={!!data.email}
                    autoComplete="username"
                    required
                  />
                </>
              )}
              {reset ? <input type="email" hidden readOnly value={data.email ?? ''} autoComplete="username" /> : null}
              <Input
                label="Senha"
                type="password"
                value={password}
                onChange={setPassword}
                autoComplete="new-password"
                hint="Pelo menos 10 caracteres."
                required
              />
              <Input label="Repita a senha" type="password" value={again} onChange={setAgain} autoComplete="new-password" required />
              {fail ? (
                <p className="lab-note" role="alert">
                  {fail}
                </p>
              ) : null}
              <Button label={reset ? 'Salvar senha e entrar' : 'Criar conta e entrar'} type="submit" size="lg" loading={busy} fullWidth />
            </form>
          </>
        )}
      </section>
    </main>
  )
}
