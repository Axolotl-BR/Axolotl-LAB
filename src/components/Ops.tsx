import { MONITOR } from '../data/lab'
import { fmtPct, type MonitorStatus } from '../lib/api'

// Ponto de status: a assinatura do Lab. Verde no ar, vermelho fora, cinza sem dado ou pausado.
export const StatusDot = ({ status }: { status: MonitorStatus }) => (
  <span className={`lab-sdot is-${status.toLowerCase()}`} role="img" aria-label={MONITOR[status]?.label ?? status} />
)

// 24 barras de uma hora, a mais recente à direita: cheia = 100% no ar, âmbar = caiu em parte, vermelha = fora, vazia = sem checagem.
export function UptimeBars({ bars, label }: { bars: (number | null)[]; label: string }) {
  const hour = (i: number) => {
    const d = new Date(Date.now() - (bars.length - 1 - i) * 3600_000)
    return `${String(d.getHours()).padStart(2, '0')}h`
  }
  return (
    <span className="lab-ubars" role="img" aria-label={label}>
      {bars.map((b, i) => (
        <i
          key={i}
          className={b === null ? 'is-none' : b >= 0.999 ? 'is-up' : b > 0 ? 'is-partial' : 'is-down'}
          title={b === null ? `${hour(i)}: sem checagem` : `${hour(i)}: ${fmtPct(Math.round(b * 1000) / 10)} no ar`}
        />
      ))}
    </span>
  )
}
