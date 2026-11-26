import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { ConfigStore } from '../src/main/store';
import { DEFAULT_HOTKEYS } from '../src/shared/constants';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glint-store-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const d of tempDirs.splice(0)) {
    fs.rmSync(d, { recursive: true, force: true });
  }
});

describe('main/store ConfigStore', () => {
  it('loads defaults cleanly and persists updates atomically', () => {
    const dir = makeTempDir();
    const store = new ConfigStore({ userDataDir: dir, videosDir: path.join(dir, 'Videos') });

    const initial = store.get();
    expect(initial.fps).toBe(60);
    expect(initial.systemAudio).toBe(true);
    expect(initial.hotkeys).toEqual(DEFAULT_HOTKEYS);

    const updated = store.update({ fps: 30, theme: 'dark', countdown: 5 });
    expect(updated.fps).toBe(30);
    expect(updated.theme).toBe('dark');
    expect(updated.countdown).toBe(5);

    // Reload from a fresh instance to verify persistence
    const store2 = new ConfigStore({ userDataDir: dir, videosDir: path.join(dir, 'Videos') });
    expect(store2.get().fps).toBe(30);
    expect(store2.get().theme).toBe('dark');
    expect(store2.get().countdown).toBe(5);
  });

  it('recovers gracefully from corrupted config.json and invalid enum values', () => {
    const dir = makeTempDir();
    fs.writeFileSync(path.join(dir, 'config.json'), '{broken json!!!', 'utf8');
    const store = new ConfigStore({ userDataDir: dir });
    expect(store.get().resolution).toBe('original');

    fs.writeFileSync(
      path.join(dir, 'config.json'),
      JSON.stringify({ fps: 999, resolution: '8k', theme: 'neon' }),
      'utf8'
    );
    const store2 = new ConfigStore({ userDataDir: dir });
    expect(store2.get().fps).toBe(60);
    expect(store2.get().resolution).toBe('original');
    expect(store2.get().theme).toBe('light');
  });

  it('resets hotkeys without clobbering other fields', () => {
    const dir = makeTempDir();
    const store = new ConfigStore({ userDataDir: dir });
    store.update({
      theme: 'dark',
      hotkeys: { ...DEFAULT_HOTKEYS, toggleRecord: 'Alt+Shift+9' }
    });
    expect(store.get().hotkeys.toggleRecord).toBe('Alt+Shift+9');
    const reset = store.resetHotkeys();
    expect(reset.hotkeys.toggleRecord).toBe(DEFAULT_HOTKEYS.toggleRecord);
    expect(reset.theme).toBe('dark');
  });
});
