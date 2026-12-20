import { useState } from 'react'
import { ImageOff } from './icons'

// Limit variants to known public TMDB poster URLs. Never rewrite signed or addon URLs.
export function posterSources(url: string) {
  const match = /^https:\/\/image\.tmdb\.org\/t\/p\/(w\d+|original)(\/[\w.-]+)$/.exec(url)
  if (!match) return undefined
  const max = match[1] === 'original' ? 780 : Number(match[1].slice(1))
  return [92, 154, 185, 342, 500, 780].filter(w => w <= max)
    .map(w => 'https://image.tmdb.org/t/p/w' + w + match[2] + ' ' + w + 'w').join(', ') || undefined
}

export function MediaImage({
  src,
  fallback,
  className = '',
  eager = false,
  poster = false,
  retain = false,
}: {
  src?: string
  fallback?: string
  className?: string
  eager?: boolean
  poster?: boolean
  retain?: boolean
}) {
  const [ready, setReady] = useState('')
  const [failed, setFailed] = useState<string[]>([])
  src =
    src && !failed.includes(src)
      ? src
      : fallback && !failed.includes(fallback)
        ? fallback
        : undefined
  const sourceSet = poster && src ? posterSources(src) : undefined
  const unavailable = !src
  const loading = !unavailable && ready !== src
  return (
    <span className={`media-image ${className} ${loading ? 'skeleton' : ''}`} aria-hidden="true">
      {retain && ready && loading && <img className="image-previous" src={ready} alt="" referrerPolicy="no-referrer" />}
      {unavailable ? (
        <ImageOff className="image-placeholder" />
      ) : (
        <img
          key={src}
          src={src}
          srcSet={sourceSet}
          sizes={sourceSet ? 'auto, (max-width: 700px) 32vw, 190px' : undefined}
          alt=""
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          referrerPolicy="no-referrer"
          className={loading ? 'image-pending' : 'image-ready'}
          onLoad={() => setReady(src!)}
          onError={() => setFailed((values) => [...values, src!])}
        />
      )}
    </span>
  )
}

export function CardSkeleton({ episode = false }: { episode?: boolean }) {
  return (
    <div className={episode ? 'episode-skeleton' : 'poster-skeleton'} aria-hidden="true">
      <span className="skeleton skeleton-art" />
      <span className="skeleton-copy">
        <span className="skeleton skeleton-title" />
        <span className="skeleton skeleton-caption" />
      </span>
    </div>
  )
}
