import { useId } from 'react';

interface BoxSparklineProps {
  points?: number[];
  width?: number;
  height?: number;
  className?: string;
}

export default function BoxSparkline({
  points,
  width = 80,
  height = 26,
  className = '',
}: BoxSparklineProps) {
  const gradId = useId();

  if (!points || points.length < 2) {
    return (
      <span
        className={`inline-flex items-center justify-end font-mono text-[11px] text-white/40 ${className}`}
      >
        —
      </span>
    );
  }

  let min = points[0];
  let max = points[0];
  for (let i = 1; i < points.length; i++) {
    const v = points[i];
    if (v < min) min = v;
    if (v > max) max = v;
  }

  const first = points[0];
  const last = points[points.length - 1];
  const isUp = last > first;
  const isDown = last < first;
  const stroke = isUp ? '#10b981' : isDown ? '#fb7185' : '#60a5fa';

  const padX = 2.5;
  const padY = 3;
  const usableW = width - padX * 2;
  const usableH = height - padY * 2;
  const rawRange = max - min;
  const minVisualSpan = Math.max(1, first * 0.03);
  const effectiveRange = Math.max(rawRange, minVisualSpan);
  const mid = (max + min) / 2;
  const effectiveMin = mid - effectiveRange / 2;
  const stepX = usableW / (points.length - 1);

  const xy = points.map((val, idx) => {
    const x = padX + idx * stepX;
    const norm = effectiveRange > 0 ? (val - effectiveMin) / effectiveRange : 0.5;
    const y = padY + usableH * (1 - norm);
    return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)) };
  });

  const linePoints = xy.map((p) => `${p.x},${p.y}`).join(' ');
  const lastPt = xy[xy.length - 1];
  const firstPt = xy[0];
  const areaPoints = `${firstPt.x},${height} ${linePoints} ${lastPt.x},${height}`;

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      aria-hidden="true"
      className={`inline-block overflow-visible ${className}`}
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={stroke} stopOpacity="0.28" />
          <stop offset="100%" stopColor={stroke} stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon points={areaPoints} fill={`url(#${gradId})`} />
      <polyline
        fill="none"
        stroke={stroke}
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={linePoints}
      />
      <circle cx={lastPt.x} cy={lastPt.y} r="2" fill={stroke} />
    </svg>
  );
}
