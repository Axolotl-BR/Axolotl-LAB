import { useEffect, useState } from 'react'
import { Button, Checkbox, IconButton, Input, useToast } from 'prism'
import { Plus, X } from 'lucide-react'
import { api, useApi, type Todo } from '../lib/api'

// Lista pessoal: anotar rápido, marcar e apagar. Só o dono vê (o servidor filtra por quem está logado).
// `compact` (Overview): só os abertos, sem a limpeza dos feitos.
export function TodoList({ compact = false }: { compact?: boolean }) {
  const { data, error, reload } = useApi<Todo[]>('/api/todos')
  const toast = useToast()
  const [items, setItems] = useState<Todo[] | null>(null) // espelho local: o clique responde na hora
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (data) setItems(data)
  }, [data])

  async function run(change: (list: Todo[]) => Todo[], call: () => Promise<unknown>) {
    setItems((list) => (list ? change(list) : list))
    try {
      await call()
    } catch (e) {
      toast.show({ title: 'Não foi possível salvar', description: (e as Error).message, tone: 'danger' })
    }
    reload()
  }

  async function add(e: React.FormEvent) {
    e.preventDefault()
    if (!title.trim() || busy) return
    setBusy(true)
    try {
      const t = await api<Todo>('/api/todos', { method: 'POST', body: { title } })
      setItems((list) => [...(list ?? []).filter((x) => !x.done), t, ...(list ?? []).filter((x) => x.done)])
      setTitle('')
    } catch (err) {
      toast.show({ title: 'Não foi possível anotar', description: (err as Error).message, tone: 'danger' })
    }
    setBusy(false)
  }

  const toggle = (t: Todo, done: boolean) =>
    run((list) => list.map((x) => (x.id === t.id ? { ...x, done } : x)), () => api(`/api/todos/${t.id}`, { method: 'PATCH', body: { done } }))
  const remove = (t: Todo) => run((list) => list.filter((x) => x.id !== t.id), () => api(`/api/todos/${t.id}`, { method: 'DELETE' }))
  const clearDone = () => run((list) => list.filter((x) => !x.done), () => api('/api/todos/done', { method: 'DELETE' }))

  const list = items ?? []
  const shown = compact ? list.filter((t) => !t.done) : list
  const doneCount = list.filter((t) => t.done).length

  return (
    <div className="lab-todo">
      <form className="lab-todo-add" onSubmit={add}>
        <Input label="Novo afazer" hideLabel placeholder="Anotar um afazer" value={title} onChange={setTitle} />
        <IconButton label="Adicionar à lista" icon={Plus} type="submit" variant="outline" disabled={busy || !title.trim()} />
      </form>
      {error && !items ? (
        <p className="lab-note" role="alert">
          {error}
        </p>
      ) : items && shown.length === 0 ? (
        <p className="lab-hint">{list.length ? 'Tudo feito por aqui.' : 'Sua lista está vazia. Só você vê o que anotar aqui.'}</p>
      ) : (
        <ul className="lab-todo-list" aria-label="Minha lista">
          {shown.map((t) => (
            <li key={t.id} className={t.done ? 'is-done' : ''}>
              <Checkbox label={t.title} checked={t.done} onChange={(on) => toggle(t, on)} />
              <IconButton label={`Apagar "${t.title}"`} icon={X} size="sm" variant="ghost" onClick={() => remove(t)} />
            </li>
          ))}
        </ul>
      )}
      {!compact && doneCount > 0 ? (
        <div>
          <Button label={`Limpar ${doneCount === 1 ? '1 feito' : `${doneCount} feitos`}`} variant="ghost" size="sm" onClick={clearDone} />
        </div>
      ) : null}
    </div>
  )
}
