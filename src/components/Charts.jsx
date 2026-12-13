import { useState } from 'react';

export function fmtCompact(n) {
  if (n >= 1e5) return (n / 1e5).toFixed(n % 1e5 ? 1 : 0) + 'L';
  if (n >= 1e3) return (n / 1e3).toFixed(n % 1e3 ? 1 : 0) + 'K';
  return String(Math.round(n));
}

function niceMax(n) {
  if (n <= 0) return 10;
  const mag = Math.pow(10, Math.floor(Math.log10(n)));
  return Math.ceil(n / (mag / 2)) * (mag / 2);
}

export function LineChart({ data, label }) {
  const [hovered, setHovered] = useState(null);

  if (!data.some((d) => d.value > 0)) {
    return (
      <div className="flex h-48 items-center justify-center rounded-xl border border-dashed border-zinc-200 text-sm text-zinc-400 dark:border-zinc-800 dark:text-zinc-500">
        No sales recorded yet — data appears here after your first bill.
      </div>
    );
  }

  const W = 760;
  const H = 280;
  const padL = 58;
  const padR = 20;
  const padT = 18;
  const padB = 34;
  const iw = W - padL - padR;
  const ih = H - padT - padB;
  const maxV = niceMax(Math.max(...data.map((d) => d.value)));
  const steps = 4;

  const pts = data.map((d, i) => ({
    x: data.length === 1 ? padL + iw / 2 : padL + (iw * i) / (data.length - 1),
    y: padT + ih - ih * (d.value / maxV),
    d,
  }));

  const path = pts.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const areaPath = `${path} L${pts[pts.length - 1].x.toFixed(1)},${padT + ih} L${pts[0].x.toFixed(1)},${padT + ih} Z`;
  const last = pts[pts.length - 1];

  return (
    <div className="relative w-full">
      {hovered && (
        <div
          className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full rounded-lg bg-zinc-900 px-2.5 py-1.5 text-xs text-white shadow-md dark:bg-zinc-100 dark:text-zinc-900"
          style={{ left: `${(hovered.x / W) * 100}%`, top: `${Math.max(8, (hovered.y / H) * 100 - 4)}%` }}
        >
          <div className="font-semibold tabular-nums">₹{hovered.d.value.toFixed(2)}</div>
          <div className="text-[11px] opacity-70">{hovered.d.tipLabel}</div>
        </div>
      )}
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full overflow-visible" role="img" aria-label={label}>
        {Array.from({ length: steps + 1 }).map((_, i) => {
          const v = (maxV * i) / steps;
          const y = padT + ih - (ih * i) / steps;
          return (
            <g key={i}>
              <line
                x1={padL}
                y1={y}
                x2={W - padR}
                y2={y}
                className={i === 0 ? 'stroke-zinc-200 dark:stroke-zinc-800' : 'stroke-zinc-100 dark:stroke-zinc-800/60'}
                strokeDasharray={i === 0 ? undefined : '3 4'}
              />
              <text
                x={padL - 10}
                y={y + 4}
                textAnchor="end"
                className="fill-zinc-400 text-[12px] dark:fill-zinc-500"
              >
                ₹{fmtCompact(v)}
              </text>
            </g>
          );
        })}

        {pts.map((p, i) => {
          if (data.length > 8 && i % 2) return null;
          return (
            <text
              key={p.d.label + i}
              x={p.x}
              y={H - 10}
              textAnchor="middle"
              className="fill-zinc-400 text-[12px] dark:fill-zinc-500"
            >
              {p.d.label}
            </text>
          );
        })}

        <path d={areaPath} className="fill-emerald-500/10 dark:fill-emerald-400/10" />
        <path
          d={path}
          fill="none"
          className="stroke-emerald-600 dark:stroke-emerald-400"
          strokeWidth="2"
          strokeLinejoin="round"
          strokeLinecap="round"
        />

        <circle
          cx={last.x}
          cy={last.y}
          r="4.5"
          className="fill-emerald-600 stroke-white dark:fill-emerald-400 dark:stroke-zinc-900"
          strokeWidth="2"
        />

        {hovered && (
          <g>
            <line
              x1={hovered.x}
              x2={hovered.x}
              y1={padT}
              y2={padT + ih}
              className="stroke-zinc-300 dark:stroke-zinc-700"
              strokeDasharray="3 3"
            />
            <circle
              cx={hovered.x}
              cy={hovered.y}
              r="5"
              className="fill-emerald-600 stroke-white dark:fill-emerald-400 dark:stroke-zinc-900"
              strokeWidth="2"
            />
          </g>
        )}

        {pts.map((p, i) => {
          const half = Math.max(iw / data.length / 2, 24);
          return (
            <rect
              key={i}
              x={p.x - half}
              y={padT}
              width={half * 2}
              height={ih}
              fill="transparent"
              className="cursor-pointer"
              onPointerEnter={() => setHovered(p)}
              onPointerLeave={() => setHovered(null)}
            />
          );
        })}
      </svg>
    </div>
  );
}

export function BarChart({ data, label, empty, fmt, max = 6, labelW = 170 }) {
  const [hoveredIdx, setHoveredIdx] = useState(null);
  const rows = data.filter((d) => d.value > 0).slice(0, max);

  if (!rows.length) {
    return (
      <div className="flex h-44 items-center justify-center rounded-xl border border-dashed border-zinc-200 px-4 text-center text-sm text-zinc-400 dark:border-zinc-800 dark:text-zinc-500">
        {empty}
      </div>
    );
  }

  const rowH = 40;
  const padL = Math.min(labelW, 200);
  const padR = 76;
  const padT = 8;
  const padB = 8;
  const W = 760;
  const H = padT + padB + rows.length * rowH;
  const maxV = Math.max(...rows.map((d) => d.value));
  const iw = W - padL - padR;

  return (
    <div className="relative w-full">
      {hoveredIdx !== null && rows[hoveredIdx] && (
        <div className="pointer-events-none absolute right-2 top-0 z-10 rounded-lg bg-zinc-900 px-2.5 py-1.5 text-xs text-white shadow-md dark:bg-zinc-100 dark:text-zinc-900">
          <div className="font-semibold tabular-nums">{fmt(rows[hoveredIdx].value)}</div>
          <div className="text-[11px] opacity-70">{rows[hoveredIdx].tip || rows[hoveredIdx].label}</div>
        </div>
      )}
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full overflow-visible" role="img" aria-label={label}>
        <line x1={padL} y1={padT} x2={padL} y2={H - padB} className="stroke-zinc-200 dark:stroke-zinc-800" />
        {rows.map((d, i) => {
          const y = padT + i * rowH + rowH / 2;
          const bw = Math.max(4, (iw * d.value) / maxV);
          const shortLabel = d.label.length > 24 ? d.label.slice(0, 23) + '…' : d.label;
          return (
            <g
              key={d.label + i}
              className="cursor-pointer"
              onPointerEnter={() => setHoveredIdx(i)}
              onPointerLeave={() => setHoveredIdx(null)}
            >
              <text
                x={padL - 10}
                y={y + 4}
                textAnchor="end"
                className="fill-zinc-600 text-[13px] font-medium dark:fill-zinc-300"
              >
                {shortLabel}
              </text>
              <rect
                x={padL}
                y={y - 11}
                width={bw}
                height={22}
                rx={6}
                className={`transition-opacity ${
                  hoveredIdx === i
                    ? 'fill-emerald-500 opacity-85'
                    : 'fill-zinc-900 dark:fill-emerald-400'
                }`}
              />
              <text
                x={padL + bw + 10}
                y={y + 4}
                className="fill-zinc-800 text-[13px] font-semibold tabular-nums dark:fill-zinc-200"
              >
                {fmt(d.value)}
              </text>
              <rect x={0} y={y - rowH / 2} width={W} height={rowH} fill="transparent" />
            </g>
          );
        })}
      </svg>
    </div>
  );
}
