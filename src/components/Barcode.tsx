import { useEffect, useRef } from 'react'
import JsBarcode from 'jsbarcode'

/**
 * A real Code 128 barcode, so a loyalty or ticket pass can actually be scanned
 * at a till (the old version drew decorative bars that encoded nothing).
 */
export function Barcode({ code, height = 64 }: { code: string; height?: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    try {
      JsBarcode(canvas, code.trim() || 'WALLET', {
        format: 'CODE128',
        displayValue: false,
        height: Math.max(28, height - 20),
        width: 2,
        margin: 8,
        background: '#ffffff',
        lineColor: '#0b0d10',
      })
    } catch {
      const context = canvas.getContext('2d')
      if (context) context.clearRect(0, 0, canvas.width, canvas.height)
    }
  }, [code, height])

  return (
    <div className="barcode" style={{ height }} aria-label={`Barcode ${code}`} role="img">
      <canvas ref={canvasRef} className="barcode-canvas" />
    </div>
  )
}
