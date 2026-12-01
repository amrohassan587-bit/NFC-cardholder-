import { barcodeBars } from '../lib/cards'

export function Barcode({ code, height = 64 }: { code: string; height?: number }) {
  return (
    <div className="barcode" style={{ height }} aria-hidden="true">
      {barcodeBars(code).map((width, index) => (
        <span
          key={`${index}-${width}`}
          className="barcode-bar"
          style={{ width: `${width}px`, opacity: index % 2 === 0 ? 1 : 0.12 }}
        />
      ))}
    </div>
  )
}
