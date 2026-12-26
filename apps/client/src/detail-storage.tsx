import { useEffect, useState } from 'react'
import { Trash2 } from './icons'
import { detailCacheSize, clearDetailCache } from './detail-cache'
import { t } from './i18n'

function formatSize(bytes: number) {
  const scale = bytes >= 1048576 ? 1048576 : bytes >= 1024 ? 1024 : 1
  const unit = scale === 1 ? 'byte' : scale === 1024 ? 'kilobyte' : 'megabyte'
  return new Intl.NumberFormat(document.documentElement.lang || undefined,
    { style: 'unit', unit, maximumFractionDigits: 1 }).format(bytes / scale)
}

export function DetailStorage({ onClear }: { onClear: () => void }) {
  const [size, setSize] = useState<number>()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let current = true
    void detailCacheSize().then(n => { if (current) setSize(n) })
      .catch(() => { if (current) setFailed(true) })
    return () => { current = false }
  }, [])
  return <div className="detail-storage">
    <strong>{t('Cache des fiches')} · <span role="status">{size == null ? '…' : formatSize(size)}</span></strong>
    <p className="muted">{t('Toutes les fiches de cet appareil. Vos téléchargements et votre progression sont conservés.')}</p>
    <button className="secondary" disabled={busy || (!failed && !size)} onClick={async () => {
      setBusy(true)
      setFailed(false)
      try {
        onClear()
        await clearDetailCache()
        setSize(await detailCacheSize())
      } catch {
        setFailed(true)
      } finally {
        setBusy(false)
      }
    }}><Trash2 />{t('Vider le cache')}</button>
    {failed && <small role="alert">{t('Cache indisponible')}</small>}
  </div>
}
