import { CARD_THEMES, detectBrand, groupNumber, maskNumber, themeOf } from '../lib/cards'
import type { CardBrand, ThemeKey, WalletCard } from '../lib/types'
import { ContactlessIcon, SnowflakeIcon } from './Icons'

export function BrandMark({
  number,
  brand: storedBrand,
  size = 'md',
}: {
  number: string
  brand?: CardBrand | string
  size?: 'sm' | 'md'
}) {
  const brand = storedBrand ?? detectBrand(number)
  const cls = `brand brand-${brand}${size === 'sm' ? ' brand-sm' : ''}`

  if (brand === 'mastercard') {
    return (
      <span className={cls} aria-label="Mastercard">
        <span className="mc-dot mc-red" />
        <span className="mc-dot mc-yellow" />
      </span>
    )
  }
  if (brand === 'amex') {
    return (
      <span className={cls} aria-label="American Express">
        AMEX
      </span>
    )
  }
  if (brand === 'visa') {
    return (
      <span className={cls} aria-label="Visa">
        VISA
      </span>
    )
  }
  if (brand === 'discover') {
    return (
      <span className={cls} aria-label="Discover">
        DISCOVER
      </span>
    )
  }
  const labels: Record<string, string> = {
    jcb: 'JCB',
    unionpay: 'UNIONPAY',
    maestro: 'MAESTRO',
    mir: 'MIR',
    elo: 'ELO',
    rupay: 'RUPAY',
  }
  if (labels[brand]) {
    return (
      <span className={cls} aria-label={labels[brand]}>
        {labels[brand]}
      </span>
    )
  }
  return (
    <span className={cls} aria-label="Card">
      CARD
    </span>
  )
}

interface CardFaceProps {
  card: WalletCard
  revealed?: boolean
  compact?: boolean
}

export function CardFace({ card, revealed = false, compact = false }: CardFaceProps) {
  const theme = themeOf(card.theme)
  const numberText = revealed ? groupNumber(card.number) : maskNumber(card.number)

  return (
    <div
      className={`card-face${compact ? ' card-face-compact' : ''}${card.frozen ? ' is-frozen' : ''}`}
      style={{
        background: theme.bg,
        color: theme.fg,
        boxShadow: `0 22px 46px -22px ${theme.glow}aa, 0 2px 0 rgba(255,255,255,.12) inset`,
      }}
    >
      <div className="card-gloss" />
      <div className="card-top">
        <span className="card-nickname">{card.nickname || 'Card'}</span>
        <BrandMark number={card.number} brand={card.brand} />
      </div>

      <div className="card-chip-row">
        <span className="card-chip" />
        <ContactlessIcon size={22} className="card-contactless" />
      </div>

      <div className="card-number">{numberText}</div>

      <div className="card-bottom">
        <div>
          <span className="card-label">Card holder</span>
          <span className="card-value">{card.holder.toUpperCase() || 'YOUR NAME'}</span>
        </div>
        <div>
          <span className="card-label">Expires</span>
          <span className="card-value">{card.expiry || '--/--'}</span>
        </div>
      </div>

      {card.frozen && (
        <div className="card-frozen">
          <SnowflakeIcon size={22} />
          <span>Frozen</span>
        </div>
      )}
    </div>
  )
}

export function ThemePicker({
  value,
  onChange,
}: {
  value: ThemeKey
  onChange: (theme: ThemeKey) => void
}) {
  return (
    <div className="theme-picker" role="radiogroup" aria-label="Card color">
      {CARD_THEMES.map((theme) => (
        <button
          key={theme.key}
          type="button"
          role="radio"
          aria-checked={value === theme.key}
          aria-label={theme.name}
          title={theme.name}
          className={`theme-swatch${value === theme.key ? ' active' : ''}`}
          style={{ background: theme.bg }}
          onClick={() => onChange(theme.key)}
        />
      ))}
    </div>
  )
}
