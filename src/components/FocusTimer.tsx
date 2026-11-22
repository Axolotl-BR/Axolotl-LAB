import { useEffect, useState } from 'react'
import { Button } from 'prism'
import { Pause, Play, RotateCcw, SkipForward } from 'lucide-react'

// ciclo pomodoro: foco, pausa, foco, pausa longa (minutos)
const PHASES = [
  { name: 'Foco', min: 25 },
  { name: 'Pausa', min: 5 },
  { name: 'Foco', min: 25 },
  { name: 'Pausa longa', min: 15 },
]
const TOTAL = PHASES.reduce((a, p) => a + p.min, 0)
const clock = (ms: number) => {
  const s = Math.ceil(ms / 1000)
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

export function FocusTimer() {
  const [i, setI] = useState(0)
  const [left, setLeft] = useState(PHASES[0].min * 60000)
  const [endsAt, setEndsAt] = useState<number | null>(null) // null = pausado
  const phase = PHASES[i]

  const goto = (n: number) => {
    setI(n)
    setLeft(PHASES[n].min * 60000)
    setEndsAt(null)
  }

  useEffect(() => {
    if (endsAt === null) return
    const id = setInterval(() => {
      const r = endsAt - Date.now()
      if (r <= 0) goto((i + 1) % PHASES.length) // a próxima fase espera o clique em iniciar
      else setLeft(r)
    }, 250)
    return () => clearInterval(id)
  }, [endsAt, i])

  useEffect(() => {
    document.title = endsAt === null ? 'Axolotl Lab' : `${clock(left)} · ${phase.name} · Axolotl Lab`
    return () => {
      document.title = 'Axolotl Lab'
    }
  }, [endsAt, left, phase.name])

  return (
    <div className="lab-focus">
      <div className="lab-focus-top">
        <strong className="lab-focus-time mono" role="timer" aria-label={`${phase.name}: faltam ${clock(left)}`}>
          {clock(left)}
        </strong>
        <span className="lab-hint">
          {phase.name} · {i + 1} de {PHASES.length}
        </span>
      </div>
      <div className="lab-focus-seg" aria-hidden="true">
        {PHASES.map((p, k) => (
          <i key={k} className={k < i ? 'is-done' : ''} style={{ flexGrow: p.min / TOTAL }}>
            {k === i && <b style={{ width: `${(1 - left / (p.min * 60000)) * 100}%` }} />}
          </i>
        ))}
      </div>
      <div className="lab-actions">
        <Button
          label={endsAt === null ? 'Iniciar' : 'Pausar'}
          icon={endsAt === null ? Play : Pause}
          size="sm"
          onClick={() => setEndsAt(endsAt === null ? Date.now() + left : null)}
        />
        <Button label="Reiniciar fase" icon={RotateCcw} variant="outline" size="sm" onClick={() => goto(i)} />
        <Button label="Pular fase" icon={SkipForward} variant="ghost" size="sm" onClick={() => goto((i + 1) % PHASES.length)} />
      </div>
    </div>
  )
}
