import { BrowserWindow, desktopCapturer, screen, session, type DesktopCapturerSource } from 'electron';
import { DISPLAY_SELECT_TTL_MS } from '../shared/constants';
import type { CaptureSource, DisplayInfo } from '../shared/types';

interface PendingDisplaySelection {
  sourceId: string;
  withSystemAudio: boolean;
  expiresAt: number;
}

export class DisplayManager {
  private pendingSelection: PendingDisplaySelection | null = null;
  private handlerInstalled = false;

  installDisplayMediaHandler(): void {
    if (this.handlerInstalled) return;
    this.handlerInstalled = true;

    session.defaultSession.setDisplayMediaRequestHandler(
      async (_request, callback) => {
        const pending = this.pendingSelection;
        this.pendingSelection = null;

        if (!pending || Date.now() > pending.expiresAt) {
          // Fallback cleanly to primary screen if called without prior prepare
          const sources = await desktopCapturer.getSources({ types: ['screen'] });
          if (sources.length === 0) {
            callback({});
            return;
          }
          callback({ video: sources[0], audio: 'loopback' });
          return;
        }

        const isWindow = pending.sourceId.startsWith('window:');
        const sources = await desktopCapturer.getSources({
          types: isWindow ? ['window', 'screen'] : ['screen', 'window']
        });

        const matched =
          sources.find((s) => s.id === pending.sourceId) ||
          sources.find((s) => s.id.startsWith('screen:')) ||
          sources[0];

        if (!matched) {
          callback({});
          return;
        }

        if (pending.withSystemAudio) {
          callback({ video: matched, audio: 'loopback' });
        } else {
          callback({ video: matched });
        }
      },
      { useSystemPicker: false }
    );
  }

  prepareSelection(sourceId: string, withSystemAudio: boolean): void {
    this.pendingSelection = {
      sourceId,
      withSystemAudio,
      expiresAt: Date.now() + DISPLAY_SELECT_TTL_MS
    };
  }

  async listDisplays(): Promise<DisplayInfo[]> {
    const displays = screen.getAllDisplays();
    const primaryId = screen.getPrimaryDisplay().id;
    const screenSources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: { width: 1, height: 1 }
    });

    return displays.map((d, idx) => {
      const matched =
        screenSources.find((s) => String(s.display_id) === String(d.id)) ||
        screenSources[idx] ||
        screenSources[0];
      const isPrimary = d.id === primaryId;
      return {
        id: String(d.id),
        sourceId: matched ? matched.id : `screen:${idx}:0`,
        label: isPrimary ? `主显示器 (${d.bounds.width}×${d.bounds.height})` : `显示器 ${idx + 1} (${d.bounds.width}×${d.bounds.height})`,
        bounds: { ...d.bounds },
        scaleFactor: d.scaleFactor || 1,
        isPrimary
      };
    });
  }

  async listCaptureSources(ownWindows: Array<BrowserWindow | null>): Promise<CaptureSource[]> {
    const ownMediaIds = new Set<string>();
    const ownTitles = new Set<string>(['Glint', 'Glint Bar', 'Glint Region', 'Glint Frame']);

    for (const win of ownWindows) {
      if (!win || win.isDestroyed()) continue;
      try {
        ownMediaIds.add(win.getMediaSourceId());
      } catch {
        // ignore
      }
      const title = win.getTitle();
      if (title) ownTitles.add(title);
    }

    const displays = screen.getAllDisplays();
    const primaryId = screen.getPrimaryDisplay().id;
    const displayMap = new Map(displays.map((d, idx) => [String(d.id), { display: d, idx }]));

    const rawSources: DesktopCapturerSource[] = await desktopCapturer.getSources({
      types: ['screen', 'window'],
      thumbnailSize: { width: 420, height: 240 },
      fetchWindowIcons: true
    });

    const screens: CaptureSource[] = [];
    const windows: CaptureSource[] = [];

    for (const src of rawSources) {
      const isScreen = src.id.startsWith('screen:');
      if (!isScreen) {
        if (ownMediaIds.has(src.id)) continue;
        if (!src.name || !src.name.trim()) continue;
        if (ownTitles.has(src.name.trim())) continue;
        const size = src.thumbnail.getSize();
        if (size.width === 0 || size.height === 0) continue;
        windows.push({
          id: src.id,
          name: src.name.trim(),
          kind: 'window',
          thumbnailDataUrl: src.thumbnail.toDataURL(),
          appIconDataUrl:
            src.appIcon && !src.appIcon.isEmpty() ? src.appIcon.toDataURL() : undefined
        });
      } else {
        const entry = displayMap.get(String(src.display_id));
        const d = entry?.display || displays[screens.length];
        const isPrimary = d ? d.id === primaryId : screens.length === 0;
        const label = d
          ? isPrimary
            ? `主屏幕 ${d.bounds.width}×${d.bounds.height}`
            : `屏幕 ${(entry?.idx ?? screens.length) + 1} ${d.bounds.width}×${d.bounds.height}`
          : src.name || `屏幕 ${screens.length + 1}`;
        screens.push({
          id: src.id,
          name: label,
          kind: 'screen',
          displayId: d ? String(d.id) : src.display_id,
          thumbnailDataUrl: src.thumbnail.toDataURL(),
          bounds: d ? { ...d.bounds } : undefined,
          scaleFactor: d?.scaleFactor ?? 1
        });
      }
    }

    return [...screens, ...windows];
  }
}
