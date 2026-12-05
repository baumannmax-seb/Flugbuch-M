import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import L from 'leaflet';
import { db, type LogEntry, type Track } from '../lib/db';
import type { AppSettings } from '../lib/settings';
import { EARTH_CIRCUMFERENCE_M, summarizePlaces, type PlacesSummary } from '../lib/places';
import { distance } from '../lib/geo';
import { fmtDate } from '../lib/time';
import { distText } from '../lib/units';
import { applyLayers } from './tiles';
import { listMbtiles } from '../lib/mbtiles';

type Mode = 'places' | 'tracks';

const PLACE_COLOR = '#163d31';
const ROUTE_COLOR = '#1565c0';
const TRACK_COLOR = '#ff3d00';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Track für die Heatmap ausdünnen: nur Punkte mit ≥ 60 m Abstand zum vorigen */
function thin(t: Track): [number, number][] {
  const out: [number, number][] = [];
  let last: { lat: number; lon: number } | null = null;
  for (const p of t.points) {
    if (last && distance(last.lat, last.lon, p.lat, p.lon) < 60) continue;
    out.push([p.lat, p.lon]);
    last = p;
  }
  return out;
}

function PlacesMap({ sum, tracks, mode, settings, className, interactive }: { sum: PlacesSummary; tracks: Track[]; mode: Mode; settings: AppSettings; className: string; interactive: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    const map = L.map(ref.current, { zoomControl: interactive, attributionControl: false, preferCanvas: true });
    let alive = true;
    listMbtiles().then((mbt) => alive && applyLayers(map, settings, mbt, settings.mapLayer, settings.overlays)).catch(() => {});
    const bounds = L.latLngBounds([]);
    const maxRoute = Math.max(1, ...sum.routes.map((r) => r.count));
    const maxLdg = Math.max(1, ...sum.places.map((p) => p.landings));

    if (mode === 'places') {
      // Verbindungen: Dicke nach Häufigkeit
      for (const r of [...sum.routes].reverse()) {
        L.polyline(
          [
            [r.a.lat, r.a.lon],
            [r.b.lat, r.b.lon],
          ],
          { color: ROUTE_COLOR, weight: 1.5 + 6 * Math.sqrt(r.count / maxRoute), opacity: 0.55 }
        )
          .bindTooltip(`${r.a.icao} – ${r.b.icao}: ${r.count}×`)
          .addTo(map);
      }
    } else {
      // Heatmap: alle Flugwege halbtransparent übereinander – häufig Geflogenes wird kräftiger
      const renderer = L.canvas({ padding: 0.3 });
      for (const t of tracks) {
        const ll = thin(t);
        if (ll.length < 2) continue;
        L.polyline(ll, { color: TRACK_COLOR, weight: 3, opacity: 0.45, renderer, interactive: false }).addTo(map);
        for (const p of ll) bounds.extend(p);
      }
    }

    // Plätze: Fläche nach Zahl der Landungen, kleinste zuerst (große liegen unten nicht drüber)
    for (const p of [...sum.places].reverse()) {
      const r = mode === 'places' ? 5 + 22 * Math.sqrt(p.landings / maxLdg) : 4;
      const m = L.circleMarker([p.field.lat, p.field.lon], {
        radius: r,
        color: '#fff',
        weight: p.home ? 3 : 1.5,
        fillColor: PLACE_COLOR,
        fillOpacity: mode === 'places' ? 0.75 : 0.9,
      })
        .bindPopup(
          `<b>${esc(p.field.icao)}</b> ${esc(p.field.name)}${p.home ? ' · Heimatplatz' : ''}<br>` +
            `${p.landings} Landung${p.landings === 1 ? '' : 'en'} · ${p.flights} Flug${p.flights === 1 ? '' : 'e'}<br>` +
            `erster Besuch ${fmtDate(p.first)} · zuletzt ${fmtDate(p.last)}`
        )
        .addTo(map);
      // Flugwege: auf die Wege zoomen, Plätze nur, wenn es keine Wege gibt
      if (mode === 'places' || !tracks.length) bounds.extend(m.getLatLng());
    }
    // die häufigsten Plätze beschriften
    if (mode === 'places')
      for (const p of sum.places.slice(0, 6))
        L.tooltip({ permanent: true, direction: 'right', offset: [8, 0], className: 'place-label' }).setLatLng([p.field.lat, p.field.lon]).setContent(p.field.icao).addTo(map);

    const fit = () => {
      if (bounds.isValid()) map.fitBounds(bounds, { padding: [24, 24], maxZoom: mode === 'tracks' ? 13 : 11 });
      else map.setView([51, 10], 6);
    };
    fit();
    // Vollbild: die endgültige Größe steht erst nach dem Einblenden fest – in der ersten Sekunde neu einpassen
    const created = Date.now();
    const ro = new ResizeObserver(() => {
      map.invalidateSize();
      if (Date.now() - created < 1000) fit();
    });
    ro.observe(ref.current);
    return () => {
      alive = false;
      ro.disconnect();
      map.remove();
    };
  }, [sum, tracks, mode, settings, interactive]);
  return <div ref={ref} className={className} />;
}

function ModeSwitch({ mode, onChange, trackCount }: { mode: Mode; onChange: (m: Mode) => void; trackCount: number }) {
  return (
    <div className="seg" role="radiogroup" aria-label="Kartenansicht">
      <button type="button" role="radio" aria-checked={mode === 'places'} className={mode === 'places' ? 'on' : ''} onClick={() => onChange('places')}>Plätze</button>
      <button type="button" role="radio" aria-checked={mode === 'tracks'} className={mode === 'tracks' ? 'on' : ''} onClick={() => onChange('tracks')}>Flugwege ({trackCount})</button>
    </div>
  );
}

function TopList({ sum, limit }: { sum: PlacesSummary; limit: number }) {
  const max = Math.max(1, ...sum.places.map((p) => p.landings));
  return (
    <ol className="place-top">
      {sum.places.slice(0, limit).map((p) => (
        <li key={p.field.icao}>
          <span className="pt-name"><b>{p.field.icao}</b> <span className="muted">{p.field.name}</span></span>
          <span className="pt-bar"><span style={{ width: `${(100 * p.landings) / max}%` }} /></span>
          <span className="pt-n">{p.landings}</span>
        </li>
      ))}
    </ol>
  );
}

/** Auswertung „Wo ich war“: Plätze-Karte / Flugwege-Heatmap, Kennzahlen und häufigste Plätze */
export default function PlacesCard({ entries, settings }: { entries: LogEntry[]; settings: AppSettings }) {
  const [tracks, setTracks] = useState<Track[] | null>(null);
  const [mode, setMode] = useState<Mode>('places');
  const [full, setFull] = useState(false);

  useEffect(() => {
    let alive = true;
    db.listTracks()
      .then((l) => alive && setTracks(l))
      .catch(() => alive && setTracks([]));
    return () => {
      alive = false;
    };
  }, [entries]);

  // nur Tracks, die zu einem Eintrag gehören
  const used = useMemo(() => {
    const ids = new Set(entries.map((e) => e.trackId).filter(Boolean));
    return (tracks ?? []).filter((t) => ids.has(t.id));
  }, [tracks, entries]);
  const sum = useMemo(() => summarizePlaces(entries, new Map(used.map((t) => [t.id, t]))), [entries, used]);

  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setFull(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [full]);

  if (!entries.length) return null;
  const year = new Date().getFullYear();
  const world = (100 * sum.trackDistM) / EARTH_CIRCUMFERENCE_M;

  return (
    <div className="card places-card">
      <h2>Wo ich war</h2>
      {tracks == null ? (
        <p className="muted small">Lade …</p>
      ) : !sum.places.length ? (
        <p className="muted small">Noch keine Flüge mit bekannten Flugplätzen (Von/Nach).</p>
      ) : (
        <>
          <div className="place-facts">
            <div><b>{sum.places.length}</b><span>Plätze</span></div>
            <div><b>{sum.newThisYear.length}</b><span>neu {year}</span></div>
            <div>
              <b>{sum.farthest ? distText(sum.farthest.distM, settings.units) : '–'}</b>
              <span>weitester{sum.farthest ? ` (${sum.farthest.place.field.icao})` : ''}</span>
            </div>
            <div>
              <b>{sum.trackFlights ? distText(sum.trackDistM, settings.units) : '–'}</b>
              <span>{sum.trackFlights ? `geflogen (${world.toLocaleString('de-DE', { maximumFractionDigits: world < 1 ? 1 : 0 })} % um die Erde)` : 'Strecke (GPS)'}</span>
            </div>
          </div>

          <ModeSwitch mode={mode} onChange={setMode} trackCount={used.length} />
          <div className="mini-map-wrap">
            {!full && <PlacesMap sum={sum} tracks={used} mode={mode} settings={settings} className="mini-map places-map" interactive={false} />}
            {full && <div className="mini-map places-map" />}
            <button type="button" className="map-full-btn" aria-label="Karte im Vollbild" onClick={() => setFull(true)}>⤢</button>
          </div>
          {mode === 'tracks' && !used.length && <p className="small muted">Noch keine Flüge mit GPS-Track – aufzeichnen oder im Flug „GPS-Track hinzufügen“.</p>}

          <h3 className="places-sub">Häufigste Plätze (Landungen)</h3>
          <TopList sum={sum} limit={5} />
          {sum.newThisYear.length > 0 && (
            <p className="small" style={{ marginBottom: 0 }}>
              <b>Neu {year}:</b> {sum.newThisYear.map((p) => `${p.field.icao} (${fmtDate(p.first).slice(0, 6)})`).join(', ')}
            </p>
          )}
          <p className="small muted" style={{ marginBottom: 0 }}>
            Landungen mit GPS-Track werden dem Platz zugeordnet, an dem sie stattfanden (auch Touch-and-Gos); sonst zählen sie am Zielplatz.
            {sum.unknown > 0 && ` ${sum.unknown} Flug${sum.unknown === 1 ? '' : 'e'} mit Plätzen außerhalb der Flugplatz-Datenbank fehlen auf der Karte.`}
          </p>
        </>
      )}

      {full &&
        createPortal(
          <div className="track-full" role="dialog" aria-modal="true" aria-label="Wo ich war – Vollbild">
            <div className="track-full-head">
              <b className="serif">Wo ich war</b>
              <ModeSwitch mode={mode} onChange={setMode} trackCount={used.length} />
              <button type="button" className="close-x" aria-label="Vollbild schließen" onClick={() => setFull(false)}>✕</button>
            </div>
            <div className="track-full-map-wrap">
              <PlacesMap sum={sum} tracks={used} mode={mode} settings={settings} className="track-full-map" interactive />
            </div>
            <div className="places-full-list">
              <TopList sum={sum} limit={50} />
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
