import { navGroups, soon } from '../data/lab'

export function Soon({ id }: { id: string }) {
  const phase = navGroups.flatMap((g) => g.items).find((i) => i.id === id)?.phase
  return (
    <section className="lab-card lab-empty">
      <span className="mono lab-label">chega na {phase ?? 'próxima versão'}</span>
      <p>{soon[id]}</p>
    </section>
  )
}
