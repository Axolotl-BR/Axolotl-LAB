import { useState } from 'react'
import { AuthButton, AuthField, AuthShell, DiscordMark } from '../components/AuthShell'
import { api } from '../lib/api'

const erros: Record<string, string> = {
  sem_acesso: 'Esta conta não tem acesso ao Lab.',
  login: 'Não deu pra entrar com o Discord. Tenta de novo.',
  config: 'O login com Discord não está configurado neste servidor. Use seu Lab ID.',
  limite: 'Muitas tentativas seguidas. Espere um minuto e tente de novo.',
}

export function Login() {
  const urlErro = erros[new URLSearchParams(window.location.search).get('erro') ?? '']
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(urlErro ?? null)
  const [busy, setBusy] = useState(false)
  const [forgot, setForgot] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await api('/auth/password', { method: 'POST', body: { email, password } })
      window.location.replace('/') // limpa ?erro= e carrega o Lab já logado
    } catch (err) {
      setError((err as Error).message)
      setBusy(false)
    }
  }

  return (
    <AuthShell step={3}>
      <header className="auth-head">
        <h1>Entrar no LAB</h1>
        <p>Use seu Lab ID ou a conta do Discord.</p>
      </header>

      <a href="/auth/login" className="auth-social">
        <DiscordMark />
        Entrar com Discord
      </a>

      <div className="auth-or">
        <span>ou</span>
      </div>

      <form className="auth-form" onSubmit={submit}>
        <AuthField label="E-mail" type="email" value={email} onChange={setEmail} autoComplete="username" placeholder="voce@axolotl.br" />
        <AuthField
          label="Senha"
          type="password"
          value={password}
          onChange={setPassword}
          autoComplete="current-password"
          placeholder="Sua senha"
          aside={
            <button type="button" className="auth-link" aria-expanded={forgot} onClick={() => setForgot((f) => !f)}>
              Esqueci a senha
            </button>
          }
        />
        {forgot ? (
          <p className="auth-note" role="status">
            Peça a um admin do Lab um link de redefinição. Ele vale 24 horas e só funciona uma vez.
          </p>
        ) : null}
        {error ? (
          <p className="auth-error" role="alert">
            {error}
          </p>
        ) : null}
        <AuthButton label="Entrar" busy={busy} busyLabel="Entrando…" />
      </form>

      <p className="auth-foot">Sem conta? O acesso é por convite de um admin.</p>
    </AuthShell>
  )
}
