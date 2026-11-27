import { useCallback, useEffect, useState } from 'react'

export type Person = { id: number; name: string; avatar: string | null; discord_id: string | null; role?: string }
export type Project = {
  id: number
  slug: string
  name: string
  description: string
  icon: string
  color: string
  category: string
  status: string
  priority: string
  owner: Person | null
  members: Person[]
  tech: string[]
  repo_url: string | null
  due_date: string | null
  created_at: string
  updated_at: string
}
export type ProjectInput = Omit<Project, 'id' | 'slug' | 'owner' | 'members' | 'created_at' | 'updated_at'> & {
  owner_id: number | null
  member_ids: number[]
}
export type Task = {
  id: number
  title: string
  description: string
  status: string
  priority: string
  assignee: Person | null
  created_by: Person | null
  due_date: string | null
  completed_at: string | null
  project: Pick<Project, 'slug' | 'name' | 'icon' | 'color'>
  created_at: string
  updated_at: string
}
export type TaskInput = Pick<Task, 'title' | 'description' | 'status' | 'priority' | 'due_date'> & { assignee_id: number | null }
export type ProjectBrief = Pick<Project, 'slug' | 'name' | 'icon' | 'color'>
export type MonitorStatus = 'UP' | 'DOWN' | 'UNKNOWN' | 'PAUSED'
export type Monitor = {
  id: number
  name: string
  kind: 'HTTP' | 'HEARTBEAT'
  url: string | null
  interval_s: number
  project: ProjectBrief | null
  paused: boolean
  status: MonitorStatus
  last_check_at: string | null
  last_ok_at: string | null
  last_latency_ms: number | null
  last_error: string
  uptime: { '24h': number | null; '7d': number | null; '30d': number | null }
  bars: (number | null)[]
  incident: { started_at: string; cause: string } | null
  heartbeat_url?: string
}
export type InfraSummary = { total: number; up: number; down: number; unknown: number; paused: number }
export type Incident = {
  id: number
  monitor: string
  project: ProjectBrief | null
  cause: string
  started_at: string
  ended_at: string | null
  duration_s: number
}
export type InfraData = { monitors: Monitor[]; summary: InfraSummary; incidents: Incident[] }
export type Release = {
  id: number
  kind: 'RELEASE' | 'DEPLOY'
  version: string
  title: string
  notes: string
  environment: string
  at: string
  source: 'manual' | 'api'
  created_by: Person | null
  project: ProjectBrief
}
export type Moves = { joins: number; leaves: number; net: number }
export type CommunitySummary = { members: number | null; updated_at: string | null; today: Moves; week: Moves; month: Moves }
export type CommunityData = CommunitySummary & {
  days: { day: string; members: number | null; joins: number; leaves: number }[]
  mod: Activity[] | null
}
export type SiteTotals = { pageviews: number; sessions: number; discord_clicks: number }
export type SiteData = {
  updated_at: string | null
  online: number | null
  today: SiteTotals
  week: SiteTotals
  month: SiteTotals
  conversion: number | null
  devices: { mobile: number; desktop: number }
  days: (SiteTotals & { day: string })[]
  pages: { path: string; views: number }[]
  sources: { source: string; campaign: string; sessions: number }[]
}
export type Overview = {
  projects: Record<string, number>
  overdue: number
  infra: { monitors: Monitor[]; summary: InfraSummary }
  community: CommunitySummary
  attention: { late_tasks: Task[]; late_total: number; urgent: Task[]; late_projects: Project[] }
  releases: Release[]
  shipped_7d: number
  recent: (Project & { tasks: { total: number; done: number }; open: string[] })[]
  due_tasks: Task[]
  mine: { total: number; tasks: Task[] }
}
export type Activity = {
  id: number
  at: string
  action: string
  actor: Person | null
  project: ProjectBrief | null
  subject: string
  detail: Record<string, unknown>
  ip: string | null
}
export type Todo = { id: number; title: string; done: boolean; done_at: string | null; created_at: string }
export type CalendarItem =
  | { kind: 'task' | 'project'; id: number; date: string; title: string; status: string; priority: string; project: ProjectBrief }
  | { kind: 'event'; id: number; date: string; title: string; created_by: Person | null }
  | { kind: 'holiday'; id: number; date: string; title: string; national: boolean }

// slug do projeto é sempre [a-z0-9-] (o servidor gera); qualquer outra coisa vinda da URL é recusada antes de virar caminho de API
export const SLUG = /^[a-z0-9-]{1,60}$/

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message)
  }
}

// o detalhe do FastAPI vem como texto (nossos erros) ou lista (422 de validação)
function detail(body: unknown): string {
  const d = (body as { detail?: unknown } | null)?.detail
  if (typeof d === 'string') return d
  if (Array.isArray(d)) return d.map((e) => (e as { msg?: string }).msg ?? '').filter(Boolean).join('; ')
  return 'Algo deu errado.'
}

export async function api<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const res = await fetch(path, {
    method: init?.method ?? 'GET',
    headers: init?.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
  })
  const body = res.status === 204 ? null : await res.json().catch(() => null)
  // sessão expirou: volta para a tela de login (em /auth/* o 401 é senha errada, não sessão)
  if (res.status === 401 && path.startsWith('/api/')) window.location.reload()
  if (!res.ok) throw new ApiError(res.status, detail(body))
  return body as T
}

export type Remote<T> = { data: T | null; error: string | null; loading: boolean; reload: () => void }

export function useApi<T>(path: string): Remote<T> {
  const [state, setState] = useState<{ data: T | null; error: string | null; loading: boolean }>({
    data: null,
    error: null,
    loading: true,
  })
  const [tick, setTick] = useState(0)
  useEffect(() => {
    let alive = true
    setState((s) => ({ ...s, loading: true, error: null }))
    api<T>(path)
      .then((data) => alive && setState({ data, error: null, loading: false }))
      .catch((e: Error) => alive && setState({ data: null, error: e.message, loading: false }))
    return () => {
      alive = false
    }
  }, [path, tick])
  const reload = useCallback(() => setTick((t) => t + 1), [])
  return { ...state, reload }
}

const rtf = new Intl.RelativeTimeFormat('pt-BR', { numeric: 'auto' })
export function ago(iso: string) {
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000)
  if (min < 1) return 'agora'
  if (min < 60) return rtf.format(-min, 'minute')
  if (min < 60 * 24) return rtf.format(-Math.round(min / 60), 'hour')
  if (min < 60 * 24 * 30) return rtf.format(-Math.round(min / 1440), 'day')
  return fmtDate(iso)
}

// "há 12 min", "2 h 5 min", "3 dias": duração legível para incidentes e quedas
export function fmtDuration(seconds: number) {
  const m = Math.max(0, Math.round(seconds / 60))
  if (m < 1) return 'menos de 1 min'
  if (m < 60) return `${m} min`
  const h = Math.floor(m / 60)
  if (h < 48) return m % 60 ? `${h} h ${m % 60} min` : `${h} h`
  return `${Math.round(h / 24)} dias`
}
export const fmtPct = (n: number | null) => (n === null ? '—' : `${n.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`)

export const fmtDate = (iso: string | null) =>
  iso ? new Date(iso.length === 10 ? `${iso}T00:00:00` : iso).toLocaleDateString('pt-BR') : '—'

export const fmtBytes = (n: number) =>
  n < 1024 ? `${n} B` : n < 1024 ** 2 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 ** 2).toFixed(1)} MB`

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
export const fmtMoney = (cents: number) => brl.format(cents / 100)

export const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
export const fmtMonth = (key: string) =>
  new Date(`${key}-01T00:00:00`).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })
export const shiftMonth = (key: string, delta: number) => {
  const [y, m] = key.split('-').map(Number)
  return monthKey(new Date(y, m - 1 + delta, 1))
}
