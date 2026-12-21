import { useEffect, useRef, useState } from 'react'
import { RefreshCw, Volume2 } from 'lucide-react'
import { api } from './platform'
import { locale, t } from './i18n'
import './captcha.css'

type Challenge = { id: string; image: string; audio: string }

export function Captcha({action,busy}:{action:'login'|'signup';busy:boolean}) {
  const [value,setValue] = useState<Challenge>()
  const [failed,setFailed] = useState(false)
  const [attempt,reload] = useState(0)
  const audio = useRef<AudioContext | null>(null)
  const language = locale()
  useEffect(() => {
    let current = true
    setFailed(false)
    setValue(undefined)
    void api<Challenge>('/captcha/' + action + '?lang=' + language).then(data => {
      if (!data?.id || !data.image || !data.audio) throw Error()
      if (current) setValue(data)
    }).catch(() => { if (current) setFailed(true) })
    return () => {current = false; void audio.current?.close(); audio.current = null}
  }, [action,attempt,language])
  function listen() {
    if (!value) return
    void audio.current?.close()
    const ctx = audio.current = new AudioContext()
    const pcm = new Int16Array(Uint8Array.from(atob(value.audio), c => c.charCodeAt(0)).buffer)
    const source = ctx.createBufferSource()
    source.buffer = ctx.createBuffer(1,pcm.length,8000)
    source.buffer.copyToChannel(Float32Array.from(pcm,n => n/32768),0)
    source.connect(ctx.destination)
    source.start()
  }
  return <div className="primio-code">
    <div>
      {value ? <img alt="CAPTCHA" width="180" height="56" src={'data:image/png;base64,'+value.image}/>
        : <small role="status">{failed ? t('Code indisponible. Réessayez.') : '…'}</small>}
      <button type="button" disabled={busy || !value} onClick={listen} aria-label={t('Écouter le code')}><Volume2 size={19}/></button>
      <button type="button" disabled={busy || (!value && !failed)} onClick={() => reload(n=>n+1)} aria-label={t('Changer de code')}><RefreshCw size={18}/></button>
    </div>
    <input type="hidden" name="captchaId" value={value?.id ?? ''}/>
    <label className="field">{t('Recopiez les 5 chiffres')}
      <input key={value?.id} name="captchaAnswer" autoComplete="off" inputMode="numeric" pattern="[0-9]{5}" maxLength={5} required readOnly={busy}/>
    </label>
  </div>
}
