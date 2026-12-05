import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import L from 'leaflet';
import type { Track } from '../lib/db';
import type { GpsPoint } from '../lib/flightDetector';
import { applyLayers } from './tiles';
import { listMbtiles } from '../lib/mbtiles';
import type { AppSettings } from '../lib/settings';
import TrackProfile, { EventLegend, eventColor } from './TrackProfile';

/** Leaflet-Karte mit Strecke, Start-/Landungs-Markern und optional der Position aus dem Diagramm */
function TrackMapView({ track, settings, cursor, className, interactive }: { track: Track; settings: AppSettings; cursor?: GpsPoint | null; className: string; interactive: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markRef = useRef<L.CircleMarker | null>(null);

  useEffect(() => {
    if (!ref.current || track.points.length === 0) return;
    const map = L.map(ref.current, { zoomControl: interactive, attributionControl: false });
    mapRef.current = map;
    let alive = true;
    listMbtiles().then((mbt) => alive && applyLayers(map, settings, mbt, settings.mapLayer, settings.overlays)).catch(() => {});
    const line = L.polyline(
      track.points.map((p) => [p.lat, p.lon] as [number, number]),
      { color: '#ff4081', weight: 3 }
    ).addTo(map);
    for (const e of track.events) {
      const color = eventColor(e);
      L.circleMarker([e.lat, e.lon], { radius: 6, color, fillColor: color, fillOpacity: 1 })
        .bindTooltip(e.type === 'takeoff' ? 'Start' : e.kind === 'touch_and_go' ? 'Touch-and-Go' : 'Landung')
        .addTo(map);
    }
    map.fitBounds(line.getBounds(), { padding: [20, 20] });
    // Vollbild: Größe steht erst nach dem Einblenden fest
    const ro = new ResizeObserver(() => map.invalidateSize());
    ro.observe(ref.current);
    return () => {
      alive = false;
      ro.disconnect();
      map.remove();
      mapRef.current = null;
      markRef.current = null;
    };
  }, [track, settings, interactive]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!cursor) {
      markRef.current?.remove();
      markRef.current = null;
      return;
    }
    const ll: [number, number] = [cursor.lat, cursor.lon];
    if (!markRef.current) markRef.current = L.circleMarker(ll, { radius: 8, color: '#fff', weight: 3, fillColor: '#1565c0', fillOpacity: 1 }).addTo(map);
    else markRef.current.setLatLng(ll);
    if (!map.getBounds().pad(-0.1).contains(ll)) map.panTo(ll, { animate: false });
  }, [cursor]);

  return <div ref={ref} className={className} />;
}

/**
 * Karte eines aufgezeichneten Fluges. Über ⤢ im Vollbild – dann mit Höhen- und Geschwindigkeitsdiagramm
 * darunter; Antippen im Diagramm zeigt die Position auf der Karte.
 */
export default function TrackMap({ track, settings }: { track: Track; settings: AppSettings }) {
  const [full, setFull] = useState(false);
  const [cursor, setCursor] = useState<GpsPoint | null>(null);
  // Karte ~70 %, Diagramme ~30 % der Bildschirmhöhe (abzüglich Kopfzeile und Werte-Zeile)
  const [vh, setVh] = useState(() => window.innerHeight);
  useEffect(() => {
    const on = () => setVh(window.innerHeight);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  const chartH = Math.max(150, Math.round(vh * 0.3) - 34);

  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setFull(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [full]);

  return (
    <>
      <div className="mini-map-wrap">
        {!full && <TrackMapView track={track} settings={settings} className="mini-map" interactive={false} />}
        {full && <div className="mini-map" />}
        <button type="button" className="map-full-btn" aria-label="Karte im Vollbild mit Höhe und Geschwindigkeit" onClick={() => setFull(true)}>
          ⤢
        </button>
      </div>
      {full &&
        createPortal(
          <div className="track-full" role="dialog" aria-modal="true" aria-label="Flugweg im Vollbild">
            <div className="track-full-head">
              <b className="serif">Flugweg</b>
              <button type="button" className="close-x" aria-label="Vollbild schließen" onClick={() => { setFull(false); setCursor(null); }}>✕</button>
            </div>
            <div className="track-full-map-wrap">
              <TrackMapView track={track} settings={settings} cursor={cursor} className="track-full-map" interactive />
              <EventLegend className="map-legend" />
            </div>
            <TrackProfile track={track} units={settings.units} height={chartH} onCursor={setCursor} />
          </div>,
          document.body
        )}
    </>
  );
}
