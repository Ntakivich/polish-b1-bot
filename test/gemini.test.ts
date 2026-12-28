import { ApiError } from '@google/genai';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ModelsBusyError, resetCooldown, withFallback } from '../src/gemini.js';

const busy = () => new ApiError({ status: 503, message: 'high demand' });
/** Like a real request: it never answers, but can be aborted. */
const hang = (signal: AbortSignal) => new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));

describe('withFallback', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    resetCooldown();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('retries a busy model once, moves on, and tries it last next time', async () => {
    const calls: string[] = [];
    const run = async (m: string) => {
      calls.push(m);
      if (m === 'a') throw busy();
      return m;
    };
    const first = withFallback(['a', 'b'], run);
    await vi.advanceTimersByTimeAsync(3000);
    expect(await first).toBe('b');
    expect(await withFallback(['a', 'b'], run)).toBe('b');
    expect(calls).toEqual(['a', 'a', 'b', 'b']);
  });

  it('starts the next model beside a hanging one and drops the slow one', async () => {
    let aborted = false;
    const result = withFallback(
      ['slow', 'ok'],
      async (m, signal) => {
        if (m === 'ok') return m;
        signal.addEventListener('abort', () => (aborted = true));
        return hang(signal);
      },
      { hedgeMs: 45_000 },
    );
    await vi.advanceTimersByTimeAsync(44_000);
    expect(aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(2000);
    expect(await result).toBe('ok');
    expect(aborted).toBe(true);
  });

  it('still takes the first model’s answer if it comes before the hedge’s', async () => {
    const after = (ms: number, m: string) => new Promise<string>((r) => setTimeout(() => r(m), ms));
    const result = withFallback(['best', 'spare'], (m) => after(m === 'best' ? 60_000 : 50_000, m), { hedgeMs: 45_000 });
    await vi.advanceTimersByTimeAsync(61_000);
    expect(await result).toBe('best');
  });

  it('goes round again when every model is busy, but only until the deadline', async () => {
    let calls = 0;
    const recovers = withFallback(['a'], async () => { if (++calls < 5) throw busy(); return 'ok'; }, { deadline: Date.now() + 270_000 });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await recovers).toBe('ok');

    const deadline = Date.now() + 120_000;
    const fails = withFallback(['a'], async () => { throw busy(); }, { deadline }).catch((e) => e);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(await fails).toBeInstanceOf(ModelsBusyError);
  });

  it('does not go round again for a permanent error', async () => {
    let calls = 0;
    const run = async () => { calls++; throw new ApiError({ status: 400, message: 'bad schema' }); };
    await expect(withFallback(['a', 'b'], run, { deadline: Date.now() + 270_000 })).rejects.toThrow('bad schema');
    expect(calls).toBe(2);
  });
});
