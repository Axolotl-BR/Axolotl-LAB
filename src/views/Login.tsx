import { Button } from 'prism'

const erros: Record<string, string> = {
  sem_acesso: 'Sua conta do Discord não faz parte da equipe do Lab.',
  login: 'Não deu pra entrar. Tenta de novo.',
}

export function Login() {
  const erro = erros[new URLSearchParams(window.location.search).get('erro') ?? '']
  return (
    <main className="lab-login">
      <section className="lab-card lab-login-card">
        <img src="/space.png" alt="" width={56} height={56} />
        <h1>Axolotl Lab</h1>
        <span className="mono lab-label">internal platform · acesso restrito à equipe</span>
        {erro ? (
          <p className="lab-note" role="alert">
            {erro}
          </p>
        ) : null}
        <Button href="/auth/login" label="Entrar com Discord" size="lg" fullWidth />
      </section>
    </main>
  )
}
