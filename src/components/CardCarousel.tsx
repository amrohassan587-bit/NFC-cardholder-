import { useRef, useState } from 'react'
import type { WalletCard } from '../lib/types'
import { themeOf } from '../lib/cards'
import { CardFace } from './CardFace'
import { ChevronLeft, ChevronRight } from './Icons'

interface CarouselProps {
  cards: WalletCard[]
  index: number
  onChange: (index: number) => void
  onOpen: (card: WalletCard) => void
  defaultCardId: string | null
}

export function CardCarousel({ cards, index, onChange, onOpen, defaultCardId }: CarouselProps) {
  const [drag, setDrag] = useState(0)
  const startX = useRef<number | null>(null)
  const draggedRef = useRef(0)
  const active = cards[Math.min(index, cards.length - 1)]

  const clamp = (value: number) => Math.max(0, Math.min(cards.length - 1, value))

  const onPointerDown = (event: React.PointerEvent) => {
    startX.current = event.clientX
    ;(event.target as HTMLElement).setPointerCapture?.(event.pointerId)
  }

  const onPointerMove = (event: React.PointerEvent) => {
    if (startX.current === null) return
    setDrag(event.clientX - startX.current)
  }

  const endDrag = () => {
    if (startX.current === null) return
    draggedRef.current = drag
    if (drag < -55) onChange(clamp(index + 1))
    if (drag > 55) onChange(clamp(index - 1))
    setDrag(0)
    startX.current = null
    window.setTimeout(() => {
      draggedRef.current = 0
    }, 0)
  }

  const glow = active ? themeOf(active.theme).glow : '#3b82f6'

  return (
    <section className="carousel" aria-roledescription="carousel" aria-label="Your cards">
      <div
        className="carousel-glow"
        style={{ background: `radial-gradient(60% 60% at 50% 30%, ${glow}59 0%, transparent 72%)` }}
      />
      <div
        className="carousel-stage"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        {cards.map((card, cardIndex) => {
          const offset = cardIndex - index
          if (Math.abs(offset) > 2) return null
          const isActive = offset === 0
          return (
            <div
              key={card.id}
              className={`carousel-card${isActive ? ' is-active' : ''}`}
              data-offset={offset}
              style={{
                transform: isActive
                  ? `translateX(${drag}px) translateY(${-Math.min(Math.abs(drag) / 24, 8)}px) rotate(${drag / 45}deg)`
                  : `translateX(${offset * 16}px) translateY(${Math.abs(offset) * 14}px) scale(${1 - Math.abs(offset) * 0.06})`,
                zIndex: 20 - Math.abs(offset),
                opacity: 1 - Math.abs(offset) * 0.25,
                filter: isActive ? 'none' : 'blur(0.8px) saturate(0.92)',
                transition: drag !== 0 && isActive ? 'none' : undefined,
              }}
              onClick={() => {
                if (Math.abs(draggedRef.current) > 6) return
                if (isActive) onOpen(card)
                else onChange(cardIndex)
              }}
              role="button"
              tabIndex={0}
              aria-label={`${card.nickname || 'Card'} ending ${card.number.slice(-4)}`}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  if (isActive) onOpen(card)
                  else onChange(cardIndex)
                }
              }}
            >
              <CardFace card={card} compact />
            </div>
          )
        })}
      </div>

      <div className="carousel-controls">
        {cards.length > 1 && (
          <button
            type="button"
            className="carousel-arrow"
            aria-label="Previous card"
            onClick={() => onChange(clamp(index - 1))}
            disabled={index === 0}
          >
            <ChevronLeft size={18} />
          </button>
        )}
        <div className="carousel-dots">
          {cards.map((card, dotIndex) => (
            <button
              key={card.id}
              type="button"
              className={`dot${dotIndex === index ? ' active' : ''}`}
              aria-label={`Show card ${dotIndex + 1}`}
              aria-current={dotIndex === index}
              onClick={() => onChange(dotIndex)}
            />
          ))}
        </div>
        {cards.length > 1 && (
          <button
            type="button"
            className="carousel-arrow"
            aria-label="Next card"
            onClick={() => onChange(clamp(index + 1))}
            disabled={index === cards.length - 1}
          >
            <ChevronRight size={18} />
          </button>
        )}
      </div>

      {active && (
        <p className="carousel-caption">
          {defaultCardId === active.id ? 'Selected to pay · ' : ''}
          Tap the card for details
        </p>
      )}
    </section>
  )
}
