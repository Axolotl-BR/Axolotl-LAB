import React from 'react'
import ReactDOM from 'react-dom/client'
import { DesignSystemProvider, ToastProvider } from 'prism'
import 'prism/styles.css'
import './styles/lab.css'
import { App } from './App'

// Aviso contra self-XSS: o golpe é convencer alguém a colar código aqui. O cookie da sessão é HttpOnly
// (o console não lê) e toda permissão é checada no servidor, mas o código colado age como a própria pessoa.
console.log('%cPare aqui', 'font: 600 28px system-ui, sans-serif; color: #e5484d')
console.log(
  '%cEste console é para quem desenvolve o Lab. Se alguém pediu para você colar ou digitar algo aqui, é golpe: o código roda com a sua conta e pode apagar projetos, ler arquivos ou gerar convites em seu nome. Feche esta janela e avise a administração.',
  'font: 14px system-ui, sans-serif; line-height: 1.5',
)

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {/* tema fixo escuro, como o site */}
    <DesignSystemProvider theme="dark">
      <ToastProvider>
        <App />
      </ToastProvider>
    </DesignSystemProvider>
  </React.StrictMode>,
)
