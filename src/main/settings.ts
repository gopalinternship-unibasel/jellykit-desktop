import { EventEmitter } from 'node:events';
import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DEFAULT_SETTINGS, applySettingsPatch, sanitizeSettings } from '../shared/settings-schema';
import type { DeepPartial, Settings } from '../shared/types';

/** Small synchronous JSON file store; used for settings, window state and download history. */
export class JsonFile<T> {
  constructor(private readonly file: string) {}

  read(fallback: T): T {
    try {
      return JSON.parse(readFileSync(this.file, 'utf8')) as T;
    } catch {
      return fallback;
    }
  }

  /** The error of the last failed write, for the caller to log. */
  lastError: unknown = null;

  /**
   * Writes the value through a temporary file. Returns false when it could not be saved;
   * a failed write must never take the app down, so it does not throw.
   */
  write(value: T): boolean {
    const tmp = this.file + '.tmp';
    try {
      mkdirSync(path.dirname(this.file), { recursive: true });
      writeFileSync(tmp, JSON.stringify(value, null, 2));
      renameWithRetry(tmp, this.file);
      this.lastError = null;
      return true;
    } catch (error) {
      this.lastError = error;
      try {
        unlinkSync(tmp);
      } catch {
        /* nothing was left behind */
      }
      return false;
    }
  }
}

/** Blocks the thread for a few milliseconds; only used between rename attempts. */
function pause(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * Renames, retrying briefly: on Windows a virus scanner or the search indexer can hold the
 * target open for a moment, and the rename then fails with EPERM or EBUSY.
 */
function renameWithRetry(from: string, to: string, attempts = 3): void {
  for (let i = 1; ; i++) {
    try {
      renameSync(from, to);
      return;
    } catch (error) {
      if (i >= attempts) throw error;
      pause(40 * i);
    }
  }
}

export interface SettingsEvents {
  change: [next: Settings, previous: Settings];
  /** The new settings apply for this run but could not be written to disk. */
  saveFailed: [error: unknown];
}

export class SettingsStore extends EventEmitter<SettingsEvents> {
  private current: Settings;
  private readonly file: JsonFile<unknown>;

  constructor(filePath: string) {
    super();
    this.file = new JsonFile<unknown>(filePath);
    this.current = sanitizeSettings(this.file.read(null), DEFAULT_SETTINGS, process.platform);
  }

  get value(): Settings {
    return this.current;
  }

  update(patch: DeepPartial<Settings>): Settings {
    const previous = this.current;
    const next = applySettingsPatch(previous, patch, process.platform);
    if (JSON.stringify(next) === JSON.stringify(previous)) return previous;
    this.current = next;
    const saved = this.file.write(next);
    this.emit('change', next, previous);
    if (!saved) this.emit('saveFailed', this.file.lastError);
    return next;
  }
}
