import { allowMotion, motionOut } from './motion'
import { useState, useRef } from 'react'
import { ImageOff } from './icons'

// Limit variants to known public TMDB poster URLs. Never rewrite signed or addon URLs.
export function posterSources(url: string) {
  const match = /^https:\/\/image\.tmdb\.org\/t\/p\/(w\d+|original)(\/[\w.-]+)$/.exec(url)
  if (!match) return undefined
  const max = match[1] === 'original' ? 780 : Number(match[1].slice(1))
  return (
    [92, 154, 185, 342, 500, 780]
      .filter((w) => w <= max)
      .map((w) => 'https://image.tmdb.org/t/p/w' + w + match[2] + ' ' + w + 'w')
      .join(', ') || undefined
  )
}

export function MediaImage({
  src,
  fallback,
  bannerPoster,
  className = '',
  eager = false,
  poster = false,
  retain = false,
}: {
  src?: string
  fallback?: string
  bannerPoster?: string
  className?: string
  eager?: boolean
  poster?: boolean
  retain?: boolean
}) {
  const [smallArt, setSmallArt] = useState('')
  const [previous, setPrevious] = useState('')
  const image = useRef<HTMLImageElement>(null)
  const [ready, setReady] = useState('')
  const [failed, setFailed] = useState<string[]>([])
  const banner = className === 'banner-art'
  src = [src, fallback, bannerPoster, banner ? '/brand/orbit.webp' : undefined].find(url => url && !failed.includes(url))
  const sourceSet = poster && src ? posterSources(src) : undefined
  const unavailable = !src
  const loading = !unavailable && ready !== src
  const behind = retain && (loading ? ready : previous)
  return (
    <span className={`media-image ${className} ${loading ? 'skeleton' : ''}`} aria-hidden="true">
      {smallArt && smallArt === src && (
        <img className="banner-ambient" src={src} alt="" referrerPolicy="no-referrer" />
      )}
      {behind && !unavailable && (
        <img className="image-previous" src={behind} alt="" referrerPolicy="no-referrer" />
      )}
      {unavailable ? (
        <ImageOff className="image-placeholder" />
      ) : (
        <img
          key={src}
          data-small-art={smallArt === src || undefined}
          ref={image}
          src={src}
          srcSet={sourceSet}
          sizes={sourceSet ? 'auto, (max-width: 700px) 32vw, 190px' : undefined}
          alt=""
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          referrerPolicy="no-referrer"
          className={loading ? 'image-pending' : 'image-ready'}
          onLoad={(event) => {
            if (event.currentTarget !== image.current) return
            if (banner) {
              const { naturalWidth, naturalHeight, clientWidth } = event.currentTarget
              const compact = naturalWidth < Math.min(1000, clientWidth * .72) || naturalWidth < naturalHeight * 1.15
              setSmallArt(compact ? src! : '')
            }
            if (retain && ready && ready !== src && allowMotion()) {
              setPrevious(ready)
              const fade = event.currentTarget.animate([{ opacity: 0 }, { opacity: 1 }], {
                duration: 220,
                easing: motionOut,
              })
              fade.onfinish = () => setPrevious((old) => (old === ready ? '' : old))
            } else if (retain) setPrevious('')
            setReady(src!)
          }}
          onTransitionEnd={() => {
            if (retain) setPrevious('')
          }}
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
