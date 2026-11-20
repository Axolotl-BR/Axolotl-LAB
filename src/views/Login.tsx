import { useState } from 'react'
import { Button, Input } from 'prism'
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
    <main className="lab-login">
      {/* banner da conta @AxolotlBR_ no X */}
      <img className="lab-login-banner" src="/banner.jpg" alt="" />
      <section className="lab-login-body lab-enter">
        <img className="lab-mark" src="/logo.png" alt="Axolotl BR" width={56} height={56} />
        <h1>LAB</h1>
        <p className="lab-hint">Área da equipe do Axolotl BR. Entre com o seu Lab ID.</p>

        <form className="lab-login-form" onSubmit={submit}>
          <Input label="E-mail" type="email" value={email} onChange={setEmail} autoComplete="username" required />
          <Input label="Senha" type="password" value={password} onChange={setPassword} autoComplete="current-password" required />
          {error ? (
            <p className="lab-note" role="alert">
              {error}
            </p>
          ) : null}
          <Button label="Entrar" type="submit" size="lg" loading={busy} fullWidth />
        </form>

        <button type="button" className="lab-textbtn lab-accent" aria-expanded={forgot} onClick={() => setForgot((f) => !f)}>
          Esqueci minha senha
        </button>
        {forgot ? (
          <p className="lab-hint lab-enter">
            Peça a um admin do Lab um link de redefinição de senha. Ele vale 24 horas e só funciona uma vez.
          </p>
        ) : null}

        <div className="lab-or mono">
          <span>ou</span>
        </div>
        <Button href="/auth/login" label="Entrar com Discord" variant="outline" />
        <p className="lab-hint lab-fine">
          Sem conta? O cadastro é fechado: entra quem recebe um convite de um admin.
        </p>
      </section>
    </main>
  )
}
