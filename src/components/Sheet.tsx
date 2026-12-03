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
  // Height of the area the on-screen keyboard covers. Android WebViews do not
  // always shrink 100dvh when the keyboard opens, which used to leave the last
  // fields (pass colour, save button) stranded underneath it.
  const [keyboard, setKeyboard] = useState(0)
  const baselineRef = useRef<number>(0)

  useEffect(() => {
    if (typeof window === 'undefined') return

    const compute = () => {
      const vv = window.visualViewport
      let covered = 0
      if (vv) {
        // Layout viewport may or may not have shrunk (interactive-widget).
        // `covered` is the gap between the full layout height and the visible
        // visual viewport, which is exactly the keyboard height when it did not
        // shrink, and ~0 when it did.
        const layoutHeight = window.innerHeight
        covered = Math.round(layoutHeight - (vv.height + vv.offsetTop))
        if (covered < 0) covered = 0
      } else {
        // No visualViewport: fall back to tracking the largest innerHeight.
        if (window.innerHeight > baselineRef.current) baselineRef.current = window.innerHeight
        covered = baselineRef.current - window.innerHeight
      }
      // Fallback for WebViews that report a shrinking layout viewport but a
      // stale dvh unit: also compare against the largest innerHeight seen so
      // far, and take the larger of the two signals.
      if (window.innerHeight > baselineRef.current) baselineRef.current = window.innerHeight
      const fromBaseline = baselineRef.current - window.innerHeight
      if (fromBaseline > covered) covered = fromBaseline

      // Lower threshold so a partial / floating keyboard still counts.
      setKeyboard(covered > 40 ? covered : 0)
    }

    // rAF lets the layout settle after the keyboard animation before we
    // measure, which avoids a one-frame stale reading.
    let raf = 0
    const schedule = () => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(compute)
    }

    schedule()
    const vv = window.visualViewport
    vv?.addEventListener('resize', schedule)
    vv?.addEventListener('scroll', schedule)
    window.addEventListener('resize', schedule)
    window.addEventListener('orientationchange', schedule)
    return () => {
      cancelAnimationFrame(raf)
      vv?.removeEventListener('resize', schedule)
      vv?.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
      window.removeEventListener('orientationchange', schedule)
    }
  }, [])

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

  // When the keyboard is open we lift the whole sheet above it and shrink its
  // max height so the footer (colour + Add pass) stays on screen.
  const sheetStyle = keyboard
    ? {
        marginBottom: keyboard,
        maxHeight: `calc(100dvh - ${keyboard}px - 12px)`,
        // Also push the scroll region so the sticky footer clears the keyboard.
        ['--keyboard' as string]: `${keyboard}px`,
      }
    : undefined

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
        style={sheetStyle}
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
