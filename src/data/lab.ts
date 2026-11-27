// ─────────────────────────────────────────────
// AXOLOTL LAB — constantes do front (rótulos, cores, ícones e a navegação).
// Tudo que é número ou status vem do backend: projetos, tarefas, serviços (monitor), histórico.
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
  UsersRound,
  Wallet,
  Wrench,
  type LucideIcon,
} from 'lucide-react'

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
  | 'community'
  | 'site'

// `phase`: versão do roadmap em que a tela fica pronta. Sem phase = já existe.
// `managers`: só ADMIN e MANAGER veem (o servidor também recusa os outros).
export const navGroups: { title: string; items: { id: ViewId; label: string; icon: LucideIcon; phase?: string; managers?: boolean }[] }[] = [
  {
    title: 'Operação',
    items: [
      { id: 'overview', label: 'Command Center', icon: LayoutDashboard },
      { id: 'infra', label: 'Infrastructure', icon: Server },
      { id: 'community', label: 'Comunidade', icon: UsersRound },
      { id: 'site', label: 'Site', icon: Globe },
      { id: 'activity', label: 'Activity', icon: Activity },
    ],
  },
  {
    title: 'Workspace',
    items: [
      { id: 'projects', label: 'All Projects', icon: FolderKanban },
      { id: 'tasks', label: 'My Tasks', icon: ListChecks },
      { id: 'calendar', label: 'Calendar', icon: CalendarDays },
      { id: 'files', label: 'Files', icon: Paperclip },
      { id: 'reports', label: 'Reports', icon: BarChart3 },
      { id: 'ideas', label: 'Ideas & Improvements', icon: Lightbulb, phase: '0.7.0' },
    ],
  },
  {
    title: 'Organization',
    items: [
      { id: 'members', label: 'Members', icon: Users },
      { id: 'finance', label: 'Finances', icon: Wallet, managers: true },
      { id: 'docs', label: 'Documentation', icon: BookOpen, phase: '0.7.0' },
      { id: 'settings', label: 'Settings', icon: Settings },
    ],
  },
]

export const soon: Record<string, string> = {
  ideas: 'Sugestões e melhorias da equipe, com comentários e conversão em tarefa.',
  docs: 'Documentos, notas técnicas e especificações por projeto.',
}

// status do monitor: rótulo e tom (o ponto colorido é a assinatura do Lab: verde no ar, vermelho fora)
export const MONITOR: Record<string, { label: string; tone: Tone }> = {
  UP: { label: 'No ar', tone: 'success' },
  DOWN: { label: 'Fora do ar', tone: 'danger' },
  UNKNOWN: { label: 'Sem dados ainda', tone: 'neutral' },
  PAUSED: { label: 'Pausado', tone: 'neutral' },
}
