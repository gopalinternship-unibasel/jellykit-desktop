import { describe, expect, it } from 'vitest';
import { dropCompiledCode } from '../../src/main/code-cache';

/** A session that notes how often its compiled code was thrown away. */
function fakeSession(answer: 'done' | 'refuses' | 'never' | 'refuses late' = 'done') {
  const calls: Array<{ urls?: string[] }> = [];
  return {
    calls,
    clearCodeCaches: (options: { urls?: string[] }): Promise<void> => {
      calls.push(options);
      if (answer === 'done') return Promise.resolve();
      if (answer === 'refuses') return Promise.reject(new Error('the cache is busy'));
      if (answer === 'refuses late') return new Promise((_resolve, reject) => setTimeout(() => reject(new Error('too late')), 40));
      return new Promise(() => undefined);
    },
  };
}

describe('compiled code kept in the profile', () => {
  it('is thrown away, all of it, at every start', async () => {
    const session = fakeSession();
    expect(await dropCompiledCode(session)).toBe(true);
    expect(await dropCompiledCode(session)).toBe(true);
    expect(session.calls).toEqual([{ urls: [] }, { urls: [] }]);
  });

  it('passes on a refusal by the engine', async () => {
    await expect(dropCompiledCode(fakeSession('refuses'))).rejects.toThrow('the cache is busy');
  });

  it('does not hold up the start when the engine never answers', async () => {
    const started = performance.now();
    expect(await dropCompiledCode(fakeSession('never'), 30)).toBe(false);
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it('is not troubled by a refusal that comes after the limit', async () => {
    const unhandled: unknown[] = [];
    const note = (reason: unknown): void => void unhandled.push(reason);
    process.on('unhandledRejection', note);
    try {
      expect(await dropCompiledCode(fakeSession('refuses late'), 10)).toBe(false);
      await new Promise((resolve) => setTimeout(resolve, 80));
      expect(unhandled).toEqual([]);
    } finally {
      process.off('unhandledRejection', note);
    }
  });
});
