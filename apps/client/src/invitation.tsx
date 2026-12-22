import { useState } from 'react'
import { Check, Copy, MessageCircle, Share2 } from 'lucide-react'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { openLink } from './platform'
import { t } from './i18n'
import './invitation.css'

export function shortCode(value: string) {
  const clean = value.trim()
  if (/^[A-HJ-NP-Z2-9]{4}[- ]?[A-HJ-NP-Z2-9]{4}$/i.test(clean)) {
    return clean.replace(/[- ]/, '').toUpperCase()
  }
}

export function partyCode(value: string) {
  const short = shortCode(value)
  if (short && /^[A-Z]/.test(short)) return short
  return /^(?:https:\/\/primio\.azks\.fr\/watch#|primio:\/\/party\/)?([a-zA-Z0-9_-]{16})$/.exec(value.trim())?.[1]
}

export function circleCode(value: string) {
  const short = shortCode(value)
  if (short && /^[2-9]/.test(short)) return short
  return /^(?:https:\/\/primio\.azks\.fr\/watch#circle-|primio:\/\/circle\/)?([a-zA-Z0-9_-]{24})$/.exec(value.trim())?.[1]
}

export function formatCode(value: string) {
  // Preserve the case and delimiters of existing deep links and legacy invitation IDs.
  if (!/^[a-z0-9]{0,4}[- ]?[a-z0-9]{0,4}$/i.test(value.trim())) return value
  const code = value.trim().replace(/[- ]/, '').toUpperCase()
  return code.length > 4 ? code.slice(0,4) + '-' + code.slice(4) : code
}

export function JoinField({value, change}:{value:string; change:(value:string)=>void}) {
  const compact = value.length <= 9 && !/[/:]/.test(value)
  return <label className="join-field">
    {t('Code de la séance ou du salon')}
    <input autoFocus autoComplete="off" autoCapitalize="characters" autoCorrect="off" spellCheck={false}
      className={compact ? 'compact-code' : ''} value={value} maxLength={100}
      onChange={event=>change(formatCode(event.target.value))} placeholder="XXXX-XXXX"/>
    <small>{t('Vous pouvez aussi coller une invitation.')}</small>
  </label>
}

export function InviteCode({code,link,circle=false,onRotate}:{code?:string;link:string;circle?:boolean;onRotate?:()=>void}) {
  const [sharing,setSharing]=useState(false)
  const [copy,setCopy]=useState<'code'|'link'|'failure'>()
  const formatted = code && formatCode(code)
  async function send(what:'code'|'link',discord=false) {
    const text=what==='code'?formatted:link
    if(!text)return
    try {
      if(isTauri()) await invoke('copy_text',{text})
      else await navigator.clipboard.writeText(text)
      setCopy(what)
      if(discord) await openLink('https://discord.com/channels/@me')
    } catch {setCopy('failure');setSharing(true)}
  }
  return <section className="invitation-block">
    <div className="invitation-heading">
      <span>{circle?t('Code du salon'):t('Code de la séance')}</span>
      <button type="button" aria-expanded={sharing} onClick={()=>setSharing(!sharing)}><Share2/>{t('Inviter')}</button>
    </div>
    {formatted&&<button type="button" className="invite-code" title={t('Copier le code')} onClick={()=>void send('code')}>
      <b>{formatted}</b>{copy==='code'?<Check/>:<Copy/>}
    </button>}
    {copy==='code'&&<small role="status">{t('Code copié')}</small>}
    {(sharing||!formatted)&&<div className="invite-options">
      <div className="party-share">
        <button type="button" onClick={()=>void send('link')}><Copy/>{t('Copier le lien')}</button>
        <button type="button" onClick={()=>void send('link',true)}><MessageCircle/>{t('Inviter sur Discord')}</button>
      </div>
      {(copy==='failure'||!formatted)&&<input aria-label={t('Lien d’invitation')} readOnly value={link} onFocus={e=>e.currentTarget.select()}/>}
      {copy==='link'&&<small role="status">{t('Lien copié. Collez-le dans votre conversation.')}</small>}
      {copy==='failure'&&<small role="alert">{t('Copiez le lien ci-dessus pour inviter vos amis.')}</small>}
      {!circle&&copy!=='link'&&<small>{t('Toute personne connectée disposant du lien peut rejoindre la séance.')}</small>}
      {onRotate&&<button type="button" className="rotate-invite" onClick={onRotate}>{t('Renouveler le code et le lien')}</button>}
    </div>}
  </section>
}
