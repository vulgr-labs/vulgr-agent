import { useMemo } from 'react';
import qrcode from 'qrcode-generator';

/** A QR code as crisp SVG squares, dark on a white quiet zone so any phone camera reads it. */
export function QrCode({ value, size = 184, label }: { value: string; size?: number; label: string }) {
  const { count, path } = useMemo(() => {
    const qr = qrcode(0, 'M');
    qr.addData(value);
    qr.make();
    const n = qr.getModuleCount();
    let d = '';
    for (let row = 0; row < n; row++) {
      for (let col = 0; col < n; col++) if (qr.isDark(row, col)) d += `M${col + 4} ${row + 4}h1v1h-1z`;
    }
    return { count: n + 8, path: d };
  }, [value]);
  return (
    <svg role="img" aria-label={label} width={size} height={size} viewBox={`0 0 ${count} ${count}`} shapeRendering="crispEdges" className="rounded-xl">
      <rect width={count} height={count} fill="#fff" />
      <path d={path} fill="#0b0b0f" />
    </svg>
  );
}
