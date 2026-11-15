import { soon } from '../data/lab'

export function Soon({ id }: { id: keyof typeof soon }) {
  return (
    <section className="lab-card lab-empty">
      <span className="mono lab-label">fase futura</span>
      <p>{soon[id]}</p>
    </section>
  )
}
