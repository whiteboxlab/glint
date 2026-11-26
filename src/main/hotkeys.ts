import { globalShortcut } from 'electron';
import type { HotkeyConfig, HotkeyRegisterResult } from '../shared/types';

export interface HotkeyHandlers {
  toggleRecord: () => void;
  pauseResume: () => void;
  toggleFloatingBar: () => void;
  selectRegion: () => void;
}

export class HotkeyManager {
  private registered = new Set<string>();

  apply(config: HotkeyConfig, handlers: HotkeyHandlers): HotkeyRegisterResult {
    this.unregisterAll();

    const failed: HotkeyRegisterResult['failed'] = [];
    const entries: Array<[keyof HotkeyConfig, string, () => void]> = [
      ['toggleRecord', config.toggleRecord, handlers.toggleRecord],
      ['pauseResume', config.pauseResume, handlers.pauseResume],
      ['toggleFloatingBar', config.toggleFloatingBar, handlers.toggleFloatingBar],
      ['selectRegion', config.selectRegion, handlers.selectRegion]
    ];

    const seen = new Set<string>();
    for (const [action, accelerator, handler] of entries) {
      const normalized = (accelerator || '').trim();
      if (!normalized) continue;
      if (seen.has(normalized.toLowerCase())) {
        failed.push({ action, accelerator: normalized, reason: '与其他快捷键重复' });
        continue;
      }
      seen.add(normalized.toLowerCase());

      try {
        const ok = globalShortcut.register(normalized, handler);
        if (ok) {
          this.registered.add(normalized);
        } else {
          failed.push({ action, accelerator: normalized, reason: '已被系统或其他应用占用' });
        }
      } catch (err) {
        failed.push({
          action,
          accelerator: normalized,
          reason: err instanceof Error ? err.message : '快捷键格式无效'
        });
      }
    }

    return { ok: failed.length === 0, failed };
  }

  unregisterAll(): void {
    for (const acc of this.registered) {
      try {
        globalShortcut.unregister(acc);
      } catch {
        // ignore
      }
    }
    this.registered.clear();
  }
}
