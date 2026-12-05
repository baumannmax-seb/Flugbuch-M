import type { AppSettings } from '../lib/settings';
import AircraftArt from './AircraftArt';
import PlacesCard from './PlacesCard';
import type { LogEntry } from '../lib/db';
import { fmtDate, fmtDuration } from '../lib/geo';
import { asPilot, classesInUse, entryMinutes, experience, flightTime, paxCurrency, totals } from '../lib/stats';
import { CLASS_LABEL } from '../lib/settings';
import { yearOf } from '../lib/time';

const h = (min: number) => fmtDuration(min * 60000);

export default function Stats({ entries, settings }: { entries: LogEntry[]; settings: AppSettings }) {
  const now = Date.now();
  const basis = settings.logbook.timeBasis;
  const sum = (l: LogEntry[]) => totals(l, basis);
  const own = entries.filter(asPilot);
  const classes = classesInUse(entries, settings);

  const byReg = new Map<string, LogEntry[]>();
  for (const e of own) byReg.set(e.aircraftReg, [...(byReg.get(e.aircraftReg) ?? []), e]);
  const byYear = new Map<number, LogEntry[]>();
  for (const e of own) {
    const y = yearOf(flightTime(e));
    byYear.set(y, [...(byYear.get(y) ?? []), e]);
  }
  const total = sum(entries);

  return (
    <div className="stats-grid">
      <div className="kpis">
        <div className="kpi"><div className="v">{h(total.min)}</div><div className="l">Gesamt h</div></div>
        <div className="kpi"><div className="v">{total.n}</div><div className="l">Flüge</div></div>
        <div className="kpi"><div className="v">{total.ldg}</div><div className="l">Landungen</div></div>
      </div>

      <div className="card stats-hangar">
        <h2>Hangar</h2>
        <div className="hangar-stats">
          {[...byReg.entries()]
            .sort((a, b) => sum(b[1]).min - sum(a[1]).min)
            .map(([reg, l]) => {
              const s = sum(l);
              const ac = settings.aircraft.find((a) => a.reg === reg) ?? { reg, type: l[0]?.aircraftType ?? '' };
              const last = Math.max(...l.map(flightTime));
              return (
                <div key={reg || '–'} className="hangar-stat">
                  <AircraftArt ac={ac} small />
                  <div className="hangar-meta">
                    <span className="reg">{reg || '–'}</span>
                    <span className="type">{ac.type}</span>
                  </div>
                  <div className="hangar-nums">
                    <div><b>{h(s.min)}</b><span>Stunden</span></div>
                    <div><b>{s.n}</b><span>Flüge</span></div>
                    <div><b>{s.ldg}</b><span>Landungen</span></div>
                  </div>
                  <div className="small muted">zuletzt {fmtDate(last)}</div>
                </div>
              );
            })}
        </div>
      </div>

      <div className="card">
        <h2>Nach Funktion</h2>
        <table className="stats">
          <tbody>
            {(
              [
                ['PIC', 'PIC'],
                ['DUAL', 'Schulung (mit FI)'],
                ['FI', 'als Fluglehrer'],
                ['PAX', 'Mitflug'],
              ] as const
            ).map(([k, label]) => {
              const l = entries.filter((e) => e.role === k);
              // Mitflüge zählen nicht in die eigenen Summen – hier trotzdem ausweisen
              const s = k === 'PAX' ? { n: l.length, min: l.reduce((a, e) => a + entryMinutes(e, basis), 0) } : sum(l);
              return s.n ? <tr key={k}><td>{label}</td><td>{s.n} {s.n === 1 ? "Flug" : "Flüge"}</td><td>{h(s.min)}</td></tr> : null;
            })}
          </tbody>
        </table>
      </div>

      <div className="card">
        <h2>Passagiermitnahme (90 Tage)</h2>
        <div className="paxlist">
          {classes.length === 0 && <p className="muted" style={{ margin: 0 }}>Noch keine eigenen Flüge.</p>}
          {classes.map((c) => {
            const p = paxCurrency(entries, settings, c, now);
            return (
              <div key={c} className={`fact ${p.ok ? (p.soon ? 'warn' : 'ok') : 'bad'}`}>
                <span className="dot" />
                <div>
                  <b>{CLASS_LABEL[c]}</b>
                  <span>
                    {p.ok ? `gültig bis ${fmtDate(p.validUntil!)}` : 'derzeit keine Fluggäste'} · {p.ldg90} Starts/Landungen in 90 Tagen (min. 3)
                  </span>
                </div>
              </div>
            );
          })}
        </div>
        <p className="small muted" style={{ marginBottom: 0 }}>
          Gezählt werden Flüge als PIC und Schulungsflüge, getrennt nach Klasse – nicht Mitflüge und nicht Flüge als Fluglehrer. Jede Landung zählt als ein Start und eine Landung.
        </p>
      </div>

      <div className="card">
        <h2>Erfahrung für die Verlängerung</h2>
        <table className="stats">
          <thead><tr><th>Klasse</th><th>Zeitraum</th><th>Stunden</th><th>davon PIC</th><th>mit FI</th><th>Ldg</th></tr></thead>
          <tbody>
            {classes.flatMap((c) =>
              ([12, 24] as const).map((mo) => {
                const x = experience(entries, settings, mo === 12 ? 365 : 730, c, now);
                return (
                  <tr key={c + mo}>
                    <td>{c}</td>
                    <td>{mo} Mon.</td>
                    <td>{h(x.min)}</td>
                    <td>{h(x.picMin)}</td>
                    <td>{h(x.dualMin)}</td>
                    <td>{x.ldg}</td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
        <p className="small muted" style={{ marginBottom: 0 }}>
          Zur Orientierung, z. B. SEP: 12 h (davon 6 h PIC), 12 Starts und Landungen und 1 h mit Lehrer in den 12 Monaten vor Ablauf; LAPL/UL: über 24 Monate. Maßgeblich sind deine Lizenz und die geltenden Vorschriften.
        </p>
      </div>

      <div className="card">
        <h2>Nach Jahr</h2>
        <table className="stats">
          <thead><tr><th>Jahr</th><th>Flüge</th><th>Ldg</th><th>Zeit</th></tr></thead>
          <tbody>
            {[...byYear.entries()].sort((a, b) => b[0] - a[0]).map(([y, l]) => {
              const s = sum(l);
              return <tr key={y}><td>{y}</td><td>{s.n}</td><td>{s.ldg}</td><td>{h(s.min)}</td></tr>;
            })}
          </tbody>
        </table>
      </div>

      <PlacesCard entries={entries} settings={settings} />
    </div>
  );
}
