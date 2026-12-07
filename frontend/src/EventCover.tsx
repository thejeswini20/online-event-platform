import { useEffect, useState } from 'react'
import { Sparkles } from 'lucide-react'

type EventCoverProps = {
  src?: string
  title: string
  category: string
  className?: string
}

function isSafeImageUrl(value: string | undefined): value is string {
  if (!value) return false
  if (/^\/api\/event-images\/[a-f\d]{24}$/i.test(value)) return true
  try {
    const url = new URL(value)
    return (
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      !['localhost', '127.0.0.1', '::1'].includes(url.hostname.toLowerCase())
    )
  } catch {
    return false
  }
}

function coverTone(category: string) {
  const key = category.toLowerCase()
  if (key.includes('ai') || key.includes('artificial') || key.includes('machine')) return 'tone-indigo'
  if (key.includes('data') || key.includes('cloud') || key.includes('devops')) return 'tone-teal'
  if (key.includes('design') || key.includes('ui') || key.includes('ux')) return 'tone-plum'
  if (key.includes('startup') || key.includes('sales') || key.includes('market')) return 'tone-amber'
  if (key.includes('agri') || key.includes('health') || key.includes('edu')) return 'tone-emerald'
  return 'tone-cobalt'
}

export function EventCover({ src, title, category, className = '' }: EventCoverProps) {
  const [failedSource, setFailedSource] = useState<string>()
  const showImage = isSafeImageUrl(src) && failedSource !== src

  useEffect(() => setFailedSource(undefined), [src])

  return (
    <div className={`event-cover-art ${coverTone(category)} ${className}`} data-category={category}>
      {showImage ? (
        <img
          src={src}
          alt={`${title} event artwork`}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailedSource(src)}
        />
      ) : (
        <div className="event-cover-fallback" role="img" aria-label={`${category} event artwork`}>
          <span className="cover-kicker">
            <Sparkles size={12} /> ONLINEWORKSHOP.IN
          </span>
          <strong>{category}</strong>
          <span className="cover-title-preview">{title}</span>
        </div>
      )}
    </div>
  )
}
