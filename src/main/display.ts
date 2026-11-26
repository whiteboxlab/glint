import { BrowserWindow, desktopCapturer, screen, session, type DesktopCapturerSource } from 'electron';
import { DISPLAY_SELECT_TTL_MS } from '../shared/constants';
import { alignEven } from '../shared/utils';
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

  /**
   * Synchronous zero-capture monitor enumeration (<0.1ms) used by instant region overlay launch.
   */
  listDisplaysFast(): DisplayInfo[] {
    const displays = screen.getAllDisplays();
    const primaryId = screen.getPrimaryDisplay().id;
    return displays.map((d, idx) => {
      const isPrimary = d.id === primaryId;
      const sf = d.scaleFactor || 1;
      const physW = alignEven(Math.round(d.bounds.width * sf), 2);
      const physH = alignEven(Math.round(d.bounds.height * sf), 2);
      return {
        id: String(d.id),
        sourceId: `screen:${idx}:0`,
        label: isPrimary
          ? `主显示器 (${physW}×${physH})`
          : `显示器 ${idx + 1} (${physW}×${physH})`,
        bounds: { ...d.bounds },
        scaleFactor: sf,
        isPrimary
      };
    });
  }

  async listDisplays(): Promise<DisplayInfo[]> {
    const base = this.listDisplaysFast();
    const screenSources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: { width: 1, height: 1 }
    });

    return base.map((d, idx) => {
      const matched =
        screenSources.find((s) => String(s.display_id) === d.id) ||
        screenSources[idx] ||
        screenSources[0];
      return {
        ...d,
        sourceId: matched ? matched.id : d.sourceId
      };
    });
  }

  private encodeFastThumbnail(img: Electron.NativeImage): string {
    try {
      const jpeg = img.toJPEG(72);
      if (jpeg && jpeg.length > 0) {
        return `data:image/jpeg;base64,${jpeg.toString('base64')}`;
      }
    } catch {
      // fall back to PNG if needed
    }
    return img.toDataURL();
  }

  async listCaptureSources(
    ownWindows: Array<BrowserWindow | null>,
    filter: 'all' | 'screen' | 'window' = 'all'
  ): Promise<CaptureSource[]> {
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

    const types: Array<'screen' | 'window'> =
      filter === 'screen' ? ['screen'] : filter === 'window' ? ['window'] : ['screen', 'window'];

    const rawSources: DesktopCapturerSource[] = await desktopCapturer.getSources({
      types,
      thumbnailSize: { width: 320, height: 180 },
      fetchWindowIcons: filter !== 'screen'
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
          thumbnailDataUrl: this.encodeFastThumbnail(src.thumbnail),
          appIconDataUrl:
            src.appIcon && !src.appIcon.isEmpty() ? src.appIcon.toDataURL() : undefined
        });
      } else {
        const entry = displayMap.get(String(src.display_id));
        const d = entry?.display || displays[screens.length];
        const isPrimary = d ? d.id === primaryId : screens.length === 0;
        const sf = d?.scaleFactor || 1;
        const physW = d ? alignEven(Math.round(d.bounds.width * sf), 2) : 0;
        const physH = d ? alignEven(Math.round(d.bounds.height * sf), 2) : 0;
        const label = d
          ? isPrimary
            ? '主屏幕'
            : `屏幕 ${(entry?.idx ?? screens.length) + 1} (${physW}×${physH})`
          : src.name || `屏幕 ${screens.length + 1}`;
        screens.push({
          id: src.id,
          name: label,
          kind: 'screen',
          displayId: d ? String(d.id) : src.display_id,
          thumbnailDataUrl: this.encodeFastThumbnail(src.thumbnail),
          bounds: d ? { ...d.bounds } : undefined,
          scaleFactor: d?.scaleFactor ?? 1
        });
      }
    }

    return [...screens, ...windows];
  }
}
