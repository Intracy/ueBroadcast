import { loadEnvFile, readAppConfig, seedProductions, PRODUCTIONS_DIR } from './core/config';
import { UebApp, VERSION } from './core/app';
import { applyStoredSettings } from './core/settings';
import { createHttpServer } from './http';
import { createRelayServer } from './core/relay';

loadEnvFile();
const seeded = seedProductions();
if (seeded.length) console.log(`Beispiel-Produktionen nach ${PRODUCTIONS_DIR} kopiert: ${seeded.join(', ')}`);
const cfg = applyStoredSettings(readAppConfig());
const app = new UebApp(cfg);
app.start();

const server = createHttpServer(app);
server.listen(cfg.port, () => {
  const prod = app.active?.config.name ?? '–';
  console.log(`
  ueBroadcast ${VERSION}
  Regie:      http://localhost:${cfg.port}
  Overlay:    ${cfg.publicUrl}/overlay.html?view=program
  Produktion: ${prod}
  OBS:        ${cfg.obsUrl ?? 'Simulation (OBS_URL nicht gesetzt)'}
`);
});

// Eigener Port nur für Split-Daten der Runner (über das Internet erreichbar machen, z. B. Tailscale Funnel)
const relay =
  cfg.relayPort > 0
    ? createRelayServer({
        secret: () => app.relaySecret,
        knownFeed: (id) => !!app.active?.config.feeds.some((f) => f.id === id),
        ingest: (id, data) => app.active?.ingest(id, data),
      })
    : null;
relay?.on('error', (err) => console.warn(`Relay-Port ${cfg.relayPort}: ${err.message}`));
relay?.listen(cfg.relayPort, () => {
  console.log(
    `  Relay:      Port ${cfg.relayPort} (nur Split-Daten der Runner)${cfg.relayUrl ? ` · ${cfg.relayUrl}` : ''}`,
  );
});

let stopping = false;
const shutdown = async () => {
  if (stopping) return;
  stopping = true;
  await app.stop();
  server.close();
  relay?.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
