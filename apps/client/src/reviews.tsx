import { useEffect, useRef, useState } from 'react'
import { Ellipsis, Flag, Pencil, Send, Trash2, Star } from 'lucide-react'
import { t } from './i18n'
import { api } from './platform'
import type { Meta } from './types'

type Review = { id: string; body: string; created_at: string; hidden?: boolean }
type Page = { items: Review[]; mine?: Review; page: number; perPage: number; total: number }

export function Reviews({meta,token,login,totals,onCount}: {onCount:(count:number)=>void;totals?:{average:number|null;votes:number};meta: Meta; token: string; login: () => void}) {
  const [writing,setWriting] = useState(false)
  const [data,setData] = useState<Page>()
  const [body,setBody] = useState('')
  const [busy,setBusy] = useState(false)
  const [message,setMessage] = useState('')
  const [confirm,setConfirm] = useState('')
  const [options,setOptions] = useState('')
  const visible = data ? data.total + (data.mine && !data.mine.hidden ? 1 : 0) : 0
  const sequence = useRef(0)
  async function load(page=1) {
    const id = ++sequence.current
    setBusy(true)
    try {
      const next = await api<Page>('/account/reviews','POST',
        {action:'list',type:meta.type,id:meta.id,page},token)
      if (sequence.current === id) {
        setData(next)
        setOptions('')
        onCount(next.total+(next.mine && !next.mine.hidden ? 1 : 0))
      }
    } catch { if (sequence.current === id) setMessage(t('Avis indisponibles pour le moment.')) }
    finally { if (sequence.current === id) setBusy(false) }
  }
  useEffect(() => {
    if (token) void load()
    return () => {sequence.current++}
  }, [token,meta.type,meta.id])
  async function submit(action: 'publish'|'delete'|'report',reviewId?: string) {
    if (busy) return
    setBusy(true)
    setMessage('')
    try {
      await api('/account/reviews','POST',{
        type:meta.type,id:meta.id,action,reviewId,body:action === 'publish' ? body.trim() : undefined,
      },token)
      setBody('');setWriting(false)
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
  return <section className="reviews-pane">
    <div className="reviews-summary">
      <div>
        {totals?.average!=null ? <><div className="reviews-average"><Star size={25}/><b>{totals.average.toLocaleString(document.documentElement.lang||undefined,{maximumFractionDigits:1})}</b> / 10</div>
          <small>{totals.votes} {t(totals.votes===1?'vote':'votes')}</small></>:<h2>{t('Avis')}</h2>}
      </div>
      {!token ? <button className="secondary" onClick={login}>{t('Se connecter')}</button> :
        data&&!data.mine&&<button className="secondary" onClick={()=>setWriting(!writing)} aria-expanded={writing}>
          <Pencil size={17}/>{writing?t('Annuler'):t('Écrire un avis')}</button>}
    </div>
    <div className="reviews-feed">
      {token&&<>
          {message && <p role="status">{message}</p>}
          {busy && <small role="status">{t('Chargement…')}</small>}
          {!busy && !data && <button className="secondary" onClick={()=>void load()}>{t('Réessayer')}</button>}
          {data && <>
            <h2 className="reviews-count">{visible} {t('Avis').toLocaleLowerCase()}</h2>
            {writing&&!data.mine && <form onSubmit={e=>{e.preventDefault();void submit('publish')}}>
              <label>{t('Mon avis')}
                <textarea autoFocus value={body} rows={4} maxLength={1500} placeholder={t('Qu’avez-vous pensé de ce titre ?')}
                  onChange={e=>setBody(e.target.value)} />
              </label>
              <small>{t('Visible par les autres utilisateurs de Primio, sans votre nom.')} · {body.length}/1500</small>
              <button type="submit" className="primary" disabled={busy || !body.trim()}><Send size={17}/>{t('Publier mon avis')}</button>
            </form>}
            {[...(data.mine?[data.mine]:[]),...data.items].map(review=>{
              const mine = review.id === data.mine?.id
              const open=options===review.id
              return <article key={review.id} onKeyDown={e=>{
                if(open&&e.key==='Escape'){
                  e.preventDefault();e.stopPropagation()
                  e.currentTarget.querySelector<HTMLButtonElement>('.review-more')?.focus()
                  setOptions('');setConfirm('')
                }
              }}>
                <header><strong>{mine ? t('Mon avis') : t('Spectateur')}</strong>
                  <small><time dateTime={review.created_at}>{new Date(review.created_at).toLocaleDateString(document.documentElement.lang || undefined,{dateStyle:'medium'})}</time></small>
                  <button className="review-more" aria-label={t('Options')} aria-expanded={open} aria-controls={open?'review-actions-'+review.id:undefined}
                    onClick={()=>{setOptions(open?'':review.id);setConfirm('')}}><Ellipsis size={20}/></button>
                </header>
                <p>{review.body}</p>
                {review.hidden && <small>{t('Masqué par la modération')}</small>}
                {open&&<div className="review-actions" id={'review-actions-'+review.id}>
                <button className="text-button" disabled={busy} onClick={() => {
                  if (confirm !== review.id) setConfirm(review.id)
                  else void submit(mine ? 'delete':'report',review.id)
                }}>{mine ? <Trash2 size={16}/> : <Flag size={16}/>}
                {confirm === review.id ? t('Confirmer') : mine ? t('Supprimer') : t('Signaler')}</button>
                <button className="text-button" onClick={()=>{setOptions('');setConfirm('')}}>{t('Annuler')}</button>
                </div>}
              </article>
            })}
            {data.total === 0 && !data.mine && <p className="muted">{t('Soyez le premier à donner votre avis.')}</p>}
            {data.total > data.perPage && <footer>
              <button disabled={busy || data.page === 1} onClick={()=>void load(data.page-1)}>{t('Précédent')}</button>
              <button disabled={busy || data.page*data.perPage >= data.total} onClick={()=>void load(data.page+1)}>{t('Suivant')}</button>
            </footer>}
          </>}
        </>}
    </div>
  </section>
}
