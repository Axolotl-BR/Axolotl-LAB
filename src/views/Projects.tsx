import { Badge } from 'prism'
import { projects } from '../data/lab'

export function Projects() {
  return (
    <ul className="lab-list" aria-label="Projetos">
      {projects.map((p) => (
        <li key={p.name} className="lab-card lab-row">
          <div>
            <h2 className="lab-h3">{p.name}</h2>
            <span className="mono lab-label">
              {p.kind} · {p.stack}
            </span>
            <p className="lab-hint">{p.note}</p>
          </div>
          <Badge label={p.state} tone={p.tone} size="sm" dot />
        </li>
      ))}
    </ul>
  )
}
