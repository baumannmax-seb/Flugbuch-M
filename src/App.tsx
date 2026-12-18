import { useEffect, useMemo, useRef, useState } from 'react';
import { db, requestPersistentStorage, type LogEntry } from './lib/db';
import { exportBackup, lastBackupAt } from './lib/backup';
import { setUtcMode } from './lib/time';
import { loadAirfields } from './lib/airfields';
import { loadOfmx } from './lib/ofmxStore';
import { DEFAULT_APP_SETTINGS, loadSettings, saveSettings, type AppSettings } from './lib/settings';
import { Recorder, type RecorderState } from './lib/recorder';
import Logbook from './components/Logbook';
import PreflightSheet from './components/PreflightSheet';
import Onboarding from './components/Onboarding';
import Stats from './components/Stats';
import SettingsView from './components/SettingsView';
import NavMap from './components/NavMap';
import RecIcon from './components/RecIcon';
import Home from './components/Home';
import EntryForm from './components/EntryForm';
import DraftSheet from './components/DraftSheet';
import { listDrafts, type Draft } from './lib/drafts';
import { BrandMark, IconHome, IconBook, IconSliders, IconStats } from './components/Icons';

type Tab = 'home' | 'log' | 'stats' | 'settings';

export default function App() {
  const [tab, setTab] = useState<Tab>('home');
  const [editEntry, setEditEntry] = useState<LogEntry | null>(null);
  const [entries, setEntries] = useState<LogEntry[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_APP_SETTINGS);
  const [ready, setReady] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const [preflight, setPreflight] = useState(false);
  const [onboarding, setOnboarding] = useState(false);
  const [logMenu, setLogMenu] = useState(false);
  const [lastBackup, setLastBackup] = useState<number | null>(null);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [openDraft, setOpenDraft] = useState<Draft | null>(null);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  // Zeitzone für alle Datums-/Uhrzeitanzeigen (UTC oder Ortszeit) – vor dem Rendern der Kinder setzen
  setUtcMode(settings.logbook.utc);

  const reloadEntries = () => db.listEntries().then(setEntries);

  const recorder = useMemo(() => new Recorder(() => settingsRef.current, () => reloadEntries()), []);
  const [rec, setRec] = useState<RecorderState>(recorder.state);

  useEffect(() => {
    let done = false;
    (async () => {
      const [s] = await Promise.all([loadSettings(), loadAirfields()]);
      await loadOfmx().catch(() => null); // openflightmaps-Daten (falls importiert) einmischen
      if (done) return;
      setSettings(s);
      settingsRef.current = s;
      const list = await db.listEntries();
      setEntries(list);
      // Einrichtung nur bei wirklich neuer Installation zeigen (keine Flüge, kein Name, kein Luftfahrzeug)
      if (!(await db.get<boolean>('onboarded'))) {
        if (!list.length && !s.pilotName && !s.aircraft.length) setOnboarding(true);
        else await db.set('onboarded', true);
      }
      if (!recorder.state.active) await recorder.restore();
      if (recorder.state.active) {
        setTab('home');
        setNavOpen(true);
      }
      setReady(true);
      // Daten dauerhaft speichern lassen (Safari löscht sonst ggf. nach 7 Tagen ohne Nutzung)
      requestPersistentStorage();
    })();
    const unsub = recorder.subscribe(setRec);
    // Zurück im Vordergrund: Flüge speichern, deren Speichern im Hintergrund gescheitert ist (iOS trennt dort die Datenbank)
    const onVis = () => {
      if (document.visibilityState === 'visible') recorder.retryPendingSaves();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      done = true;
      unsub();
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [recorder]);

  // Entwürfe (Aufzeichnungen ohne erkannten Start) nach dem Laden, nach jedem Aufzeichnungsende und auf der Übersicht neu lesen
  const reloadDrafts = () => listDrafts().then(setDrafts, () => {});
  useEffect(() => {
    if (ready && !rec.active) reloadDrafts();
  }, [ready, rec.active, rec.info, tab]);

  // Stand des letzten Backups für den Hinweis auf dem Startbildschirm
  useEffect(() => {
    if (tab === 'home') lastBackupAt().then((t) => setLastBackup(t ?? null));
  }, [tab]);

  // Darstellung: hell / dunkel / automatisch (System)
  useEffect(() => {
    const t = settings.theme ?? 'auto';
    if (t === 'auto') document.documentElement.removeAttribute('data-theme');
    else document.documentElement.setAttribute('data-theme', t);
    const dark = t === 'dark' || (t === 'auto' && window.matchMedia?.('(prefers-color-scheme: dark)').matches);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0f2a22' : '#f6efe4');
  }, [settings.theme]);

  const updateSettings = (s: AppSettings) => {
    setSettings(s);
    saveSettings(s);
  };

  if (!ready) return <div className="content muted center">Lade …</div>;

  return (
    <div className="app">
      {/* Marke nur in der Seitenleiste breiter Bildschirme; auf dem iPhone trägt der Startbildschirm das Zeichen */}
      <div className="brand brand-optional">
        <BrandMark size={34} />
        Platzrunde
      </div>
      <div className="header">
        <h1 className={tab === 'home' ? 'home-title' : ''}>
          {tab === 'home' && (
            <>
              <BrandMark size={46} />
              Platzrunde
            </>
          )}
          {tab === 'log' && 'Flugbuch'}
          {tab === 'stats' && 'Auswertung'}
          {tab === 'settings' && 'Einstellungen'}
        </h1>
        <div className="header-actions">
          {rec.active && (
            <button className="rec-pill" onClick={() => setNavOpen(true)}>
              <RecIcon size={18} spinning /> Flug läuft
            </button>
          )}
          {tab === 'log' && (
            <button className="menu-btn" aria-label="Menü" onClick={() => setLogMenu(true)}>⋮</button>
          )}
        </div>
      </div>
      <div className="content">
        {tab === 'home' && (
          <Home
            entries={entries}
            settings={settings}
            rec={rec}
            recorder={recorder}
            onStartFlight={() => setPreflight(true)}
            onOpenLog={() => setTab('log')}
            onOpenEntry={setEditEntry}
            onOpenMap={() => setNavOpen(true)}
            onOpenNav={() => setNavOpen(true)}
            lastBackup={lastBackup}
            drafts={drafts}
            onOpenDraft={setOpenDraft}
            onBackup={async () => {
              try {
                if (await exportBackup(settings)) setLastBackup(Date.now());
              } catch (e) {
                alert('Backup fehlgeschlagen: ' + (e as Error).message);
              }
            }}
          />
        )}
        {tab === 'log' && (
          <Logbook entries={entries} settings={settings} onSettings={updateSettings} onChange={reloadEntries} menuOpen={logMenu} onMenuClose={() => setLogMenu(false)} onRecord={() => { setTab('home'); setPreflight(true); }} />
        )}
        {tab === 'stats' && <Stats entries={entries} settings={settings} />}
        {tab === 'settings' && <SettingsView settings={settings} onChange={updateSettings} onDataChanged={reloadEntries} recorder={recorder} onOpenNav={() => setNavOpen(true)} />}
      </div>
      <nav className="tabbar">
        {(
          [
            ['home', <IconHome key="h" />, 'Übersicht'],
            ['log', <IconBook key="b" />, 'Flugbuch'],
            ['stats', <IconStats key="s" />, 'Auswertung'],
            ['settings', <IconSliders key="e" />, 'Einstellungen'],
          ] as [Tab, JSX.Element, string][]
        ).map(([k, ico, label]) => (
          <button key={k} className={tab === k ? 'active' : ''} aria-current={tab === k ? 'page' : undefined} onClick={() => setTab(k)}>
            {ico}
            <span>{label}</span>
          </button>
        ))}
      </nav>
      {editEntry && (
        <EntryForm
          initial={editEntry}
          settings={settings}
          onSettings={updateSettings}
          onClose={(changed) => {
            setEditEntry(null);
            if (changed) reloadEntries();
          }}
        />
      )}
      {openDraft && (
        <DraftSheet
          draft={openDraft}
          settings={settings}
          onSettings={updateSettings}
          onClose={(changed) => {
            setOpenDraft(null);
            if (changed) {
              reloadEntries();
              reloadDrafts();
            }
          }}
        />
      )}
      {onboarding && (
        <Onboarding
          settings={settings}
          onDone={(s) => {
            updateSettings(s);
            setOnboarding(false);
            db.set('onboarded', true);
          }}
        />
      )}
      {preflight && !rec.active && (
        <PreflightSheet
          recorder={recorder}
          settings={settings}
          onSettings={updateSettings}
          onClose={() => setPreflight(false)}
          onStarted={() => {
            setPreflight(false);
            setTab('home');
            setNavOpen(true);
          }}
        />
      )}
      {navOpen && <NavMap recorder={recorder} rec={rec} settings={settings} onSettings={updateSettings} onClose={() => setNavOpen(false)} />}
    </div>
  );
}
