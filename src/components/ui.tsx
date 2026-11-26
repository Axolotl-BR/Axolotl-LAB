import { useEffect, useRef, useState } from 'react'
import { Avatar, Badge, Button } from 'prism'
import { ICONS, PRIORITY, STATUS } from '../data/lab'
import type { Person, Project } from '../lib/api'

export const StatusBadge = ({ status }: { status: string }) => (
  <Badge label={STATUS[status]?.label ?? status} tone={STATUS[status]?.tone ?? 'neutral'} size="sm" dot />
)
export const PriorityBadge = ({ priority }: { priority: string }) => (
  <Badge label={PRIORITY[priority]?.label ?? priority} tone={PRIORITY[priority]?.tone ?? 'neutral'} size="sm" />
)

export function avatarSrc(p: Pick<Person, 'avatar' | 'discord_id'>): string | undefined {
  return p.avatar && p.discord_id ? `https://cdn.discordapp.com/avatars/${p.discord_id}/${p.avatar}.png?size=64` : undefined
}

export const PersonChip = ({ person }: { person: Person | null }) =>
  person ? (
    <span className="lab-person">
      <Avatar name={person.name} src={avatarSrc(person)} size="xs" />
      {person.name}
    </span>
  ) : (
    <span className="lab-hint">—</span>
  )

export function ProjectIcon({ project, size = 36 }: { project: Pick<Project, 'icon' | 'color'>; size?: number }) {
  const Icon = ICONS[project.icon] ?? ICONS.folder
  // a cor do projeto fica só no traço do ícone; o quadro é neutro (cor no conteúdo, não na moldura)
  return (
    <span className="lab-picon" style={{ width: size, height: size, color: project.color }} aria-hidden="true">
      <Icon size={Math.round(size * 0.5)} strokeWidth={1.75} />
    </span>
  )
}

export function Async({
  loading,
  error,
  onRetry,
  children,
}: {
  loading: boolean
  error: string | null
  onRetry: () => void
  children: React.ReactNode
}) {
  if (error)
    return (
      <section className="lab-card lab-empty" role="alert">
        <span className="lab-label">Erro</span>
        <p>{error}</p>
        <div>
          <Button label="Tentar de novo" variant="outline" size="sm" onClick={onRetry} />
        </div>
      </section>
    )
  if (loading) return <p className="lab-hint" role="status">Carregando…</p>
  return <>{children}</>
}

// Número que muda anda do valor antigo até o novo (400 ms): explica a mudança. Ao carregar, aparece pronto.
export function CountUp({ value, format = String }: { value: number; format?: (n: number) => string }) {
  const reduced = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const [shown, setShown] = useState(value)
  const from = useRef(value)
  useEffect(() => {
    const start = from.current
    from.current = value
    if (reduced || start === value) return setShown(value)
    let raf = 0
    const t0 = performance.now()
    const tick = (t: number) => {
      const k = Math.min(1, (t - t0) / 400)
      setShown(Math.round(start + (value - start) * (1 - (1 - k) ** 3)))
      if (k < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [value, reduced])
  return <>{format(shown)}</>
}
