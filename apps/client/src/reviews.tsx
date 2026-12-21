import { useEffect, useRef, useState } from 'react'
import { Flag, MessageCircle, Send, Trash2 } from 'lucide-react'
import { Dialog } from './app-ui'
import { t } from './i18n'
import { api } from './platform'
import type { Meta } from './types'

type Review = { id: string; body: string; created_at: string; hidden?: boolean }
type Page = { items: Review[]; mine?: Review; page: number; perPage: number; total: number }

export function Reviews({meta,token,login}: {meta: Meta; token: string; login: () => void}) {
  const [open,setOpen] = useState(false)
  const [data,setData] = useState<Page>()
  const [body,setBody] = useState('')
  const [busy,setBusy] = useState(false)
  const [message,setMessage] = useState('')
  const [confirm,setConfirm] = useState('')
  const sequence = useRef(0)
  async function load(page=1) {
    const id = ++sequence.current
    setBusy(true)
    try {
      const next = await api<Page>('/account/reviews','POST',
        {action:'list',type:meta.type,id:meta.id,page},token)
      if (sequence.current === id) setData(next)
    } catch { if (sequence.current === id) setMessage(t('Avis indisponibles pour le moment.')) }
    finally { if (sequence.current === id) setBusy(false) }
  }
  useEffect(() => {
    if (open && token) void load()
    return () => {sequence.current++}
  }, [open,token,meta.type,meta.id])
  async function submit(action: 'publish'|'delete'|'report',reviewId?: string) {
    if (busy) return
    setBusy(true)
    setMessage('')
    try {
      await api('/account/reviews','POST',{
        type:meta.type,id:meta.id,action,reviewId,body:action === 'publish' ? body.trim() : undefined,
      },token)
      setBody('')
      setConfirm('')
      setMessage(action === 'report' ? t('Avis signalé et masqué.') : action === 'publish' ? t('Avis publié.') : t('Avis supprimé.'))
      await load()
    } catch (e) {
      const status = (e as {status?:number})?.status
      setMessage(status === 422 ? t('Merci de reformuler votre avis sans insultes.') :
        status === 429 ? t('Trop de tentatives. Réessayez plus tard.') : t('Vérifiez votre connexion et rouvrez les avis.'))
      setBusy(false)
    }
  }
  return <>
    <button className="personal-score reviews-toggle" title={t('Avis')} aria-label={t('Avis')} onClick={() => {
      setMessage('');setData(undefined);setConfirm('');setOpen(true)
    }}><MessageCircle size={19}/></button>
    {open && <Dialog title={t('Avis')} className="reviews-dialog" onClose={() => setOpen(false)}>
      <h3>{meta.name}</h3>
      {!token ? <button className="secondary" onClick={()=>{setOpen(false);login()}}>{t('Se connecter')}</button> :
        <>
          {message && <p role="status">{message}</p>}
          {busy && <small role="status">{t('Chargement…')}</small>}
          {!busy && !data && <button className="secondary" onClick={()=>void load()}>{t('Réessayer')}</button>}
          {data && <>
            {!data.mine && <form onSubmit={e=>{e.preventDefault();void submit('publish')}}>
              <label>{t('Mon avis')}
                <textarea value={body} rows={4} maxLength={1500} placeholder={t('Qu’avez-vous pensé de ce titre ?')}
                  onChange={e=>setBody(e.target.value)} />
              </label>
              <small>{t('Visible par les autres utilisateurs de Primio, sans votre nom.')} · {body.length}/1500</small>
              <button type="submit" className="primary" disabled={busy || !body.trim()}><Send size={17}/>{t('Publier mon avis')}</button>
            </form>}
            {[...(data.mine?[data.mine]:[]),...data.items].map(review=>{
              const mine = review.id === data.mine?.id
              return <article key={review.id}>
                <header><strong>{mine ? t('Mon avis') : t('Spectateur')}</strong>
                  <small>{new Date(review.created_at).toLocaleDateString(document.documentElement.lang || undefined)}</small></header>
                <p>{review.body}</p>
                {review.hidden && <small>{t('Masqué par la modération')}</small>}
                <button className="text-button" disabled={busy} onClick={() => {
                  if (confirm !== review.id) setConfirm(review.id)
                  else void submit(mine ? 'delete':'report',review.id)
                }}>{mine ? <Trash2 size={16}/> : <Flag size={16}/>}
                {confirm === review.id ? t('Confirmer') : mine ? t('Supprimer') : t('Signaler')}</button>
                {confirm === review.id && <button className="text-button" onClick={()=>setConfirm('')}>{t('Annuler')}</button>}
              </article>
            })}
            {data.total === 0 && !data.mine && <p className="muted">{t('Soyez le premier à donner votre avis.')}</p>}
            {data.total > data.perPage && <footer>
              <button disabled={busy || data.page === 1} onClick={()=>void load(data.page-1)}>{t('Précédent')}</button>
              <button disabled={busy || data.page*data.perPage >= data.total} onClick={()=>void load(data.page+1)}>{t('Suivant')}</button>
            </footer>}
          </>}
        </>}
    </Dialog>}
  </>
}
