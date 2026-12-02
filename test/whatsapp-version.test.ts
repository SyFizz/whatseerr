import { describe, expect, it, vi } from 'vitest';
import { createLogger } from '../src/logger.js';
import { resolveWaVersion, type VersionLookupResult } from '../src/whatsapp/socket.js';

const logger = createLogger('silent');

const result = (version: [number, number, number], isLatest: boolean): VersionLookupResult => ({
  version,
  isLatest,
});

describe('resolveWaVersion', () => {
  it('announces the live WhatsApp Web revision when it can be read', async () => {
    const baileys = vi.fn(() => Promise.resolve(result([2, 3000, 1], true)));
    const version = await resolveWaVersion(logger, {
      live: () => Promise.resolve(result([2, 3000, 2], true)),
      baileys,
    });
    expect(version).toEqual([2, 3000, 2]);
    expect(baileys).not.toHaveBeenCalled();
  });

  it('falls back to the Baileys revision when the live one cannot be read', async () => {
    const version = await resolveWaVersion(logger, {
      live: () => Promise.resolve({ ...result([2, 3000, 0], false), error: new Error('offline') }),
      baileys: () => Promise.resolve(result([2, 3000, 1], true)),
    });
    expect(version).toEqual([2, 3000, 1]);
  });

  it('bounds both lookups with an abort signal', async () => {
    const signals: unknown[] = [];
    await resolveWaVersion(logger, {
      live: (options) => {
        signals.push(options.signal);
        return Promise.resolve(result([2, 3000, 0], false));
      },
      baileys: (options) => {
        signals.push(options.signal);
        return Promise.resolve(result([2, 3000, 1], true));
      },
    });
    expect(signals).toHaveLength(2);
    for (const signal of signals) expect(signal).toBeInstanceOf(AbortSignal);
  });
});
