import { useEffect, useRef, useState } from 'react'
import type { Project, SearchHit } from '@shared/types'
import { api } from '../api'
import { FolderIcon } from './FolderIcon'
import { ProviderIcon } from './ProviderIcon'

interface Props {
  open: boolean
  projects: Project[]
  onClose(): void
  onSelectProject(path: string): void
  onSelectSession(projectPath: string, provider: string, sessionId: string): void
}

export function SearchPalette({
  open,
  projects,
  onClose,
  onSelectProject,
  onSelectSession,
}: Props) {
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<SearchHit[]>([])
  const [loading, setLoading] = useState(false)
  const [activeIdx, setActiveIdx] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (open) {
      setQuery('')
      setHits([])
      setLoading(false)
      setActiveIdx(0)
      setTimeout(() => inputRef.current?.focus(), 0)
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    if (!query.trim()) {
      setHits([])
      setLoading(false)
      return
    }
    let cancelled = false
    setLoading(true)
    const q = query.toLowerCase().trim()
    setHits(
      projects
        .filter(
          (project) =>
            project.name.toLowerCase().includes(q) ||
            project.path.toLowerCase().includes(q),
        )
        .map((project) => ({
          type: 'project',
          project,
          snippet: project.path,
        })),
    )
    // The synchronous pre-fill above replaces the hit list — reset the cursor
    // with it, or a stale index can point past the new list until the
    // debounced search lands.
    setActiveIdx(0)
    const id = setTimeout(async () => {
      try {
        let result = await api.search(query, false)
        if (!cancelled && result.length === 0 && q.length >= 4) {
          result = await api.search(query, true)
        }
        if (!cancelled) {
          setHits(result)
          setActiveIdx(0)
        }
      } catch (err) {
        console.error('[search] query failed:', err)
        if (!cancelled) {
          setHits([])
          setActiveIdx(0)
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }, 120)
    return () => {
      cancelled = true
      clearTimeout(id)
    }
  }, [query, open, projects])

  if (!open) return null

  const select = (hit: SearchHit) => {
    if (hit.type === 'session' && hit.session) {
      onSelectSession(hit.project.path, hit.session.provider, hit.session.id)
    } else {
      onSelectProject(hit.project.path)
    }
    onClose()
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      onClose()
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActiveIdx((i) => Math.min(i + 1, hits.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActiveIdx((i) => Math.max(i - 1, 0))
    } else if (e.key === 'Enter' && hits[activeIdx]) {
      e.preventDefault()
      select(hits[activeIdx])
    }
  }

  return (
    <div className="palette-overlay" onMouseDown={onClose}>
      <div className="palette" onMouseDown={(e) => e.stopPropagation()}>
        <input
          ref={inputRef}
          className="palette-input"
          placeholder="Search projects and sessions…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKeyDown}
        />
        <div className="palette-results">
          {hits.length === 0 && query && (
            <div className="palette-empty">
              {loading ? 'Searching...' : 'No matches'}
            </div>
          )}
          {hits.map((hit, i) => (
            <div
              key={`${hit.type}-${hit.project.path}-${hit.session?.id ?? ''}`}
              className={`palette-row${i === activeIdx ? ' active' : ''}`}
              onMouseEnter={() => setActiveIdx(i)}
              onClick={() => select(hit)}
            >
              {hit.session ? (
                <ProviderIcon provider={hit.session.provider} size={14} />
              ) : (
                <FolderIcon size={14} color="var(--text-faint)" />
              )}
              <div className="palette-text">
                <div className="palette-title">
                  {hit.session ? hit.session.title : hit.project.name}
                </div>
                <div className="palette-path">
                  {hit.snippet && hit.snippet !== hit.project.path
                    ? hit.snippet
                    : hit.project.path}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
