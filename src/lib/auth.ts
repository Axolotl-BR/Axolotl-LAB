import { useCallback, useEffect, useState } from 'react'

export type Me = {
  id: number
  discord_id: string | null
  name: string
  avatar: string | null
  role: 'ADMIN' | 'MANAGER' | 'MEMBER'
  email: string | null
  has_lab_id: boolean
}
export type AuthState = { status: 'loading' } | { status: 'anon' } | { status: 'user'; me: Me }

// Sessão = cookie httpOnly do backend (Lab ID ou Discord). O front só pergunta "quem sou eu?" em /api/me.
export function useAuth(): { auth: AuthState; logout: () => Promise<void> } {
  const [auth, setAuth] = useState<AuthState>({ status: 'loading' })

  useEffect(() => {
    let alive = true
    fetch('/api/me')
      .then((r) => (r.ok ? (r.json() as Promise<Me>) : null))
      .then((me) => alive && setAuth(me ? { status: 'user', me } : { status: 'anon' }))
      .catch(() => alive && setAuth({ status: 'anon' }))
    return () => {
      alive = false
    }
  }, [])

  const logout = useCallback(async () => {
    await fetch('/auth/logout', { method: 'POST' }).catch(() => {})
    setAuth({ status: 'anon' })
  }, [])

  return { auth, logout }
}

export function avatarUrl(me: Me): string | null {
  return me.avatar && me.discord_id ? `https://cdn.discordapp.com/avatars/${me.discord_id}/${me.avatar}.png?size=64` : null
}
