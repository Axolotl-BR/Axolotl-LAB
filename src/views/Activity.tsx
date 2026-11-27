import { useEffect, useState } from 'react'
import { Button, Select } from 'prism'
import {
  Archive,
  CirclePause,
  CirclePlay,
  Link2,
  Rocket,
  Server,
  ServerCrash,
  ServerOff,
  Tag,
  ArrowRightLeft,
  CalendarDays,
  CheckCircle2,
  FolderPlus,
  KeyRound,
  LogIn,
  Paperclip,
  Pencil,
  Plus,
  ShieldAlert,
  Trash2,
  UserCog,
  UserPlus,
  Wallet,
  type LucideIcon,
} from 'lucide-react'
import { ROLE_LABEL, STATUS, TASK_STATUS } from '../data/lab'
import { api, ago, fmtDate, fmtDuration, fmtMoney, useApi, type Activity as Row, type Person, type Project } from '../lib/api'
import type { Me } from '../lib/auth'

const FIELD: Record<string, string> = {
  name: 'nome', title: 'título', description: 'descrição', due_date: 'prazo', priority: 'prioridade', status: 'status',
  owner_id: 'responsável', member_ids: 'colaboradores', tech: 'tecnologias', repo_url: 'repositório', icon: 'ícone',
  color: 'cor', category: 'categoria',
}
const label = (m: Record<string, { label: string }>, k: unknown) => m[String(k)]?.label ?? String(k)
const role = (r: unknown) => ROLE_LABEL[String(r)] ?? String(r)
const fields = (d: Row['detail']) => ((d.fields as string[] | undefined) ?? []).map((f) => FIELD[f] ?? f).join(', ')

// Uma frase por registro: quem (em destaque), o que e sobre o quê. O servidor guarda o fato; o texto nasce aqui.
function describe(a: Row): { icon: LucideIcon; who: string | null; text: string; what?: string } {
  const who = a.actor?.name ?? null
  const d = a.detail
  const s = a.subject
  switch (a.action) {
    case 'project.created': return { icon: FolderPlus, who, text: 'criou o projeto', what: s }
    case 'project.archived': return { icon: Archive, who, text: 'arquivou', what: s }
    case 'project.restored': return { icon: Archive, who, text: 'restaurou', what: s }
    case 'project.updated': {
      const st = d.status as [string, string] | undefined
      return st
        ? { icon: ArrowRightLeft, who, text: `mudou o status para ${label(STATUS, st[1])} em`, what: s }
        : { icon: Pencil, who, text: `editou ${fields(d)} de`, what: s }
    }
    case 'task.created': return { icon: Plus, who, text: 'criou a tarefa', what: s }
    case 'task.status':
      return d.to === 'DONE'
        ? { icon: CheckCircle2, who, text: 'concluiu', what: s }
        : { icon: ArrowRightLeft, who, text: `moveu para ${label(TASK_STATUS, d.to)}`, what: s }
    case 'task.assigned':
      return { icon: UserCog, who, text: d.to ? `passou para ${d.to}` : 'tirou o responsável de', what: s }
    case 'task.updated': return { icon: Pencil, who, text: `editou ${fields(d)} de`, what: s }
    case 'task.deleted': return { icon: Trash2, who, text: 'apagou a tarefa', what: s }
    case 'file.uploaded': return { icon: Paperclip, who, text: 'enviou', what: s }
    case 'file.deleted': return { icon: Trash2, who, text: 'apagou o arquivo', what: s }
    case 'calendar.created': return { icon: CalendarDays, who, text: `marcou ${fmtDate(String(d.date))}:`, what: s }
    case 'calendar.deleted': return { icon: CalendarDays, who, text: 'tirou do calendário', what: s }
    case 'team.joined': return { icon: UserPlus, who: s, text: `entrou no Lab como ${role(d.role)}` }
    case 'team.renamed': return { icon: UserCog, who: String(d.from ?? ''), text: 'agora se chama', what: s }
    case 'finance.created':
      return { icon: Wallet, who, text: `lançou ${d.kind === 'IN' ? 'entrada' : 'saída'} de ${fmtMoney(Number(d.amount_cents))}:`, what: s }
    case 'finance.deleted': return { icon: Wallet, who, text: 'apagou o lançamento', what: s }
    case 'auth.login': return { icon: LogIn, who, text: `entrou pelo ${d.method === 'discord' ? 'Discord' : 'Lab ID'}` }
    case 'auth.login_failed':
      return s
        ? { icon: ShieldAlert, who: null, text: 'Senha errada na conta de', what: s }
        : { icon: ShieldAlert, who: null, text: 'Tentativa de login com um e-mail que não existe' }
    case 'auth.denied': return { icon: ShieldAlert, who: null, text: 'Login negado pelo Discord:', what: s }
    case 'auth.password_changed': return { icon: KeyRound, who, text: d.created ? 'criou o próprio Lab ID' : 'trocou a senha' }
    case 'auth.password_reset': return { icon: KeyRound, who, text: 'definiu uma senha nova pelo link' }
    case 'access.role':
      return { icon: UserCog, who, text: `mudou o papel para ${role(d.to)} de`, what: s }
    case 'access.deactivated': return { icon: ShieldAlert, who, text: 'desativou', what: s }
    case 'access.reactivated': return { icon: UserCog, who, text: 'reativou', what: s }
    case 'access.reset_link': return { icon: KeyRound, who, text: 'gerou um link de senha para', what: s }
    case 'access.invite_created': return { icon: UserPlus, who, text: `gerou um convite de ${role(d.role)} para`, what: s || 'qualquer e-mail' }
    case 'access.invite_revoked': return { icon: Trash2, who, text: 'revogou o convite de', what: s || 'qualquer e-mail' }
    case 'infra.down': return { icon: ServerCrash, who: s, text: `caiu${d.cause ? `: ${d.cause}` : ''}` }
    case 'infra.up':
      return { icon: Server, who: s, text: typeof d.down_s === 'number' ? `voltou ao ar depois de ${fmtDuration(d.down_s)}` : 'voltou ao ar' }
    case 'infra.added': return { icon: Server, who, text: 'passou a monitorar', what: s }
    case 'infra.removed': return { icon: ServerOff, who, text: 'parou de monitorar', what: s }
    case 'infra.paused': return { icon: CirclePause, who, text: 'pausou o monitor de', what: s }
    case 'infra.resumed': return { icon: CirclePlay, who, text: 'retomou o monitor de', what: s }
    case 'infra.token': return { icon: Link2, who, text: 'gerou um link de heartbeat novo para', what: s }
    case 'release.created': return { icon: Tag, who, text: 'publicou a release', what: s }
    case 'release.deployed':
      // sem ator = veio da automação (/hooks/deploy): "Deploy automático de ALT Bot v2.0 em produção"
      return { icon: Rocket, who: who ?? 'Deploy automático', text: who ? 'fez deploy de' : 'de', what: `${s}${d.environment ? ` em ${d.environment}` : ''}` }
    case 'release.deleted': return { icon: Trash2, who, text: 'apagou a release', what: s }
    case 'community.mod': {
      const verb = { ban: 'baniu', unban: 'tirou o ban de', kick: 'expulsou', timeout: 'deu castigo (timeout) em' }[String(d.action)] ?? String(d.action)
      return { icon: ShieldAlert, who: d.moderator ? String(d.moderator) : 'A moderação', text: verb, what: `${s}${d.reason ? `: ${d.reason}` : ''}` }
    }
    case 'community.alert': return { icon: ShieldAlert, who: 'ALT', text: d.level === 'error' ? 'avisou um erro:' : 'avisou:', what: s }
    default: return { icon: Pencil, who, text: a.action, what: s }
  }
}

const day = (iso: string) => new Date(iso).toLocaleDateString('sv')
function dayLabel(key: string) {
  const today = new Date()
  const yesterday = new Date(today.getTime() - 86400000)
  if (key === today.toLocaleDateString('sv')) return 'Hoje'
  if (key === yesterday.toLocaleDateString('sv')) return 'Ontem'
  const s = new Date(`${key}T00:00:00`).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })
  return s.charAt(0).toUpperCase() + s.slice(1)
}

const PAGE = 40

// Linha do tempo: o histórico inteiro (Activity) ou o de um projeto. Paginada por cursor (id do último).
// `paged` false (Command Center): só a primeira página, sem "Carregar mais".
export function Timeline({
  project,
  group = '',
  actor = '',
  size = PAGE,
  paged = true,
}: {
  project?: string
  group?: string
  actor?: string
  size?: number
  paged?: boolean
}) {
  const [rows, setRows] = useState<Row[]>([])
  const [state, setState] = useState<{ loading: boolean; error: string | null; more: boolean }>({ loading: true, error: null, more: false })

  async function load(before?: number) {
    setState((s) => ({ ...s, loading: true, error: null }))
    const q = new URLSearchParams({ limit: String(size) })
    if (project) q.set('project', project)
    if (group) q.set('group', group)
    if (actor) q.set('actor', actor)
    if (before) q.set('before', String(before))
    try {
      const page = await api<Row[]>(`/api/activity?${q}`)
      setRows((r) => (before ? [...r, ...page] : page))
      setState({ loading: false, error: null, more: paged && page.length === size })
    } catch (e) {
      setState({ loading: false, error: (e as Error).message, more: false })
    }
  }

  useEffect(() => {
    setRows([])
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project, group, actor])

  if (state.error && rows.length === 0)
    return (
      <p className="lab-note" role="alert">
        {state.error}
      </p>
    )
  if (!state.loading && rows.length === 0)
    return <p className="lab-hint">Nada registrado ainda. Cada mudança em projetos, tarefas, arquivos e datas aparece aqui com quem fez e quando.</p>

  const days: [string, Row[]][] = []
  for (const r of rows) {
    const k = day(r.at)
    const last = days[days.length - 1]
    if (last?.[0] === k) last[1].push(r)
    else days.push([k, [r]])
  }
  return (
    <div className="lab-timeline">
      {days.map(([k, list]) => (
        <section key={k} aria-label={dayLabel(k)}>
          <h3 className="lab-timeline-day">{dayLabel(k)}</h3>
          <ol className="lab-timeline-list">
            {list.map((a) => {
              const t = describe(a)
              return (
                <li key={a.id} className="lab-timeline-row">
                  <span className="lab-timeline-icon" aria-hidden="true">
                    <t.icon size={16} strokeWidth={1.75} />
                  </span>
                  <span className="lab-line-main">
                    <span className="lab-timeline-text">
                      {t.who ? <strong>{t.who} </strong> : null}
                      {t.text}
                      {t.what ? <em> {t.what}</em> : null}
                    </span>
                    <span className="lab-hint lab-small">
                      {a.project && !project ? (
                        <>
                          <a href={`#/p/${a.project.slug}`} className="lab-timeline-proj">
                            {a.project.name}
                          </a>
                          {' · '}
                        </>
                      ) : null}
                      <time dateTime={a.at} title={new Date(a.at).toLocaleString('pt-BR')}>
                        {ago(a.at)}
                      </time>
                      {a.ip ? <span className="mono"> · {a.ip}</span> : null}
                    </span>
                  </span>
                </li>
              )
            })}
          </ol>
        </section>
      ))}
      {state.loading ? (
        <p className="lab-hint" role="status">
          Carregando…
        </p>
      ) : state.more ? (
        <div>
          <Button label="Carregar mais" variant="outline" size="sm" onClick={() => load(rows[rows.length - 1]?.id)} />
        </div>
      ) : null}
    </div>
  )
}

const GROUPS = [
  { id: '', label: 'Tudo' },
  { id: 'work', label: 'Projetos e tarefas' },
  { id: 'ops', label: 'Operação' },
  { id: 'community', label: 'Comunidade', managers: true },
  { id: 'finance', label: 'Finanças', managers: true },
  { id: 'access', label: 'Acesso e segurança', admin: true },
]

// Activity Center: o que aconteceu no ecossistema, de gente e do próprio Lab (quedas, deploys automáticos).
// Cada papel vê o que lhe cabe: o filtro de visibilidade é do servidor; estes filtros só recortam.
export function Activity({ me }: { me: Me }) {
  const [group, setGroup] = useState('')
  const [actor, setActor] = useState('')
  const [project, setProject] = useState('')
  const people = useApi<Person[]>('/api/members').data ?? []
  const projects = useApi<Project[]>('/api/projects').data ?? []
  const canManage = me.role === 'ADMIN' || me.role === 'MANAGER'
  const groups = GROUPS.filter((g) => (!g.managers || canManage) && (!g.admin || me.role === 'ADMIN'))
  return (
    <div className="lab-stack">
      <div className="lab-activity-filters">
        <div className="lab-seg" role="radiogroup" aria-label="Tipo de evento">
          {groups.map((g) => (
            <button key={g.id} type="button" role="radio" aria-checked={group === g.id} className={group === g.id ? 'is-on' : ''} onClick={() => setGroup(g.id)}>
              {g.label}
            </button>
          ))}
        </div>
        <Select
          label="Quem"
          hideLabel
          variant="compact"
          value={actor}
          onChange={setActor}
          options={[{ id: '', label: 'Todas as pessoas' }, { id: 'system', label: 'O próprio Lab (automático)' }, ...people.map((p) => ({ id: String(p.id), label: p.name }))]}
        />
        <Select
          label="Projeto"
          hideLabel
          variant="compact"
          value={project}
          onChange={setProject}
          options={[{ id: '', label: 'Todos os projetos' }, ...projects.map((p) => ({ id: p.slug, label: p.name }))]}
        />
      </div>
      <Timeline group={group} actor={actor} project={project || undefined} />
    </div>
  )
}
