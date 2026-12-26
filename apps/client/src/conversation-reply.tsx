import { memo, useMemo } from 'react'
import { ChevronRight, Search } from 'lucide-react'
import { t } from './i18n'
import { MediaImage } from './media-image'
import { indexTitles, localTitle, replyBlocks } from './conversation-replies'
import type { Meta } from './types'

function emphasis(text: string) {
  return text.split(/(\*\*[^*\n]{1,180}\*\*)/).map((part,i) =>
    i % 2 ? <strong key={i}>{part.slice(2,-2)}</strong> : part)
}

export const ConversationReply = memo(function ConversationReply({ text, index, select }: {
  text: string
  index: ReturnType<typeof indexTitles>
  select: (title: string, match?: Meta) => void
}) {
  const blocks = useMemo(() => replyBlocks(text), [text])
  return <article className="reply">
    {blocks.map((block,i) => {
      if (typeof block === 'string') return <p key={i}>{emphasis(block)}</p>
      const meta = localTitle(index, block)
      const info = meta ? [
        t(meta.category === 'anime' || meta.type === 'anime' ? 'Anime' : meta.type === 'movie' ? 'Film' : 'Série'),
        meta.releaseInfo || block.year, meta.runtime,
      ].filter(Boolean).join(' · ') : block.year
      const action = t(meta ? 'Ouvrir la fiche' : 'Rechercher')
      return <button key={i} className="chat-title" onClick={()=>select(block.title, meta)}
        title={action} aria-label={action+' · '+block.title}>
        {meta?.poster ? <MediaImage src={meta.poster} poster/> :
          <span className="chat-order" aria-hidden="true">{String(block.order).padStart(2,'0')}</span>}
        <span className="chat-title-text">
          <strong>{block.title}</strong>
          {info && <small>{info}</small>}
          <span>{emphasis(block.reason)}</span>
        </span>
        {meta ? <ChevronRight size={17}/> : <Search size={16}/>}
      </button>
    })}
  </article>
})
