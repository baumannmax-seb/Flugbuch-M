import { useEffect, useMemo, useRef, useState } from 'react';
import type { Track } from '../lib/db';
import type { GpsPoint } from '../lib/flightDetector';
import { distance, FT_PER_M, KT_PER_MS } from '../lib/geo';
import { fmtTime, tzLabel } from '../lib/time';
import { altUnit, altVal, speedUnit, speedVal, type Units } from '../lib/units';

/** Farben der Ereignisse – dieselben wie die Marker auf der Karte */
export const EVENT_COLOR = { takeoff: '#4caf50', touch_and_go: '#ffb300', landing: '#ef5350' } as const;
export const eventColor = (e: Track['events'][number]) => (e.type === 'takeoff' ? EVENT_COLOR.takeoff : e.kind === 'touch_and_go' ? EVENT_COLOR.touch_and_go : EVENT_COLOR.landing);
const eventName = (e: Track['events'][number]) => (e.type === 'takeoff' ? 'Start' : e.kind === 'touch_and_go' ? 'Touch-and-Go' : 'Landung');

interface Sample {
  t: number;
  altFt: number | null;
  kt: number;
  i: number; // Index im Track
}

/** Höhe (ft) und Geschwindigkeit (kt) je Punkt; Geschwindigkeit ohne Gerätewert aus der Strecke, über 3 Punkte geglättet */
function samples(points: GpsPoint[]): Sample[] {
  const raw = points.map((p, i) => {
    if (p.speed != null && !isNaN(p.speed) && p.speed >= 0) return p.speed * KT_PER_MS;
    const q = points[i - 1];
    const dt = q ? (p.t - q.t) / 1000 : 0;
    return dt > 0 ? (distance(q.lat, q.lon, p.lat, p.lon) / dt) * KT_PER_MS : 0;
  });
  return points.map((p, i) => {
    const w = [raw[i - 1], raw[i], raw[i + 1]].filter((v): v is number => v != null).sort((a, b) => a - b);
    return { t: p.t, altFt: p.alt == null || isNaN(p.alt) ? null : p.alt * FT_PER_M, kt: w[Math.floor(w.length / 2)], i };
  });
}

/** Auf etwa `n` Werte verdichten (Mittelwert je Zeitabschnitt) – für den Linienzug */
function bucket(s: Sample[], n: number) {
  if (s.length <= n) return s;
  const t0 = s[0].t;
  const span = s[s.length - 1].t - t0 || 1;
  const out: Sample[] = [];
  let cur: Sample[] = [];
  let k = 0;
  const flush = () => {
    if (!cur.length) return;
    const alts = cur.map((c) => c.altFt).filter((a): a is number => a != null);
    out.push({ t: cur[Math.floor(cur.length / 2)].t, altFt: alts.length ? alts.reduce((a, b) => a + b, 0) / alts.length : null, kt: cur.reduce((a, c) => a + c.kt, 0) / cur.length, i: cur[0].i });
    cur = [];
  };
  for (const x of s) {
    const b = Math.min(n - 1, Math.floor(((x.t - t0) / span) * n));
    if (b !== k) {
      flush();
      k = b;
    }
    cur.push(x);
  }
  flush();
  return out;
}

/** „schöne“ Achsenschritte */
function niceStep(range: number, target: number) {
  const raw = range / Math.max(1, target);
  const mag = 10 ** Math.floor(Math.log10(raw || 1));
  return [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
}

const TIME_STEPS = [1, 2, 5, 10, 15, 20, 30, 60, 120].map((m) => m * 60000);

/**
 * Höhe und Geschwindigkeit über der Zeit – zwei Diagramme übereinander mit gemeinsamer Zeitachse
 * (keine zwei Skalen in einem Diagramm). Antippen/Ziehen zeigt Zeitstempel und Werte und meldet den Punkt
 * an die Karte (`onCursor`).
 */
export default function TrackProfile({ track, units, height = 220, onCursor }: { track: Track; units: Units; /** Höhe der Diagrammfläche (px) */ height?: number; onCursor?: (p: GpsPoint | null) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(360);
  const [cur, setCur] = useState<Sample | null>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth || 360));
    ro.observe(el);
    setW(el.clientWidth || 360);
    return () => ro.disconnect();
  }, []);

  const all = useMemo(() => samples(track.points), [track]);
  const pad = { l: 44, r: 12 };
  const plotW = Math.max(50, w - pad.l - pad.r);
  const line = useMemo(() => bucket(all, Math.round(plotW)), [all, plotW]);
  if (all.length < 2) return null;

  const t0 = all[0].t;
  const t1 = all[all.length - 1].t;
  const x = (t: number) => pad.l + ((t - t0) / (t1 - t0 || 1)) * plotW;

  const alts = all.map((s) => s.altFt).filter((a): a is number => a != null);
  const hasAlt = alts.length > 1;
  // Aufteilung: Titel oben (16), Abstand mit Titel zwischen den Diagrammen (22), Zeitachse unten (20)
  const altTop = 16;
  const gap = 22;
  const panelH = Math.max(36, Math.floor((height - altTop - gap - 20) / 2));

  const panel = (top: number, vals: (number | null)[], min: number, max: number, unitTicks: (v: number) => number) => {
    const span = max - min || 1;
    const y = (v: number) => top + panelH - ((v - min) / span) * panelH;
    let d = '';
    let pen = false;
    line.forEach((s, k) => {
      const v = vals[k];
      if (v == null) {
        pen = false;
        return;
      }
      d += `${pen ? 'L' : 'M'}${x(s.t).toFixed(1)},${y(v).toFixed(1)}`;
      pen = true;
    });
    const step = niceStep(unitTicks(max) - unitTicks(min), 3);
    const ticks: number[] = [];
    for (let u = Math.ceil(unitTicks(min) / step) * step; u <= unitTicks(max) + 1e-9; u += step) ticks.push(u);
    return { d, y, ticks, area: d ? `${d}L${x(line[line.length - 1].t).toFixed(1)},${top + panelH}L${x(line[0].t).toFixed(1)},${top + panelH}Z` : '' };
  };

  // Höhe: Achse in der gewählten Einheit, Werte intern in ft
  const altMin = hasAlt ? Math.min(...alts) : 0;
  const altMax = hasAlt ? Math.max(...alts) : 1;
  const altLo = altMin - (altMax - altMin) * 0.05;
  const A = panel(altTop, line.map((s) => s.altFt), altLo, altMax, (ft) => altVal(ft, units));
  const ktMax = Math.max(10, ...all.map((s) => s.kt)) * 1.05;
  const spdTop = altTop + panelH + gap;
  const S = panel(spdTop, line.map((s) => s.kt), 0, ktMax, (kt) => speedVal(kt, units));
  const H = spdTop + panelH + 20;

  const tStep = TIME_STEPS.find((s) => (plotW / ((t1 - t0) / s)) >= 62) ?? TIME_STEPS[TIME_STEPS.length - 1];
  const tTicks: number[] = [];
  for (let t = Math.ceil(t0 / tStep) * tStep; t <= t1; t += tStep) tTicks.push(t);

  const pick = (clientX: number) => {
    const r = box.current?.getBoundingClientRect();
    if (!r) return;
    const t = t0 + ((clientX - r.left - pad.l) / plotW) * (t1 - t0);
    let lo = 0;
    let hi = all.length - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (all[m].t < t) lo = m;
      else hi = m;
    }
    const s = Math.abs(all[lo].t - t) < Math.abs(all[hi].t - t) ? all[lo] : all[hi];
    setCur(s);
    onCursor?.(track.points[s.i]);
  };
  const clear = () => {
    setCur(null);
    onCursor?.(null);
  };

  // Ereignis in der Nähe des Cursors (±20 s) für die Anzeige
  const near = cur ? track.events.find((e) => Math.abs(e.t - cur.t) <= 20000) : undefined;
  const fmtSec = (t: number) => `${fmtTime(t)}:${String(new Date(t).getUTCSeconds()).padStart(2, '0')}`;
  const altText = (ft: number | null) => (ft == null ? '–' : `${Math.round(altVal(ft, units)).toLocaleString('de-DE')} ${altUnit(units)}`);
  const spdText = (kt: number) => `${Math.round(speedVal(kt, units))} ${speedUnit(units)}`;
  const maxAlt = hasAlt ? altText(altMax) : '–';
  const maxSpd = spdText(Math.max(...all.map((s) => s.kt)));

  const grid = (P: ReturnType<typeof panel>, toInternal: (u: number) => number, label: string) =>
    P.ticks.map((u) => {
      const yy = P.y(toInternal(u));
      return (
        <g key={`${label}${u}`}>
          <line x1={pad.l} x2={pad.l + plotW} y1={yy} y2={yy} className="tp-grid" />
          <text x={pad.l - 6} y={yy + 4} textAnchor="end" className="tp-tick">{Math.round(u).toLocaleString('de-DE')}</text>
        </g>
      );
    });

  return (
    <div className="track-profile">
      <div className="tp-readout" aria-live="polite">
        {cur ? (
          <>
            <b>{fmtSec(cur.t)}</b> <span className="muted">{tzLabel()}</span> · <b>{altText(cur.altFt)}</b> · <b>{spdText(cur.kt)}</b>
            {near && <> · <span className="tp-dot" style={{ background: eventColor(near) }} />{eventName(near)}</>}
          </>
        ) : (
          <span className="muted">Max. {maxAlt} · {maxSpd} – zum Ablesen tippen oder ziehen</span>
        )}
      </div>
      <div
        ref={box}
        className="tp-plot"
        onPointerDown={(e) => {
          (e.target as Element).setPointerCapture?.(e.pointerId);
          pick(e.clientX);
        }}
        onPointerMove={(e) => (e.pointerType === 'mouse' || e.buttons) && pick(e.clientX)}
        onPointerLeave={(e) => e.pointerType === 'mouse' && clear()}
      >
        <svg width={w} height={H} role="img" aria-label={`Höhenprofil und Geschwindigkeit, ${fmtTime(t0)} bis ${fmtTime(t1)} ${tzLabel()}. Maximale Höhe ${maxAlt}, maximale Geschwindigkeit ${maxSpd}.`}>
          <text x={pad.l} y={altTop - 5} className="tp-title">Höhe (GPS, {altUnit(units)} MSL)</text>
          {hasAlt ? (
            <>
              {grid(A, (u) => (units.alt === 'm' ? u / 0.3048 : u), 'a')}
              <path d={A.area} className="tp-area" />
              <path d={A.d} className="tp-line" />
            </>
          ) : (
            <text x={pad.l + 4} y={altTop + panelH / 2} className="tp-tick">Keine Höhendaten im Track</text>
          )}
          <text x={pad.l} y={spdTop - 5} className="tp-title">Geschwindigkeit über Grund ({speedUnit(units)})</text>
          {grid(S, (u) => (units.speed === 'kmh' ? u / 1.852 : u), 's')}
          <path d={S.d} className="tp-line" />
          {/* Zeitachse + Ereignisse */}
          {tTicks.map((t) => (
            <g key={t}>
              <line x1={x(t)} x2={x(t)} y1={spdTop + panelH} y2={spdTop + panelH + 4} className="tp-axis" />
              <text x={x(t)} y={spdTop + panelH + 15} textAnchor="middle" className="tp-tick">{fmtTime(t)}</text>
            </g>
          ))}
          <line x1={pad.l} x2={pad.l + plotW} y1={spdTop + panelH} y2={spdTop + panelH} className="tp-axis" />
          {/* Landungen über den Starts zeichnen – beim Touch-and-Go liegen beide nur Sekunden auseinander */}
          {[...track.events].sort((a, b) => (a.type === b.type ? 0 : a.type === 'takeoff' ? -1 : 1)).map((e, k) => (
            <g key={k}>
              <line x1={x(e.t)} x2={x(e.t)} y1={altTop} y2={spdTop + panelH} className="tp-event" />
              <circle cx={x(e.t)} cy={spdTop + panelH} r={4.5} fill={eventColor(e)} className="tp-event-dot" />
            </g>
          ))}
          {cur && (
            <g>
              <line x1={x(cur.t)} x2={x(cur.t)} y1={altTop - 4} y2={spdTop + panelH} className="tp-cursor" />
              {cur.altFt != null && hasAlt && <circle cx={x(cur.t)} cy={A.y(cur.altFt)} r={4.5} className="tp-cursor-dot" />}
              <circle cx={x(cur.t)} cy={S.y(cur.kt)} r={4.5} className="tp-cursor-dot" />
            </g>
          )}
        </svg>
      </div>
    </div>
  );
}

/** Legende der Ereignis-Farben (Karte und Diagramm) */
export function EventLegend({ className = '' }: { className?: string }) {
  return (
    <div className={`tp-legend small ${className}`}>
      <span><span className="tp-dot" style={{ background: EVENT_COLOR.takeoff }} />Start</span>
      <span><span className="tp-dot" style={{ background: EVENT_COLOR.touch_and_go }} />Touch-and-Go</span>
      <span><span className="tp-dot" style={{ background: EVENT_COLOR.landing }} />Landung</span>
    </div>
  );
}
