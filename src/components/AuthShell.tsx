import { useId, useState } from 'react'
import { Eye, EyeOff } from 'lucide-react'

// Moldura das telas de entrada (login, convite, redefinição): painel da marca à esquerda, formulário à direita.
// Os passos são o caminho real do Lab Access; `step` marca onde a pessoa está.
const STEPS = ['Receba o convite de um admin', 'Crie seu Lab ID', 'Entre no LAB']

export function AuthShell({ step, children }: { step: 1 | 2 | 3; children: React.ReactNode }) {
  return (
    <main className="auth">
      <aside className="auth-panel" aria-label="Axolotl Lab">
        <div className="auth-panel-body">
          <span className="auth-brand">
            <img src="/space.png" alt="" width={28} height={28} />
            <span>
              LAB <span className="auth-brand-sub">Axolotl BR</span>
            </span>
          </span>
          <h2 className="auth-hero">Onde o Axolotl BR é construído.</h2>
          <p className="auth-lead">Projetos, tarefas, arquivos e finanças da equipe num lugar só. Acesso só por convite.</p>
          <ol className="auth-steps">
            {STEPS.map((s, i) => (
              <li key={s} className={i + 1 === step ? 'is-on' : i + 1 < step ? 'is-done' : ''} aria-current={i + 1 === step ? 'step' : undefined}>
                <span className="auth-step-n mono">{i + 1}</span>
                {s}
              </li>
            ))}
          </ol>
        </div>
      </aside>
      <section className="auth-form-side">
        <div className="auth-form-wrap">{children}</div>
      </section>
    </main>
  )
}

export function AuthField({
  label,
  type = 'text',
  value,
  onChange,
  autoComplete,
  placeholder,
  hint,
  readOnly,
  aside,
}: {
  label: string
  type?: 'text' | 'email' | 'password'
  value: string
  onChange: (v: string) => void
  autoComplete?: string
  placeholder?: string
  hint?: string
  readOnly?: boolean
  aside?: React.ReactNode
}) {
  const id = useId()
  const [show, setShow] = useState(false)
  const secret = type === 'password'
  return (
    <div className="auth-field">
      <span className="auth-label-row">
        <label htmlFor={id}>{label}</label>
        {aside}
      </span>
      <span className="auth-input">
        <input
          id={id}
          type={secret && show ? 'text' : type}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoComplete={autoComplete}
          placeholder={placeholder}
          readOnly={readOnly}
          required
          aria-describedby={hint ? `${id}-hint` : undefined}
        />
        {secret ? (
          <button type="button" className="auth-eye" onClick={() => setShow((s) => !s)} aria-label={show ? 'Esconder senha' : 'Mostrar senha'} aria-pressed={show}>
            {show ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
          </button>
        ) : null}
      </span>
      {hint ? (
        <span id={`${id}-hint`} className="auth-hint">
          {hint}
        </span>
      ) : null}
    </div>
  )
}

export function AuthButton({ label, busy, busyLabel }: { label: string; busy: boolean; busyLabel: string }) {
  return (
    <button type="submit" className="auth-cta" disabled={busy} aria-busy={busy}>
      {busy ? busyLabel : label}
    </button>
  )
}

export const DiscordMark = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
    <path d="M20.32 4.37A19.8 19.8 0 0 0 15.39 2.8a13.6 13.6 0 0 0-.63 1.29 18.4 18.4 0 0 0-5.52 0 12.6 12.6 0 0 0-.64-1.29 19.7 19.7 0 0 0-4.93 1.53C.53 9.05-.32 13.6.1 18.1a19.9 19.9 0 0 0 6.03 3.05c.49-.66.92-1.36 1.3-2.1a12.9 12.9 0 0 1-2.04-.98c.17-.13.34-.26.5-.39a14.2 14.2 0 0 0 12.22 0c.16.14.33.27.5.39-.65.39-1.33.71-2.05.98.38.74.81 1.44 1.3 2.1a19.8 19.8 0 0 0 6.04-3.05c.5-5.22-.84-9.73-3.58-13.73ZM8.02 15.33c-1.18 0-2.15-1.08-2.15-2.42s.95-2.42 2.15-2.42 2.17 1.09 2.15 2.42c0 1.34-.95 2.42-2.15 2.42Zm7.96 0c-1.18 0-2.15-1.08-2.15-2.42s.95-2.42 2.15-2.42 2.17 1.09 2.15 2.42c0 1.34-.94 2.42-2.15 2.42Z" />
  </svg>
)
