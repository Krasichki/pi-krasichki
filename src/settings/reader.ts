import { ModelThinkingLevel } from "@earendil-works/pi-ai";
import { SettingsManager } from "@earendil-works/pi-coding-agent";
import {
  API_KEY_PLACEHOLDER,
  DEFAULT_SERVER_URL,
  DEFAULT_WARMUP_TIMEOUT,
  PLATFORM_PROVIDER_ID,
  SETTINGS_KEY,
  THINKING_BUDGETS,
} from "../constants";
import { warnUser } from "../ui/notifyMessages";
import { AutoloadOnMessageSettingsItem } from "./items/autoloadOnMessage";
import { PollingIntervalSettingsItem } from "./items/pollingInterval";
import { PollingTimeoutSettingsItem } from "./items/pollingTimeout";
import { ReactToModelSelectSettingsItem } from "./items/reactToModelSelect";
import { ServerTimeoutSettingsItem } from "./items/serverTimeout";
import { ShowServerModesSettingsItem } from "./items/showServerModes";
import { ShowServerUrlsSettingsItem } from "./items/showServerUrls";
import { SortBySettingsItem } from "./items/sortBy";
import {
  KrasichkiServer,
  KrasichkiSettings,
  ModelOverride,
} from "../interfaces/settings";
import type {
  ServerOptions,
  ServerSettingsResolver,
} from "../interfaces/server";
import type { SortBy } from "../interfaces/sortBy";
import { CredentialResolver } from "../utils/credentialResolver";
import { ServerUrl } from "../utils/urls";

/**
 * Read-only settings resolver.
 *
 * Owns all reading logic: merged settings, URL resolution, server configs,
 * API keys, timeouts, sort order, SSE/autoload/react flags, thinking level.
 * Implements {@link ServerSettingsResolver} so it can be injected into
 * `Server`, `ServerChannel`, and `Model`.
 */
export class SettingsReader implements ServerSettingsResolver {
  private warnings: string[] = [];

  constructor(
    private readonly settingsManager: SettingsManager,
    private readonly credentialResolver: CredentialResolver,
  ) {}

  /**
   * Returns and clears warnings collected during URL resolution.
   */
  takeWarnings(): string[] {
    const warnings = [...this.warnings];
    this.warnings.length = 0;
    return warnings;
  }

  /**
   * Reloads settings from disk and returns merged project/global settings.
   */
  private async getMergedSettings(): Promise<Record<string, any>> {
    await this.settingsManager.reload();
    return {
      ...this.settingsManager.getGlobalSettings(),
      ...this.settingsManager.getProjectSettings(),
    } as Record<string, any>;
  }

  /**
   * Convenience method for the `krasichkiSettings` key.
   */
  async getKrasichkiSettings(): Promise<KrasichkiSettings> {
    return (await this.getMergedSettings())[SETTINGS_KEY] ?? {};
  }

  /**
   * Convenience method for the merged `servers` list.
   */
  async getKrasichkiServers(): Promise<KrasichkiServer[]> {
    return (await this.getKrasichkiSettings()).servers ?? [];
  }

  /**
   * Resolves the server URLs to use (env > servers > legacy > default).
   */
  async resolveUrls(): Promise<string[]> {
    return this.resolveUrlsFrom(await this.getMergedSettings());
  }

  /**
   * URL resolution (env > servers > legacy > default) from one already-read
   * merged snapshot, so a scan never re-reads settings per step.
   *
   * When `fallback` is false the built-in default URL is not appended: the
   * platform is configured, so an empty server list means "the platform
   * only", not "a local llama.cpp server on 9931".
   */
  private resolveUrlsFrom(
    merged: Record<string, any>,
    fallback = true,
  ): string[] {
    const envUrls = this.resolveEnvUrls();
    if (envUrls.length > 0) return envUrls;

    const { servers = [] } = (merged[SETTINGS_KEY] ?? {}) as KrasichkiSettings;
    const serverUrls = servers.map((s) => this.parseUrls(s.url)).flat();
    if (serverUrls.length > 0) return serverUrls;

    const legacyUrls = merged.krasichkiServerUrl
      ? this.parseUrls(merged.krasichkiServerUrl)
      : [];
    if (legacyUrls.length > 0) return legacyUrls;

    return fallback ? [DEFAULT_SERVER_URL] : [];
  }

  /**
   * Builds the platform server entry from `KRASICHKI_URL` or
   * `krasichkiSettings.url` (env first, like the plain-server URLs).
   *
   * Absent (or invalid) URL means no platform: the extension behaves as a
   * plain llama.cpp client, which is what every configuration without the
   * key expects.
   */
  private resolvePlatformConfig(
    settings: KrasichkiSettings,
  ): ServerOptions | undefined {
    const rawUrl = process.env.KRASICHKI_URL || settings.url;
    if (typeof rawUrl !== "string" || rawUrl.trim().length === 0)
      return undefined;

    const baseUrl = ServerUrl.parse(rawUrl);
    if (!baseUrl) {
      this.warnings.push(
        warnUser(`Ignoring invalid platform url '${rawUrl}' (needs http(s)://)`),
      );
      return undefined;
    }

    return {
      baseUrl,
      kind: "krasichki",
      customId: PLATFORM_PROVIDER_ID,
      customName: "platform",
      apiKey: this.resolvePlatformKey(settings),
      nodes: settings.nodes ?? true,
      // The gateway reports each model's modalities, so capabilities come
      // from the model list itself; overrides stay for a server that names
      // none. Per-node providers inherit these through
      // `PlatformServer.nodeOptions`.
      overrides: settings.overrides ?? {},
    };
  }

  /**
   * Platform API key: `krasichkiSettings.key` (literal, `$VAR`, `!cmd`),
   * then the `KRASICHKI_KEY` environment variable, then the credential
   * stored for the `krasichki` provider in `auth.json`.
   *
   * @returns The resolved key, or the placeholder when none resolves.
   */
  private resolvePlatformKey(settings: KrasichkiSettings): string {
    const configured = settings.key;
    if (typeof configured === "string" && configured.length > 0) {
      const resolved = this.credentialResolver.resolve(configured);
      if (resolved !== API_KEY_PLACEHOLDER) return resolved;
      this.warnings.push(
        warnUser(
          `Platform key \`${configured}\` did not resolve — set KRASICHKI_KEY or use another form`,
        ),
      );
    }

    const envKey = process.env.KRASICHKI_KEY;
    if (envKey) return envKey;

    return this.credentialResolver.resolveForProvider(PLATFORM_PROVIDER_ID);
  }

  private resolveEnvUrls(): string[] {
    const raw = process.env.KRASICHKI_SERVER_URL;
    if (!raw) return [];
    return this.parseUrls(raw);
  }

  private parseUrls(raw: string): string[] {
    return raw
      .split(";")
      .map(ServerUrl.normalize)
      .filter((u) => {
        if (u.length === 0) return false;
        if (!ServerUrl.isValid(u)) {
          this.warnings.push(
            warnUser(`Ignoring invalid server URL '${u}' (needs http(s)://)`),
          );
          return false;
        }
        return true;
      });
  }

  /**
   * Resolves the override map for a given server URL.
   */
  async resolveServerOverrides(
    serverUrl: string,
  ): Promise<Record<string, ModelOverride>> {
    const serverConfig = (await this.getKrasichkiSettings()).servers?.find(
      // URLs are normalized by `resolveUrls()`; settings entries are raw,
      // so normalize both sides to match (e.g. trailing slashes)
      (s: { url: string }) => ServerUrl.normalize(s.url) === serverUrl,
    );
    return serverConfig?.overrides ?? {};
  }

  /**
   * Resolves the raw server configurations for building `Server` instances.
   * Reads the merged settings exactly once: URLs, configs and overrides all
   * derive from the same snapshot (one `reload()` per scan, not per URL).
   */
  async resolveServerConfigs(): Promise<ServerOptions[]> {
    const merged = await this.getMergedSettings();
    const krasichkiSettings = (merged[SETTINGS_KEY] ?? {}) as KrasichkiSettings;
    const platform = this.resolvePlatformConfig(krasichkiSettings);
    const urls = this.resolveUrlsFrom(merged, platform === undefined);
    const serverConfigs = krasichkiSettings.servers ?? [];

    const configs: ServerOptions[] = platform ? [platform] : [];
    for (const url of urls) {
      const config = serverConfigs.find(
        // URLs are normalized by `resolveUrlsFrom()`; settings entries are
        // raw, so normalize both sides to match (e.g. trailing slashes)
        (s: { url: string }) => ServerUrl.normalize(s.url) === url,
      );
      configs.push({
        baseUrl: url,
        customId: config?.id,
        customName: config?.name,
        headers: config?.headers,
        overrides: config?.overrides ?? {},
        models: config?.models,
      });
    }
    return configs;
  }

  /**
   * Resolves the values of a server's custom headers (literal, `$VAR`,
   * `${VAR}`, or `!command`). `$VAR` resolves against the provider's
   * credential `env` first, then `process.env`.
   *
   * Headers whose value can't be resolved (e.g. an unset env var) are
   * omitted rather than sent as a placeholder. Non-string values are
   * ignored, since the settings file is edited by hand.
   *
   * @param providerId - The provider ID the credential is stored under.
   * @param headers - The headers as written in `krasichkiSettings.servers`.
   * @returns The resolved headers, or `undefined` when none remain.
   */
  resolveHeaders(
    providerId: string,
    headers?: Record<string, string>,
  ): Record<string, string> | undefined {
    const entries = Object.entries(headers ?? {});
    if (entries.length === 0) return undefined;

    const env = this.credentialResolver.readEnv(providerId);
    const resolved: Record<string, string> = {};
    for (const [name, raw] of entries) {
      if (typeof raw !== "string") continue;
      const value = this.credentialResolver.resolve(raw, env);
      if (value !== API_KEY_PLACEHOLDER) resolved[name] = value;
    }
    return Object.keys(resolved).length > 0 ? resolved : undefined;
  }

  /**
   * Resolves API key: env var > Pi's stored credentials.
   *
   * When `KRASICHKI_SERVER_API_KEY` is set it takes precedence over any
   * credential store entry so the user can bypass registration entirely.
   *
   * @param providerId - The provider ID the credential is stored under.
   * @returns The resolved API key, or the placeholder on failure.
   */
  resolveApiKey(providerId: string): string {
    const envKey = process.env.KRASICHKI_SERVER_API_KEY;
    if (envKey) return envKey;

    return this.credentialResolver.resolveForProvider(providerId);
  }

  /**
   * Resolves the current thinking level from Pi.
   */
  resolveThinkingLevel(): ModelThinkingLevel | undefined {
    return this.settingsManager.getDefaultThinkingLevel();
  }

  /**
   * Resolves the effective thinking budgets from settings.
   */
  resolveThinkingBudgets(): Record<ModelThinkingLevel, number> {
    const settingsBudgets = this.settingsManager.getThinkingBudgets() ?? {};
    return {
      ...THINKING_BUDGETS,
      ...settingsBudgets,
    };
  }

  async resolveReactToModelSelect(): Promise<boolean> {
    return (
      (await this.getKrasichkiSettings()).reactToModelSelect ??
      ReactToModelSelectSettingsItem.defaultValue
    );
  }

  async resolveAutoloadOnMessage(): Promise<boolean> {
    return (
      (await this.getKrasichkiSettings()).autoloadOnMessage ??
      AutoloadOnMessageSettingsItem.defaultValue
    );
  }

  async resolveTimeouts(): Promise<{
    pollingInterval: number;
    pollingTimeout: number;
    serverTimeout: number;
  }> {
    const krasichkiSettings = await this.getKrasichkiSettings();
    return {
      pollingInterval:
        krasichkiSettings.pollingInterval ??
        PollingIntervalSettingsItem.defaultValue,
      pollingTimeout:
        krasichkiSettings.pollingTimeout ?? PollingTimeoutSettingsItem.defaultValue,
      serverTimeout:
        krasichkiSettings.serverTimeout ?? ServerTimeoutSettingsItem.defaultValue,
    };
  }

  async resolveServerTimeout(): Promise<number> {
    return (await this.resolveTimeouts()).serverTimeout;
  }

  async resolvePollingInterval(): Promise<number> {
    return (await this.resolveTimeouts()).pollingInterval;
  }

  async resolvePollingTimeout(): Promise<number> {
    return (await this.resolveTimeouts()).pollingTimeout;
  }

  /**
   * Maximum wait (ms) for a cold platform model to warm up.
   */
  async resolveWarmupTimeout(): Promise<number> {
    const configured = (await this.getKrasichkiSettings()).warmupTimeout;
    return configured && configured > 0
      ? configured
      : DEFAULT_WARMUP_TIMEOUT;
  }

  async resolveSortBy(): Promise<SortBy> {
    return (
      (await this.getKrasichkiSettings()).sortBy ?? SortBySettingsItem.defaultValue
    );
  }

  async resolveShowServerUrls(): Promise<boolean> {
    return (
      (await this.getKrasichkiSettings()).showServerUrls ??
      ShowServerUrlsSettingsItem.defaultValue
    );
  }

  async resolveShowServerModes(): Promise<boolean> {
    return (
      (await this.getKrasichkiSettings()).showServerModes ??
      ShowServerModesSettingsItem.defaultValue
    );
  }

  async resolveEnableSSE(): Promise<boolean> {
    return (await this.getKrasichkiSettings()).enableSSE ?? true;
  }
}
