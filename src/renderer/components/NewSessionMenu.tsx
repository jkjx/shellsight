import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Provider, ProviderDefinition } from '@shared/types'
import { ProviderIcon, providerLabel } from './ProviderIcon'

interface Props {
  x: number
  y: number
  defaultProvider: Provider
  providers: ProviderDefinition[]
  onClose(): void
  onPick(provider: Provider): void
}

export function NewSessionMenu({
  x,
  y,
  defaultProvider,
  providers,
  onClose,
  onPick,
}: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState({ x, y })
  const ids = providers.map((p) => p.id)
  const orderedProviders = [
    defaultProvider,
    ...ids.filter((p) => p !== defaultProvider),
  ].filter((p, i, all) => all.indexOf(p) === i && ids.includes(p))

  useLayoutEffect(() => {
    const menu = ref.current
    if (!menu) return
    const rect = menu.getBoundingClientRect()
    setPosition({
      x: Math.max(4, Math.min(x, window.innerWidth - rect.width - 4)),
      y: Math.max(4, Math.min(y, window.innerHeight - rect.height - 4)),
    })
  }, [x, y])

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('mousedown', onDocClick)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDocClick)
      document.removeEventListener('keydown', onKey)
    }
  }, [onClose])

  return (
    <div
      ref={ref}
      className="ctx-menu"
      style={{ left: position.x, top: position.y }}
    >
      {orderedProviders.map((p) => (
        <button
          key={p}
          className="ctx-item"
          onClick={() => {
            onPick(p)
            onClose()
          }}
        >
          <ProviderIcon provider={p} />
          <span style={{ marginLeft: 10 }}>{providerLabel(p)}</span>
        </button>
      ))}
    </div>
  )
}
