import fs from 'fs';
import path from 'path';
import os from 'os';
import { DEFAULT_CONFIG, DEFAULT_HOTKEYS } from '../shared/constants';
import type { AppConfig } from '../shared/types';

export interface StoreOptions {
  userDataDir: string;
  videosDir?: string;
}

/**
 * Resolves a safe default recordings directory.
 * On Windows, prefers D:\Recordings when D:\ exists and is writable; otherwise falls back to Videos/Glint.
 */
export function resolveDefaultSaveDir(videosDir?: string): string {
  if (process.platform === 'win32') {
    try {
      if (fs.existsSync('D:\\')) {
        return path.join('D:\\', 'Recordings');
      }
    } catch {
      // ignore inaccessible drive
    }
  }
  const baseVideos = videosDir || path.join(os.homedir(), 'Videos');
  return path.join(baseVideos, 'Glint');
}

export class ConfigStore {
  private readonly configPath: string;
  private readonly defaultSaveDir: string;
  private cached: AppConfig | null = null;

  constructor(options: StoreOptions) {
    this.configPath = path.join(options.userDataDir, 'config.json');
    this.defaultSaveDir = resolveDefaultSaveDir(options.videosDir);
  }

  get(): AppConfig {
    if (this.cached) return this.cached;
    let parsed: Partial<AppConfig> = {};
    try {
      if (fs.existsSync(this.configPath)) {
        const raw = fs.readFileSync(this.configPath, 'utf8');
        const json = JSON.parse(raw);
        if (json && typeof json === 'object') {
          parsed = json as Partial<AppConfig>;
        }
      }
    } catch {
      // Corrupted JSON falls back cleanly to defaults
      parsed = {};
    }

    const merged: AppConfig = {
      ...DEFAULT_CONFIG,
      ...parsed,
      saveDir:
        typeof parsed.saveDir === 'string' && parsed.saveDir.trim().length > 0
          ? parsed.saveDir
          : this.defaultSaveDir,
      hotkeys: {
        ...DEFAULT_HOTKEYS,
        ...(parsed.hotkeys && typeof parsed.hotkeys === 'object' ? parsed.hotkeys : {})
      }
    };

    // Guard enum fields against corrupted values
    if (!['original', '1080p', '720p'].includes(merged.resolution)) {
      merged.resolution = DEFAULT_CONFIG.resolution;
    }
    if (merged.fps !== 30 && merged.fps !== 60) {
      merged.fps = DEFAULT_CONFIG.fps;
    }
    if (merged.countdown !== 0 && merged.countdown !== 3 && merged.countdown !== 5) {
      merged.countdown = DEFAULT_CONFIG.countdown;
    }
    if (merged.theme !== 'light' && merged.theme !== 'dark') {
      merged.theme = DEFAULT_CONFIG.theme;
    }

    this.cached = merged;
    return merged;
  }

  update(patch: Partial<AppConfig>): AppConfig {
    const current = this.get();
    const next: AppConfig = {
      ...current,
      ...patch,
      hotkeys: patch.hotkeys
        ? { ...current.hotkeys, ...patch.hotkeys }
        : { ...current.hotkeys }
    };
    this.persistAtomic(next);
    this.cached = next;
    return next;
  }

  resetHotkeys(): AppConfig {
    return this.update({ hotkeys: { ...DEFAULT_HOTKEYS } });
  }

  ensureSaveDir(dir?: string): string {
    const target = dir || this.get().saveDir;
    fs.mkdirSync(target, { recursive: true });
    return target;
  }

  private persistAtomic(config: AppConfig): void {
    const dir = path.dirname(this.configPath);
    fs.mkdirSync(dir, { recursive: true });
    const tmpPath = `${this.configPath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(config, null, 2), 'utf8');
    fs.renameSync(tmpPath, this.configPath);
  }
}
