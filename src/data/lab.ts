// ─────────────────────────────────────────────
// AXOLOTL LAB — fonte única de dados da v0.
// Tudo aqui é SNAPSHOT MANUAL de 2026-11-15, verificado à mão: não é monitoramento ao vivo.
// Dado vivo (ALT, ShardCloud, Discord) entra nas etapas Core/Infrastructure do ROADMAP.
// Nunca inventar número ou status: se não foi verificado, não entra.
// ─────────────────────────────────────────────

export const SNAPSHOT_DATE = '15/11/2026'

export type ViewId = 'overview' | 'projects' | 'infra' | 'community' | 'alt' | 'website'
export type Phase = 'mvp' | 'futuro'

export const nav: { id: ViewId; label: string; phase: Phase }[] = [
  { id: 'overview', label: 'Overview', phase: 'mvp' },
  { id: 'projects', label: 'Projects', phase: 'mvp' },
  { id: 'infra', label: 'Infrastructure', phase: 'mvp' },
  { id: 'community', label: 'Community', phase: 'futuro' },
  { id: 'alt', label: 'ALT Bot', phase: 'futuro' },
  { id: 'website', label: 'Website', phase: 'futuro' },
]

export const soon: Record<'community' | 'alt' | 'website', string> = {
  community: 'Informações e métricas da comunidade. Depende do ALT como fonte de dados.',
  alt: 'Integração com o bot: informações e operações.',
  website: 'Acompanhamento e gerenciamento do site.',
}

export type Tone = 'success' | 'warning' | 'neutral' | 'brand'

export const projects: {
  name: string
  kind: string
  stack: string
  state: string
  tone: Tone
  note: string
}[] = [
  {
    name: 'ALT Bot',
    kind: 'Discord bot',
    stack: 'Python · discord.py · SQLite',
    state: 'rodando',
    tone: 'success',
    note: 'Versão 3.0.5 (último commit versionado do repositório).',
  },
  {
    name: 'Axolotl SMP',
    kind: 'Minecraft',
    stack: 'Servidor Minecraft',
    state: 'em desenvolvimento',
    tone: 'warning',
    note: 'Ainda não abriu. Quando abrir, o IP sai no Discord.',
  },
  {
    name: 'Site Axolotl BR',
    kind: 'Web',
    stack: 'React · TypeScript · Vite · Prism',
    state: 'no ar',
    tone: 'success',
    note: 'Versão 0.3.2, hospedado na ShardCloud.',
  },
  {
    name: 'Prism',
    kind: 'Design system',
    stack: 'React · TypeScript',
    state: 'ativo',
    tone: 'brand',
    note: 'Versão 1.1.0, consumido pelo site e por este Lab.',
  },
  {
    name: 'Axolotl Lab',
    kind: 'Plataforma interna',
    stack: 'React · TypeScript · Vite · Prism',
    state: 'em construção',
    tone: 'warning',
    note: 'Fase Foundation: só a casca, sem backend nem login.',
  },
]

// Aplicativos da conta ShardCloud na data do snapshot.
export const services: {
  name: string
  runtime: string
  ram: string
  state: string
  tone: Tone
}[] = [
  { name: 'Axolotl BR (site)', runtime: 'Node 24', ram: '512 MB', state: 'rodando', tone: 'success' },
  { name: 'ALT (bot)', runtime: 'Python 3.13', ram: '512 MB', state: 'rodando', tone: 'success' },
  { name: 'API', runtime: 'Python 3.13', ram: '512 MB', state: 'parado', tone: 'neutral' },
]

export const roadmap: { name: string; desc: string }[] = [
  { name: 'Foundation', desc: 'estrutura, arquitetura e autenticação' },
  { name: 'Core', desc: 'dashboard e overview' },
  { name: 'Projects', desc: 'gerenciamento de projetos' },
  { name: 'Infrastructure', desc: 'monitoramento' },
  { name: 'Integrations', desc: 'ALT Bot e website' },
  { name: 'Polish', desc: 'experiência, segurança e melhorias' },
]

export const CURRENT_PHASE = 0 // índice em `roadmap`
