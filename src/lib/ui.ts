export function categoryEmoji(category: string): string {
  switch (category) {
    case 'groceries':
      return '🛒'
    case 'transport':
      return '🚕'
    case 'cafe':
      return '☕'
    case 'shopping':
      return '🛍️'
    case 'fuel':
      return '⛽'
    case 'digital':
      return '🎧'
    default:
      return '🧾'
  }
}

export function dayLabel(timestamp: number): string {
  const date = new Date(timestamp)
  const today = new Date()
  const yesterday = new Date()
  yesterday.setDate(today.getDate() - 1)

  const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()

  if (sameDay(date, today)) return 'Today'
  if (sameDay(date, yesterday)) return 'Yesterday'
  return date.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
}

export function timeLabel(timestamp: number): string {
  const time = new Date(timestamp).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  return `${dayLabel(timestamp)} · ${time}`
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('')
}
