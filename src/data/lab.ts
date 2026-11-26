// ─────────────────────────────────────────────
// AXOLOTL LAB — constantes do front (rótulos, cores, ícones) e o único snapshot manual que sobrou.
// Projetos, membros e números do Overview vêm do backend (banco). Só `services` abaixo é snapshot
// manual de 2026-11-15 (apps da ShardCloud), e a tela Infrastructure diz isso na tela.
// Nunca inventar número ou status: se não foi verificado, não entra.
// ─────────────────────────────────────────────
import {
  Activity,
  BarChart3,
  BookOpen,
  Bot,
  CalendarDays,
  FlaskConical,
  Folder,
  FolderKanban,
  Gamepad2,
  Globe,
  LayoutDashboard,
  Lightbulb,
  ListChecks,
  Package,
  Palette,
  Paperclip,
  Rocket,
  Server,
  Settings,
  Users,
  Wallet,
  Wrench,
  type LucideIcon,
} from 'lucide-react'

export const SNAPSHOT_DATE = '15/11/2026'

export type Tone = 'success' | 'warning' | 'neutral' | 'brand' | 'danger' | 'info'

export const STATUS: Record<string, { label: string; tone: Tone }> = {
  PLANNING: { label: 'Planning', tone: 'info' },
  ACTIVE: { label: 'Active', tone: 'success' },
  ON_HOLD: { label: 'On hold', tone: 'warning' },
  COMPLETED: { label: 'Completed', tone: 'brand' },
  ARCHIVED: { label: 'Archived', tone: 'neutral' },
}
export const TASK_STATUS: Record<string, { label: string; tone: Tone }> = {
  BACKLOG: { label: 'Backlog', tone: 'neutral' },
  TODO: { label: 'A fazer', tone: 'neutral' },
  IN_PROGRESS: { label: 'Em andamento', tone: 'info' },
  IN_REVIEW: { label: 'Em revisão', tone: 'warning' },
  DONE: { label: 'Feito', tone: 'success' },
}
export const PRIORITY: Record<string, { label: string; tone: Tone }> = {
  LOW: { label: 'Low', tone: 'neutral' },
  MEDIUM: { label: 'Medium', tone: 'info' },
  HIGH: { label: 'High', tone: 'warning' },
  URGENT: { label: 'Urgent', tone: 'danger' },
}
export const CATEGORY: Record<string, string> = {
  WEBSITE: 'Website',
  BOT: 'Bot',
  DESIGN_SYSTEM: 'Design system',
  TOOL: 'Tool',
  GAME: 'Game',
  INFRA: 'Infrastructure',
  OTHER: 'Other',
}
export const options = (m: Record<string, { label: string } | string>) =>
  Object.entries(m).map(([id, v]) => ({ id, label: typeof v === 'string' ? v : v.label }))

export const ICONS: Record<string, LucideIcon> = {
  folder: Folder,
  bot: Bot,
  globe: Globe,
  palette: Palette,
  rocket: Rocket,
  gamepad: Gamepad2,
  server: Server,
  wrench: Wrench,
  flask: FlaskConical,
  package: Package,
}
export const ROLE_LABEL: Record<string, string> = { ADMIN: 'Admin', MANAGER: 'Manager', MEMBER: 'Member' }
export const COLORS =['#8F00FF', '#B78AFF', '#3B82F6', '#22C55E', '#FBE22A', '#F97316', '#EF4444', '#EC4899']

export type ViewId =
  | 'overview'
  | 'projects'
  | 'tasks'
  | 'calendar'
  | 'files'
  | 'reports'
  | 'ideas'
  | 'activity'
  | 'members'
  | 'finance'
  | 'docs'
  | 'settings'
  | 'infra'

// `phase`: versão do roadmap em que a tela fica pronta. Sem phase = já existe.
// `managers`: só ADMIN e MANAGER veem (o servidor também recusa os outros).
export const navGroups: { title: string; items: { id: ViewId; label: string; icon: LucideIcon; phase?: string; managers?: boolean }[] }[] = [
  {
    title: 'Workspace',
    items: [
      { id: 'overview', label: 'Overview', icon: LayoutDashboard },
      { id: 'projects', label: 'All Projects', icon: FolderKanban },
      { id: 'tasks', label: 'My Tasks', icon: ListChecks },
      { id: 'calendar', label: 'Calendar', icon: CalendarDays },
      { id: 'files', label: 'Files', icon: Paperclip },
      { id: 'reports', label: 'Reports', icon: BarChart3 },
      { id: 'ideas', label: 'Ideas & Improvements', icon: Lightbulb, phase: '0.7.0' },
      { id: 'activity', label: 'Activity', icon: Activity },
    ],
  },
  {
    title: 'Organization',
    items: [
      { id: 'members', label: 'Members', icon: Users },
      { id: 'finance', label: 'Finances', icon: Wallet, managers: true },
      { id: 'docs', label: 'Documentation', icon: BookOpen, phase: '0.7.0' },
      { id: 'settings', label: 'Settings', icon: Settings },
      { id: 'infra', label: 'Infrastructure', icon: Server },
    ],
  },
]

export const soon: Record<string, string> = {
  ideas: 'Sugestões e melhorias da equipe, com comentários e conversão em tarefa.',
  docs: 'Documentos, notas técnicas e especificações por projeto.',
}

// Aplicativos da conta ShardCloud na data do snapshot.
export const services: { name: string; runtime: string; ram: string; state: string; tone: Tone }[] = [
  { name: 'Axolotl BR (site)', runtime: 'Node 24', ram: '512 MB', state: 'rodando', tone: 'success' },
  { name: 'ALT (bot)', runtime: 'Python 3.13', ram: '512 MB', state: 'rodando', tone: 'success' },
  { name: 'API', runtime: 'Python 3.13', ram: '512 MB', state: 'parado', tone: 'neutral' },
]
