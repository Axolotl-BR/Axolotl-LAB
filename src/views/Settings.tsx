import { useState } from 'react'
import { Badge, Button, Input, useToast } from 'prism'
import { api } from '../lib/api'
import type { Me } from '../lib/auth'

// "Meu Lab ID": quem entrou pelo Discord cria e-mail e senha para entrar sem ele; quem já tem, troca a senha.
export function Settings({ me, onChanged }: { me: Me; onChanged: () => void }) {
  const toast = useToast()
  const [email, setEmail] = useState(me.email ?? '')
  const [current, setCurrent] = useState('')
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (password !== again) return setError('As senhas não são iguais.')
    setBusy(true)
    setError(null)
    try {
      await api('/api/me/lab-id', { method: 'PUT', body: { email, password, current_password: current || null } })
      toast.show({ title: me.has_lab_id ? 'Lab ID atualizado' : 'Lab ID criado', description: 'Já dá para entrar com e-mail e senha.', tone: 'success' })
      setCurrent('')
      setPassword('')
      setAgain('')
      onChanged()
    } catch (err) {
      setError((err as Error).message)
    }
    setBusy(false)
  }

  return (
    <section className="lab-card lab-settings" aria-labelledby="labid-title">
      <div className="lab-tasks-head">
        <h2 id="labid-title" className="lab-h2">
          Meu Lab ID
        </h2>
        {me.has_lab_id ? <Badge label="ativo" tone="success" size="sm" dot /> : <Badge label="ainda não criado" size="sm" />}
      </div>
      <p className="lab-hint">
        {me.has_lab_id
          ? 'Troque e-mail ou senha. Precisa da senha atual.'
          : 'Crie um e-mail e uma senha para entrar no Lab sem depender do Discord. Seu papel continua o mesmo.'}
      </p>
      <form className="lab-login-form" onSubmit={submit}>
        <Input label="E-mail" type="email" value={email} onChange={setEmail} autoComplete="username" required />
        {me.has_lab_id ? (
          <Input label="Senha atual" type="password" value={current} onChange={setCurrent} autoComplete="current-password" required />
        ) : null}
        <Input label="Nova senha" type="password" value={password} onChange={setPassword} autoComplete="new-password" hint="Pelo menos 10 caracteres." required />
        <Input label="Repita a nova senha" type="password" value={again} onChange={setAgain} autoComplete="new-password" required />
        {error ? (
          <p className="lab-note" role="alert">
            {error}
          </p>
        ) : null}
        <div>
          <Button label={me.has_lab_id ? 'Salvar' : 'Criar Lab ID'} type="submit" loading={busy} />
        </div>
      </form>
    </section>
  )
}
