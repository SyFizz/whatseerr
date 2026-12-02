import { mkdir, rm } from 'node:fs/promises';
import {
  Browsers,
  fetchLatestBaileysVersion,
  fetchLatestWaWebVersion,
  makeCacheableSignalKeyStore,
  makeWASocket,
  useMultiFileAuthState,
  type AuthenticationState,
  type WASocket,
  type WAVersion,
} from 'baileys';
import type { Logger } from '../logger.js';

export interface AuthStore {
  state: AuthenticationState;
  saveCreds: () => Promise<void>;
}

/** Loads (or creates) the Baileys multi-file auth state stored in `dir`. */
export async function loadAuthStore(dir: string): Promise<AuthStore> {
  await mkdir(dir, { recursive: true, mode: 0o700 });
  return useMultiFileAuthState(dir);
}

/** Deletes the stored session so that the next connection asks for a new pairing. */
export async function clearAuthStore(dir: string): Promise<void> {
  await rm(dir, { recursive: true, force: true });
}

/** Result shape shared by Baileys' version lookups, which never throw. */
export interface VersionLookupResult {
  version: WAVersion;
  isLatest: boolean;
  error?: unknown;
}

export interface VersionSources {
  /** Revision currently served by web.whatsapp.com. */
  live: (options: RequestInit) => Promise<VersionLookupResult>;
  /** Constant published in the Baileys repository, falling back to the bundled one. */
  baileys: (options: RequestInit) => Promise<VersionLookupResult>;
}

const VERSION_LOOKUP_TIMEOUT_MS = 10_000;

/**
 * Picks the WhatsApp Web revision announced by the socket. WhatsApp refuses outdated revisions
 * (405 on connect, failed linking on the phone) and the constant returned by
 * `fetchLatestBaileysVersion()` lags behind WhatsApp rollouts, so the live revision comes first.
 */
export async function resolveWaVersion(
  logger: Logger,
  sources: VersionSources = { live: fetchLatestWaWebVersion, baileys: fetchLatestBaileysVersion },
): Promise<WAVersion> {
  const live = await sources.live({ signal: AbortSignal.timeout(VERSION_LOOKUP_TIMEOUT_MS) });
  if (live.isLatest) return live.version;
  logger.warn(
    { err: live.error },
    'Could not read the live WhatsApp Web version, using the Baileys one',
  );
  const fallback = await sources.baileys({
    signal: AbortSignal.timeout(VERSION_LOOKUP_TIMEOUT_MS),
  });
  return fallback.version;
}

export type SocketFactory = (auth: AuthenticationState, logger: Logger) => Promise<WASocket>;

/** Creates the real Baileys socket with settings suited to a notification bot. */
export const createBaileysSocket: SocketFactory = async (auth, logger) => {
  const version = await resolveWaVersion(logger);
  return makeWASocket({
    version,
    logger,
    auth: { creds: auth.creds, keys: makeCacheableSignalKeyStore(auth.keys, logger) },
    browser: Browsers.ubuntu('Chrome'),
    // Stay "offline" so the phone keeps receiving notifications.
    markOnlineOnConnect: false,
    // Skip the full history, but keep Baileys' default initial sync: it carries the LID
    // mappings the session needs to stay stable.
    syncFullHistory: false,
  });
};
