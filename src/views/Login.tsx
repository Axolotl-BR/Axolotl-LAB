import { Button } from 'prism'

const erros: Record<string, string> = {
  sem_acesso: 'Sua conta do Discord não está na lista da equipe do Lab.',
  login: 'Não deu pra entrar. Tenta de novo.',
  config: 'O login com Discord ainda não foi configurado neste servidor (falta o Client Secret).',
  limite: 'Muitas tentativas seguidas. Espere um minuto e tente de novo.',
}

export function Login() {
  const erro = erros[new URLSearchParams(window.location.search).get('erro') ?? '']
  return (
    <main className="lab-login">
      {/* banner da conta @AxolotlBR_ no X */}
      <img className="lab-login-banner" src="/banner.jpg" alt="" />
      <section className="lab-login-body">
        <img className="lab-mark" src="/logo.png" alt="Axolotl BR" width={56} height={56} />
        <h1>LAB</h1>
        <p className="lab-hint">Área da equipe do Axolotl BR. Entre com a sua conta do Discord.</p>
        {erro ? (
          <p className="lab-note" role="alert">
            {erro}
          </p>
        ) : null}
        <div>
          <Button href="/auth/login" label="Entrar com Discord" size="lg" />
        </div>
        <p className="lab-hint lab-fine">O Lab lê seu nome, seu avatar e seus cargos no servidor. Não posta nada.</p>
      </section>
    </main>
  )
}
