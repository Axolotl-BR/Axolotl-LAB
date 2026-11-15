import { Badge } from 'prism'
import { services, SNAPSHOT_DATE } from '../data/lab'

export function Infra() {
  return (
    <>
      <p className="lab-note">
        Apps da conta ShardCloud em {SNAPSHOT_DATE}. A conta está com pouca RAM sobrando, por isso o
        site e o bot ficam em 512 MB. Isto é um registro manual, não um monitor.
      </p>
      <ul className="lab-list" aria-label="Serviços">
        {services.map((s) => (
          <li key={s.name} className="lab-card lab-row">
            <div>
              <h2 className="lab-h3">{s.name}</h2>
              <span className="mono lab-label">
                {s.runtime} · {s.ram}
              </span>
            </div>
            <Badge label={s.state} tone={s.tone} size="sm" dot />
          </li>
        ))}
      </ul>
    </>
  )
}
