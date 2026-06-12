import { useEffect, useRef, useState } from 'react'

export interface PromptRequest {
  title: string
  initialValue: string
  placeholder?: string
  confirmLabel?: string
  onSubmit(value: string): void
}

interface Props {
  request: PromptRequest | null
  onClose(): void
}

/**
 * An in-app text-input dialog. Replaces window.prompt(), which Electron does
 * not support (it silently returns null, so prompt-driven actions never fire).
 */
export function PromptDialog({ request, onClose }: Props) {
  const [value, setValue] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (request) {
      setValue(request.initialValue)
      // Focus + select on open.
      requestAnimationFrame(() => {
        inputRef.current?.focus()
        inputRef.current?.select()
      })
    }
  }, [request])

  if (!request) return null

  const submit = () => {
    const trimmed = value.trim()
    if (!trimmed) return
    request.onSubmit(trimmed)
    onClose()
  }

  return (
    <div className="palette-overlay" onMouseDown={onClose}>
      <div
        className="prompt-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="prompt-dialog-title"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key !== 'Tab') return
          const focusable = Array.from(
            e.currentTarget.querySelectorAll<HTMLElement>(
              'input, button:not([disabled])',
            ),
          )
          if (focusable.length === 0) return
          const current = focusable.indexOf(document.activeElement as HTMLElement)
          const next = e.shiftKey
            ? (current - 1 + focusable.length) % focusable.length
            : (current + 1) % focusable.length
          e.preventDefault()
          focusable[next]?.focus()
        }}
      >
        <div id="prompt-dialog-title" className="prompt-title">
          {request.title}
        </div>
        <input
          ref={inputRef}
          type="text"
          className="prompt-input"
          value={value}
          placeholder={request.placeholder}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              submit()
            } else if (e.key === 'Escape') {
              e.preventDefault()
              onClose()
            }
          }}
        />
        <div className="prompt-actions">
          <button onClick={onClose}>Cancel</button>
          <button className="btn-primary" onClick={submit}>
            {request.confirmLabel ?? 'Rename'}
          </button>
        </div>
      </div>
    </div>
  )
}
