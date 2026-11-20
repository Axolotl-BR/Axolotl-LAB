import { useRef, useState } from 'react'
import { Button, Select, useToast } from 'prism'
import { Download, FileText, Image as ImageIcon, Trash2, Upload } from 'lucide-react'
import { Async, PersonChip } from './ui'
import { fmtBytes, fmtDate, useApi, type Person, type Project } from '../lib/api'

type LabFile = {
  id: number
  name: string
  size: number
  mime: string
  uploaded_by: Person | null
  project: Pick<Project, 'slug' | 'name' | 'color' | 'icon'> | null
  previewable: boolean
  created_at: string
}
type Listing = { files: LabFile[]; used: number; quota: number; max_file: number }
type Sending = { name: string; progress: number }

// XHR (e não fetch) só para ter a barra de progresso do envio.
function send(file: File, project: string, onProgress: (p: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    const q = new URLSearchParams({ name: file.name, ...(project ? { project } : {}) })
    xhr.open('PUT', `/api/files?${q}`)
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream')
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total)
    xhr.onload = () => {
      if (xhr.status < 300) return resolve()
      let msg = 'Falha no envio.'
      try {
        msg = JSON.parse(xhr.responseText).detail ?? msg
      } catch {
        /* resposta sem JSON */
      }
      reject(new Error(typeof msg === 'string' ? msg : 'Falha no envio.'))
    }
    xhr.onerror = () => reject(new Error('Sem conexão com o servidor.'))
    xhr.send(file)
  })
}

export function FileBox({ project, meId, canManage }: { project?: string; meId: number; canManage: boolean }) {
  const [filter, setFilter] = useState('')
  const scope = project ?? filter
  const { data, error, loading, reload } = useApi<Listing>(`/api/files${scope ? `?project=${scope}` : ''}`)
  const projects = useApi<Project[]>('/api/projects').data ?? []
  const toast = useToast()
  const input = useRef<HTMLInputElement>(null)
  const [sending, setSending] = useState<Sending[]>([])
  const [over, setOver] = useState(false)
  const [confirm, setConfirm] = useState<number | null>(null)

  async function upload(list: FileList | null) {
    if (!list?.length) return
    for (const file of Array.from(list)) {
      if (data && file.size > data.max_file) {
        toast.show({ title: `${file.name} é grande demais`, description: `Limite de ${fmtBytes(data.max_file)} por arquivo.`, tone: 'danger' })
        continue
      }
      setSending((s) => [...s, { name: file.name, progress: 0 }])
      try {
        await send(file, scope, (p) => setSending((s) => s.map((x) => (x.name === file.name ? { ...x, progress: p } : x))))
        toast.show({ title: 'Arquivo enviado', description: file.name, tone: 'success' })
      } catch (e) {
        toast.show({ title: `${file.name} não foi enviado`, description: (e as Error).message, tone: 'danger' })
      }
      setSending((s) => s.filter((x) => x.name !== file.name))
      reload()
    }
    if (input.current) input.current.value = ''
  }

  async function remove(f: LabFile) {
    const res = await fetch(`/api/files/${f.id}`, { method: 'DELETE' })
    setConfirm(null)
    if (res.ok) toast.show({ title: 'Arquivo apagado', description: f.name, tone: 'success' })
    else toast.show({ title: 'Não foi possível apagar', tone: 'danger' })
    reload()
  }

  return (
    <section className="lab-files" aria-label="Arquivos">
      <div
        className={`lab-drop ${over ? 'is-over' : ''}`}
        onDragOver={(e) => (e.preventDefault(), setOver(true))}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault()
          setOver(false)
          upload(e.dataTransfer.files)
        }}
      >
        <Upload size={22} aria-hidden="true" />
        <p>
          Arraste arquivos para cá ou{' '}
          <button type="button" className="lab-textbtn lab-accent" onClick={() => input.current?.click()}>
            escolha no computador
          </button>
        </p>
        <span className="lab-hint">
          Até {data ? fmtBytes(data.max_file) : '15 MB'} por arquivo
          {data ? ` · ${fmtBytes(data.used)} de ${fmtBytes(data.quota)} usados` : ''}
        </span>
        {data ? (
          <span className="lab-bar lab-quota" aria-hidden="true">
            <i style={{ width: `${Math.min(100, (data.used / data.quota) * 100)}%` }} />
          </span>
        ) : null}
        <input ref={input} type="file" multiple hidden onChange={(e) => upload(e.target.files)} />
      </div>

      {sending.map((s) => (
        <div key={s.name} className="lab-sending lab-enter" role="status">
          <span className="lab-clip">{s.name}</span>
          <span className="lab-bar" aria-hidden="true">
            <i className="is-live" style={{ width: `${Math.round(s.progress * 100)}%` }} />
          </span>
          <span className="mono lab-hint">{Math.round(s.progress * 100)}%</span>
        </div>
      ))}

      {project ? null : (
        <div className="lab-toolbar lab-toolbar-1">
          <Select
            label="Projeto"
            hideLabel
            variant="compact"
            value={filter}
            onChange={setFilter}
            options={[{ id: '', label: 'Todos os arquivos' }, ...projects.map((p) => ({ id: p.slug, label: p.name }))]}
          />
        </div>
      )}

      <Async loading={loading && !data} error={error} onRetry={reload}>
        {data && data.files.length === 0 ? (
          <p className="lab-hint">Nenhum arquivo {scope ? 'neste projeto' : 'ainda'}.</p>
        ) : (
          <ul className="lab-filelist lab-stagger">
            {data?.files.map((f) => (
              <li key={f.id} className="lab-card lab-file">
                {f.previewable ? (
                  <img className="lab-thumb" src={`/api/files/${f.id}/download?inline=1`} alt="" loading="lazy" />
                ) : (
                  <span className="lab-thumb lab-thumb-icon" aria-hidden="true">
                    {f.mime.startsWith('image/') ? <ImageIcon size={20} /> : <FileText size={20} />}
                  </span>
                )}
                <span className="lab-file-main">
                  <strong className="lab-clip">{f.name}</strong>
                  <span className="lab-hint lab-clip">
                    {fmtBytes(f.size)} · {fmtDate(f.created_at)}
                    {f.project && !project ? ` · ${f.project.name}` : ''}
                  </span>
                  <PersonChip person={f.uploaded_by} />
                </span>
                <span className="lab-actions">
                  <Button label="Baixar" icon={Download} variant="outline" size="sm" href={`/api/files/${f.id}/download`} />
                  {canManage || f.uploaded_by?.id === meId ? (
                    confirm === f.id ? (
                      <Button label="Confirmar" variant="destructive" size="sm" onClick={() => remove(f)} />
                    ) : (
                      <Button label="Apagar" icon={Trash2} variant="ghost" size="sm" onClick={() => setConfirm(f.id)} />
                    )
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Async>
    </section>
  )
}
