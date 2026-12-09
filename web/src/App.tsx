import { useHashRoute, useStore } from './api';
import { NavRail, TopBar, type Page } from './components/TopBar';
import { Home } from './components/Home';
import { Regie } from './components/Regie';
import { Toasts } from './components/Toasts';
import { Settings } from './components/Settings';
import { StatusPage } from './components/Status';
import { FeedPresence } from './components/FeedPresence';

export function App() {
  const { state, connected, offset } = useStore();
  const [route, go] = useHashRoute();

  if (!state) {
    return (
      <div className="splash">
        <div className="brand-mark" />
        <h1>ueBroadcast</h1>
        <div className="m3-progress" role="progressbar" aria-label="Lädt" />
        <p>{connected ? 'Lade Zustand …' : 'Verbinde mit dem ueBroadcast-Server …'}</p>
      </div>
    );
  }

  const [section, sub] = route.split('/');
  const page: Page =
    section === 'einstellungen'
      ? 'einstellungen'
      : section === 'produktionen' || !state.production
        ? 'produktionen'
        : section === 'status'
          ? 'status'
          : 'regie';

  return (
    <div className="app">
      <NavRail page={page} go={go} hasProduction={!!state.production} />
      <div className="app-body">
        <TopBar state={state} connected={connected} page={page} go={go} offset={offset} />
        {page === 'einstellungen' && <Settings state={state} tab={sub} go={go} />}
        {page === 'produktionen' && <Home state={state} go={go} />}
        {page === 'status' && <StatusPage production={state.production!} offset={offset} go={go} />}
        {page === 'regie' && <Regie state={state} production={state.production!} offset={offset} />}
      </div>
      {state.production && <FeedPresence production={state.production} />}
      <Toasts />
    </div>
  );
}
