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
  return (
    <span
      className="lab-picon"
      style={{ width: size, height: size, color: project.color, borderColor: `${project.color}66`, background: `${project.color}1f` }}
      aria-hidden="true"
    >
      <Icon size={size * 0.5} />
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
        <span className="mono lab-label">erro</span>
        <p>{error}</p>
        <div>
          <Button label="Tentar de novo" variant="outline" size="sm" onClick={onRetry} />
        </div>
      </section>
    )
  if (loading) return <p className="lab-hint" role="status">Carregando…</p>
  return <>{children}</>
}
