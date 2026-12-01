import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useBackButton } from '../lib/native'
import { CloseIcon } from './Icons'

interface SheetProps {
  title: string
  onClose: () => void
  children: ReactNode
}

/** Height of the closing animation in styles.css (sheet-out). */
const CLOSE_MS = 220

export function Sheet({ title, onClose, children }: SheetProps) {
  const [closing, setClosing] = useState(false)
  const closingRef = useRef(false)

  // Animate the sheet down before unmounting it, so closing feels like the
  // reverse of opening instead of a hard cut.
  const close = useCallback(() => {
    if (closingRef.current) return
    closingRef.current = true
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (reduce) {
      onClose()
      return
    }
    setClosing(true)
    window.setTimeout(onClose, CLOSE_MS)
  }, [onClose])

  useBackButton(close)

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close()
    }
    document.addEventListener('keydown', onKey)
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = previous
    }
  }, [close])

  return (
    <div
      className={`sheet-backdrop${closing ? ' is-closing' : ''}`}
      role="presentation"
      onMouseDown={close}
    >
      <div
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="sheet-grabber" />
        <div className="sheet-head">
          <h2 className="sheet-title">{title}</h2>
          <button className="icon-btn" type="button" onClick={onClose} aria-label="Close">
            <CloseIcon size={20} />
          </button>
        </div>
        <div className="sheet-body">{children}</div>
      </div>
    </div>
  )
}
