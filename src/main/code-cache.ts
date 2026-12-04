/**
 * The engine keeps compiled code for the site's scripts in the profile, and it matches kept
 * code to a script by the script's address and length, not by its text. The app hands the
 * scripts to the window reworded, so a build with other wording rules delivers another text
 * under the same address, possibly of the same length.
 *
 * In Electron 45 kept code was never seen to be used for a script's first compile after a
 * start (tests/e2e/probe-code-cache.mjs shows what the engine does), so one build's code did
 * not reach another build's text in any test, and nothing is lost by not keeping it from one
 * start to the next. This is the safeguard for the case that it ever is used: the kept code is
 * thrown away at every start, before the first window opens. That also covers a profile that
 * an older build used in between, which a note of the last build's rules would not.
 */

/** The part of a session this needs. */
export interface CodeCaches {
  clearCodeCaches(options: { urls?: string[] }): Promise<void>;
}

/**
 * Throws away the compiled code kept in the profile. Waits no longer than `limitMs`, because
 * the app must start even if the engine never answers; returns false when that limit was
 * reached. A refusal by the engine is passed on to the caller.
 */
export async function dropCompiledCode(session: CodeCaches, limitMs = 5000): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<false>((resolve) => {
    timer = setTimeout(() => resolve(false), limitMs);
  });
  const cleared = session.clearCodeCaches({ urls: [] }).then(() => true as const);
  // If the limit wins, a later refusal has nobody waiting for it.
  cleared.catch(() => undefined);
  try {
    return await Promise.race([cleared, limit]);
  } finally {
    clearTimeout(timer);
  }
}
