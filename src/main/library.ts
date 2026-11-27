import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { clipboard, shell } from 'electron';
import { sanitizeFilename } from '../shared/utils';
import type { RecordingMeta } from '../shared/types';
import { extractVideoThumbnail, probeVideoMeta } from './encoder';

interface CachedEntry {
  mtimeMs: number;
  sizeBytes: number;
  meta: RecordingMeta;
}

export class RecordingLibrary {
  private readonly cache = new Map<string, CachedEntry>();

  async list(saveDir: string, limit = 60): Promise<RecordingMeta[]> {
    if (!saveDir || !fs.existsSync(saveDir)) {
      return [];
    }

    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(saveDir, { withFileTypes: true });
    } catch {
      return [];
    }

    const candidates: Array<{ filePath: string; filename: string; stat: fs.Stats }> = [];
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      if (!entry.name.toLowerCase().endsWith('.mp4')) continue;
      if (entry.name.includes('.part.')) continue;
      const filePath = path.join(saveDir, entry.name);
      try {
        const stat = fs.statSync(filePath);
        if (stat.size <= 0) continue;
        candidates.push({ filePath, filename: entry.name, stat });
      } catch {
        // skip inaccessible file
      }
    }

    candidates.sort((a, b) => b.stat.mtimeMs - a.stat.mtimeMs);
    const sliced = candidates.slice(0, limit);

    const results: RecordingMeta[] = [];
    for (const item of sliced) {
      const cached = this.cache.get(item.filePath);
      if (
        cached &&
        cached.mtimeMs === item.stat.mtimeMs &&
        cached.sizeBytes === item.stat.size
      ) {
        results.push(cached.meta);
        continue;
      }

      const [probe, thumbnailDataUrl] = await Promise.all([
        probeVideoMeta(item.filePath),
        extractVideoThumbnail(item.filePath)
      ]);

      const meta: RecordingMeta = {
        id: crypto.createHash('sha1').update(item.filePath).digest('hex').slice(0, 16),
        filename: item.filename,
        filePath: item.filePath,
        sizeBytes: item.stat.size,
        durationSec: probe.durationSec,
        width: probe.width,
        height: probe.height,
        createdAt: Math.round(item.stat.birthtimeMs || item.stat.mtimeMs),
        thumbnailDataUrl
      };

      this.cache.set(item.filePath, {
        mtimeMs: item.stat.mtimeMs,
        sizeBytes: item.stat.size,
        meta
      });
      results.push(meta);
    }

    return results;
  }

  async rename(filePath: string, newNameRaw: string): Promise<{ ok: boolean; newPath?: string; newFilename?: string; error?: string }> {
    if (!fs.existsSync(filePath)) {
      return { ok: false, error: '原视频文件不存在' };
    }
    const safeName = sanitizeFilename(newNameRaw);
    const dir = path.dirname(filePath);
    const nextPath = path.join(dir, safeName);

    if (path.resolve(nextPath) === path.resolve(filePath)) {
      return { ok: true, newPath: filePath, newFilename: path.basename(filePath) };
    }
    if (fs.existsSync(nextPath)) {
      return { ok: false, error: '同目录下已存在同名文件' };
    }

    try {
      fs.renameSync(filePath, nextPath);
      const oldCache = this.cache.get(filePath);
      this.cache.delete(filePath);
      if (oldCache) {
        this.cache.set(nextPath, {
          ...oldCache,
          meta: {
            ...oldCache.meta,
            id: crypto.createHash('sha1').update(nextPath).digest('hex').slice(0, 16),
            filename: safeName,
            filePath: nextPath
          }
        });
      }
      return { ok: true, newPath: nextPath, newFilename: safeName };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : '重命名失败' };
    }
  }

  async trash(filePath: string): Promise<{ ok: boolean; error?: string }> {
    if (!fs.existsSync(filePath)) {
      this.cache.delete(filePath);
      return { ok: true };
    }
    try {
      await shell.trashItem(filePath);
      this.cache.delete(filePath);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : '移入回收站失败' };
    }
  }

  reveal(filePath: string): boolean {
    if (!fs.existsSync(filePath)) return false;
    shell.showItemInFolder(filePath);
    return true;
  }

  async openFile(filePath: string): Promise<string> {
    if (!fs.existsSync(filePath)) return '文件不存在';
    return shell.openPath(filePath);
  }

  async openDir(dirPath: string): Promise<string> {
    fs.mkdirSync(dirPath, { recursive: true });
    return shell.openPath(dirPath);
  }

  copyPath(filePath: string): void {
    clipboard.writeText(filePath);
  }

  invalidate(filePath: string): void {
    this.cache.delete(filePath);
  }
}
