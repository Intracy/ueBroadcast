import { EventEmitter } from 'node:events';
import type { AppState, ProductionSummary } from '../../shared/types';
import type { AppConfig, ProductionConfig } from './config';
import { DATA_DIR, loadProductionConfigs, writeJsonFile } from './config';
import { join } from 'node:path';
import { mkdirSync, writeFileSync } from 'node:fs';
import { AvatarStore, twitchLogin } from './avatars';
import { publicUrlForObs } from './publicUrl';
import type { AppSettingsPatch, ProductionSettings, SettingsResponse } from '../../shared/settings';
import {
  SETTINGS_FILE,
  appSettingsView,
  mergeAppSettings,
  mergeProductionSettings,
  productionSettingsView,
} from './settings';
import { Production } from './production';
import { ObsController, ObsSetupError } from '../obs/obsController';
import { TwitchClient } from '../integrations/twitch';
import { FORMATS, formatById } from '../formats';
import { ActionError } from '../formats/types';
import { webBuildId } from './build';
import { relayCode, relaySecret, tokenMatches } from './relay';

export const VERSION = '0.1.0';

/** Hält OBS-Verbindung, Twitch, die Liste der Produktionen und die aktive Produktion. */
export class UebApp extends EventEmitter {
  readonly obs: ObsController;
  readonly twitch: TwitchClient;
  readonly avatars: AvatarStore;
  configs: ProductionConfig[] = [];
  configErrors: string[] = [];
  configFiles = new Map<string, string>();
  active: Production | null = null;
  private buildTimer: NodeJS.Timeout | null = null;
  private secret: string | null = null;
  private lastBuild: string | null = null;

  constructor(
    public cfg: AppConfig,
    private readonly opts: {
      productionsDir?: string;
      persist?: boolean;
      settingsFile?: string;
      avatars?: AvatarStore;
    } = {},
  ) {
    super();
    // Ohne Speichern (Tests) auch nichts aus dem Netz laden
    this.avatars =
      opts.avatars ?? new AvatarStore(join(DATA_DIR, 'avatars'), opts.persist === false ? null : undefined);
    this.avatars.on('change', () => this.active?.refreshAvatars());
    this.avatars.on('log', (text: string) => {
      console.log(`[Profilbilder] ${text}`);
      this.active?.addLog('system', text);
    });
    this.obs = new ObsController(cfg.obsUrl, cfg.obsPassword);
    this.twitch = new TwitchClient(cfg.twitch);
    this.obs.on('status', () => this.emit('change'));
    this.obs.on('log', (text: string) => this.active?.addLog('obs', text));
    this.obs.on('connected', () => {
      // Schon eingerichtet: beim Verbinden fehlende Quellen ergänzen und Adressen abgleichen (ändert nichts doppelt)
      const sync = async () => {
        if (this.obs.status.setupDone) {
          try {
            const notes = await this.obs.setup();
            for (const n of notes) this.active?.addLog('obs', n);
          } catch (err) {
            this.active?.addLog('obs', `OBS: ${err instanceof Error ? err.message : String(err)}`);
          }
        }
        await this.active?.syncObs();
        await this.writeObsDiagnosis().catch(() => undefined);
      };
      void sync();
    });
  }

  start(): void {
    this.reloadConfigs();
    for (const err of this.configErrors) console.warn(`[Konfiguration] ${err}`);
    const initial =
      this.configs.find((c) => c.id === this.cfg.defaultProduction) ??
      this.configs.find((c) => c.format === 'sm64-marathon') ??
      this.configs[0];
    if (initial) this.activate(initial.id);
    this.obs.start();
    // Neuer Web-Build (Update): Clients laden über die Build-Kennung neu, OBS frischt die Overlay-Quelle auf
    this.lastBuild = webBuildId();
    this.buildTimer = setInterval(() => {
      const build = webBuildId();
      if (build === this.lastBuild) return;
      this.lastBuild = build;
      this.active?.addLog('system', 'Neue Oberfläche ausgeliefert – Regie und Overlay laden neu');
      this.emit('change');
      void this.obs.reloadOverlay();
    }, 3000);
    this.buildTimer.unref?.();
  }

  async stop(): Promise<void> {
    if (this.buildTimer) clearInterval(this.buildTimer);
    this.active?.stop();
    await this.obs.stop();
  }

  reloadConfigs(): void {
    const { configs, errors, files } = loadProductionConfigs(this.opts.productionsDir);
    this.configFiles = files;
    this.configs = configs.filter((c) => {
      if (formatById(c.format)) return true;
      errors.push(`${c.id}: unbekanntes Format "${c.format}" (verfügbar: ${FORMATS.map((f) => f.id).join(', ')})`);
      return false;
    });
    this.configErrors = errors;
  }

  activate(id: string): void {
    const config = this.configs.find((c) => c.id === id);
    if (!config) throw new ActionError(`Produktion "${id}" nicht gefunden`);
    const def = formatById(config.format)!;
    this.active?.stop();
    this.active?.removeAllListeners();
    // OBS auf einem anderen Rechner kann „localhost“ nicht laden – dann die Netzwerkadresse dieses Rechners
    const publicUrl = publicUrlForObs(this.cfg.publicUrl, this.cfg.obsUrl);
    const prod = new Production(config, def, {
      obs: this.obs,
      twitch: this.twitch,
      publicUrl,
      persist: this.opts.persist,
      avatarUrl: (f) => this.avatars.url(twitchLogin(f.meta?.twitch)),
    });
    prod.on('change', () => this.emit('change'));
    this.active = prod;
    if (publicUrl !== this.cfg.publicUrl) {
      prod.addLog('obs', `OBS läuft auf einem anderen Rechner – Overlays werden über ${publicUrl} geladen`);
    }
    prod.start();
    void prod.syncObs();
    this.avatars.ensure(this.twitchLogins(config));
    this.emit('change');
  }

  /** Twitch-Kanäle der Feeds (für die Profilbilder). */
  private twitchLogins(config: ProductionConfig, feedId?: string): string[] {
    return config.feeds
      .filter((f) => !feedId || f.id === feedId)
      .map((f) => twitchLogin(f.meta?.twitch))
      .filter((l): l is string => !!l);
  }

  // ---------------------------------------------------------------- Einstellungen

  getSettings(): SettingsResponse {
    const config = this.active ? this.configs.find((c) => c.id === this.active!.config.id) : undefined;
    let production: ProductionSettings | null = config ? productionSettingsView(config) : null;
    // PBs können live in der Regie geändert worden sein – aktuellen Stand anzeigen
    const runners = (
      this.active?.getState().formatState as { runners?: Array<{ feedId: string; pbMs: number | null }> }
    )?.runners;
    if (production && Array.isArray(runners) && !this.active?.simulation) {
      production = {
        ...production,
        feeds: production.feeds.map((f) => {
          const r = runners.find((x) => x.feedId === f.id);
          if (!r) return f;
          const meta = { ...f.meta };
          if (r.pbMs) meta.pbMs = r.pbMs;
          else delete meta.pbMs;
          return { ...f, meta };
        }),
      };
    }
    const relayCodes: Record<string, string> = {};
    if (this.cfg.relayUrl && production) {
      for (const f of production.feeds) relayCodes[f.id] = relayCode(this.cfg.relayUrl, this.relaySecret, f.id);
    }
    return { app: appSettingsView(this.cfg), production, relayCodes };
  }

  /** Geheimnis für die persönlichen Relay-Codes der Runner. */
  get relaySecret(): string {
    this.secret ??= relaySecret(this.cfg.relayToken);
    return this.secret;
  }

  /** Darf diese Anfrage Split-Daten für den Feed melden? Persönlicher Code oder (im Heimnetz) der Regie-Token. */
  relayAllowed(feedId: string, token: string | undefined, local: boolean): boolean {
    if (tokenMatches(this.relaySecret, feedId, token)) return true;
    if (this.cfg.relayToken) return token === this.cfg.relayToken;
    return local;
  }

  async saveAppSettings(patch: AppSettingsPatch): Promise<void> {
    const before = this.cfg;
    const next = mergeAppSettings(before, patch, this.opts.settingsFile ?? SETTINGS_FILE);
    this.cfg = next;
    if (next.relayToken !== before.relayToken) this.secret = null;
    const obsChanged = next.obsUrl !== before.obsUrl || next.obsPassword !== before.obsPassword;
    if ((next.publicUrl !== before.publicUrl || next.obsUrl !== before.obsUrl) && this.active)
      this.activate(this.active.config.id);
    this.active?.addLog('einstellungen', 'App-Einstellungen gespeichert');
    if (obsChanged) {
      this.active?.addLog('obs', next.obsUrl ? `Verbinde mit OBS (${next.obsUrl})` : 'OBS getrennt – Simulationsmodus');
      await this.obs.configure(next.obsUrl, next.obsPassword);
    }
    this.emit('change');
  }

  async saveProductionSettings(settings: ProductionSettings): Promise<void> {
    const original = this.configs.find((c) => c.id === settings?.id);
    if (!original) throw new ActionError('Produktion nicht gefunden');
    const file = this.configFiles.get(original.id);
    if (!file) throw new ActionError('Konfigurationsdatei der Produktion nicht gefunden');
    const next = mergeProductionSettings(original, settings);
    writeJsonFile(file, next);
    this.configs = this.configs.map((c) => (c.id === next.id ? next : c));

    const oldPb = new Map(original.feeds.map((f) => [f.id, f.meta?.pbMs]));
    const added = next.feeds.filter((f) => !oldPb.has(f.id)).map((f) => f.label);
    const removed = original.feeds.filter((f) => !next.feeds.some((n) => n.id === f.id)).map((f) => f.label);

    if (this.active?.config.id === next.id) {
      this.activate(next.id);
      const prod = this.active!;
      // Geänderte PBs überschreiben den gespeicherten Run-Zustand
      for (const f of next.feeds) {
        const pb = f.meta?.pbMs;
        if (pb !== oldPb.get(f.id) || !oldPb.has(f.id)) {
          await prod
            .handleAction('format.runner.pb', { feedId: f.id, pbMs: typeof pb === 'number' ? pb : null })
            .catch(() => undefined);
        }
      }
      const parts = [
        added.length ? `neu: ${added.join(', ')}` : '',
        removed.length ? `entfernt: ${removed.join(', ')}` : '',
      ].filter(Boolean);
      prod.addLog('einstellungen', `Produktion gespeichert${parts.length ? ` (${parts.join('; ')})` : ''}`);
      if (this.obs.active && this.obs.status.setupDone) {
        // Neue Feeds und geänderte Adressen direkt in OBS übernehmen
        const notes = await this.obs.setup().catch((err) => [`OBS: ${err instanceof Error ? err.message : err}`]);
        for (const n of notes) prod.addLog('obs', n);
        await prod.syncObs();
      }
    }
    this.emit('change');
  }

  /** Bestandsaufnahme von OBS nach data/obs-diagnose/ schreiben (Bericht + Bildschirmfotos). */
  async writeObsDiagnosis(): Promise<void> {
    const { report, shots } = await this.obs.diagnose();
    const dir = join(DATA_DIR, 'obs-diagnose');
    mkdirSync(dir, { recursive: true });
    // Zusätzlich prüfen, ob der Server die Overlay-Seiten selbst ausliefert
    const urls = [this.obs.currentSpec?.overlayUrl, this.obs.currentSpec?.backgroundUrl].filter(Boolean) as string[];
    const selfCheck: Record<string, string> = {};
    for (const u of urls) {
      selfCheck[u] = await fetch(u, { signal: AbortSignal.timeout(3000) })
        .then((r) => `HTTP ${r.status}`)
        .catch((e: unknown) => `Fehler: ${e instanceof Error ? e.message : String(e)}`);
    }
    report.selfCheck = selfCheck;
    writeFileSync(join(dir, 'bericht.json'), JSON.stringify(report, null, 2));
    for (const [name, data] of Object.entries(shots)) {
      writeFileSync(join(dir, `${name}.png`), Buffer.from(data.replace(/^data:image\/png;base64,/, ''), 'base64'));
    }
    this.active?.addLog('obs', 'OBS-Bestandsaufnahme gespeichert (data/obs-diagnose)');
  }

  /** Simulation der aktiven Produktion schalten, in der Produktionsdatei merken und neu laden. */
  async setSimulation(enabled: boolean): Promise<void> {
    if (!this.active) throw new ActionError('Keine Produktion aktiv');
    const id = this.active.config.id;
    const original = this.configs.find((c) => c.id === id);
    const file = this.configFiles.get(id);
    if (!original || !file) throw new ActionError('Konfigurationsdatei der Produktion nicht gefunden');
    if (this.active.simulation === enabled) return;
    const next: ProductionConfig = { ...original, simulation: { ...(original.simulation ?? {}), enabled } };
    writeJsonFile(file, next);
    this.configs = this.configs.map((c) => (c.id === id ? next : c));
    this.activate(id);
    this.active!.addLog('simulation', enabled ? 'Simulation eingeschaltet' : 'Simulation ausgeschaltet – Echtbetrieb');
    if (this.obs.active && this.obs.status.setupDone) await this.active!.syncObs();
    this.emit('change');
  }

  summaries(): ProductionSummary[] {
    return this.configs.map((c) => ({
      id: c.id,
      name: c.name,
      format: c.format,
      formatName: formatById(c.format)?.name ?? c.format,
      description: c.description ?? '',
      feedCount: c.feeds.length,
    }));
  }

  getState(): AppState {
    return {
      version: VERSION,
      build: webBuildId(),
      serverTime: Date.now(),
      obs: this.obs.status,
      twitch: { configured: this.twitch.configured, title: this.twitch.title },
      productions: this.summaries(),
      formats: FORMATS.map((f) => ({ id: f.id, name: f.name, description: f.description })),
      configErrors: this.configErrors,
      production: this.active?.getState() ?? null,
    };
  }

  async handleAction(action: string, payload: unknown): Promise<void> {
    const p = (payload ?? {}) as Record<string, unknown>;
    switch (action) {
      case 'production.activate':
        if (typeof p.id !== 'string') throw new ActionError('Parameter "id" fehlt');
        this.activate(p.id);
        return;
      case 'productions.reload':
        this.reloadConfigs();
        this.emit('change');
        return;
      case 'obs.setup': {
        if (!this.obs.active) {
          throw new ActionError(
            this.obs.status.mode === 'obs'
              ? `OBS ist nicht verbunden (${this.obs.status.url}) – läuft OBS und ist der WebSocket-Server an? Auf demselben Mac: ws://localhost:4455`
              : 'Keine OBS-Adresse eingetragen (Einstellungen → OBS)',
          );
        }
        try {
          const notes = await this.obs.setup();
          for (const n of notes) this.active?.addLog('obs', n);
          this.active?.addLog('obs', 'OBS eingerichtet');
          void this.writeObsDiagnosis().catch(() => undefined);
        } catch (err) {
          if (err instanceof ObsSetupError) {
            for (const n of err.notes) this.active?.addLog('obs', n);
            for (const p of err.problems) this.active?.addLog('obs', `Fehler: ${p}`);
          }
          await this.active?.syncObs().catch(() => undefined);
          this.emit('change');
          throw new ActionError(err instanceof Error ? err.message : String(err));
        }
        await this.active?.syncObs();
        this.emit('change');
        return;
      }
      case 'obs.diagnose':
        await this.writeObsDiagnosis();
        return;
      case 'obs.reconnect':
        await this.obs.reconnect();
        return;
      case 'simulation.set':
        await this.setSimulation(!!p.enabled);
        return;
      case 'avatars.refresh': {
        // Profilbilder sofort neu von Twitch holen (alle oder nur ein Feed)
        if (!this.active) throw new ActionError('Keine Produktion aktiv');
        const logins = this.twitchLogins(this.active.config, typeof p.feedId === 'string' ? p.feedId : undefined);
        if (!logins.length) throw new ActionError('Kein gültiger Twitch-Kanal eingetragen');
        this.avatars.ensure(logins, true);
        await this.avatars.settled();
        this.active.refreshAvatars();
        return;
      }
    }
    if (!this.active) throw new ActionError('Keine Produktion aktiv');
    await this.active.handleAction(action, payload);
  }
}
