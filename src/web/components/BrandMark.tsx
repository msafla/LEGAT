type BrandMarkProps = {
  className?: string;
};

// Geometry identical to docs/brand/astree-mark.svg: a constellation arc of five
// stars — Spica (alpha Virginis, the brightest star of Virgo) at the apex, two
// mid-arc sparkles and two base dots — joined by constellation lines.
// Astraea, goddess of justice, became the constellation Virgo; the arc is the
// vault of heaven and the lines are the links ASTRÉE MS draws between records,
// articles and obligations. Rendered in currentColor so the header controls
// the ink (brand-primary on light surfaces, white on dark bands).
//
// Four-point stars are quadratic curves whose control points sit on the
// diagonals at 15% of the radius — the same formula used to generate the SVG
// assets, so this component and docs/brand/astree-mark.svg never drift apart.
const SPARKLE_CONTROL = 0.15;
const LINE_WIDTH = 2;

const LINES: [number, number, number, number][] = [
  [6, 47, 13.62, 28.62],
  [13.62, 28.62, 32, 21],
  [32, 21, 50.38, 28.62],
  [50.38, 28.62, 58, 47],
];

const DOTS: { cx: number; cy: number; r: number }[] = [
  { cx: 6, cy: 47, r: 2.8 },
  { cx: 58, cy: 47, r: 2.8 },
];

const SPARKLES: { cx: number; cy: number; r: number }[] = [
  { cx: 13.62, cy: 28.62, r: 3.6 },
  { cx: 32, cy: 21, r: 6.4 }, // Spica, the guiding star
  { cx: 50.38, cy: 28.62, r: 3.6 },
];

function sparklePath(cx: number, cy: number, r: number): string {
  const d = SPARKLE_CONTROL * r;
  const n = (v: number): number => Number(v.toFixed(2));
  return [
    `M${n(cx)} ${n(cy - r)}`,
    `Q${n(cx + d)} ${n(cy - d)} ${n(cx + r)} ${n(cy)}`,
    `Q${n(cx + d)} ${n(cy + d)} ${n(cx)} ${n(cy + r)}`,
    `Q${n(cx - d)} ${n(cy + d)} ${n(cx - r)} ${n(cy)}`,
    `Q${n(cx - d)} ${n(cy - d)} ${n(cx)} ${n(cy - r)}Z`,
  ].join('');
}

export function BrandMark({ className }: BrandMarkProps) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true" focusable="false">
      {LINES.map(([x1, y1, x2, y2]) => (
        <path
          key={`${x1}-${y1}-${x2}-${y2}`}
          d={`M${x1} ${y1}L${x2} ${y2}`}
          fill="none"
          stroke="currentColor"
          strokeWidth={LINE_WIDTH}
          strokeLinecap="round"
        />
      ))}
      {DOTS.map((dot) => (
        <circle key={`${dot.cx}-${dot.cy}`} cx={dot.cx} cy={dot.cy} r={dot.r} fill="currentColor" />
      ))}
      {SPARKLES.map((star) => (
        <path
          key={`${star.cx}-${star.cy}`}
          d={sparklePath(star.cx, star.cy, star.r)}
          fill="currentColor"
        />
      ))}
    </svg>
  );
}
