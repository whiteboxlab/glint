import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

export interface ActiveSession {
  id: string;
  tempPath: string;
  fd: number;
  bytesWritten: number;
  chunksCount: number;
  startedAt: number;
  writeChain: Promise<void>;
  closed: boolean;
}

export interface FinishedSession {
  sessionId: string;
  tempPath: string;
  bytesWritten: number;
  diskBytes: number;
  chunksCount: number;
}

/**
 * Serialized chunk writer for active screen recordings.
 * Guarantees strict in-order disk writes, drains all pending writes before closing,
 * and asserts bytesWritten === diskBytes to prevent silent frame loss or truncated files.
 */
export class ChunkRecorder {
  private readonly tempRoot: string;
  private readonly sessions = new Map<string, ActiveSession>();

  constructor(tempRoot: string) {
    this.tempRoot = tempRoot;
    fs.mkdirSync(this.tempRoot, { recursive: true });
  }

  begin(extension = 'webm'): { sessionId: string; tempPath: string } {
    fs.mkdirSync(this.tempRoot, { recursive: true });
    const sessionId = `rec_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const safeExt = extension.replace(/[^a-z0-9]/gi, '') || 'webm';
    const tempPath = path.join(this.tempRoot, `${sessionId}.part.${safeExt}`);
    const fd = fs.openSync(tempPath, 'w');

    const session: ActiveSession = {
      id: sessionId,
      tempPath,
      fd,
      bytesWritten: 0,
      chunksCount: 0,
      startedAt: Date.now(),
      writeChain: Promise.resolve(),
      closed: false
    };
    this.sessions.set(sessionId, session);
    return { sessionId, tempPath };
  }

  append(sessionId: string, data: Uint8Array | Buffer): Promise<number> {
    const session = this.sessions.get(sessionId);
    if (!session || session.closed) {
      return Promise.reject(new Error(`Recording session not open: ${sessionId}`));
    }
    const buf = Buffer.isBuffer(data) ? data : Buffer.from(data.buffer, data.byteOffset, data.byteLength);
    if (buf.length === 0) {
      return Promise.resolve(session.bytesWritten);
    }

    const writePromise = session.writeChain.then(
      () =>
        new Promise<void>((resolve, reject) => {
          if (session.closed) {
            reject(new Error(`Recording session closed during write: ${sessionId}`));
            return;
          }
          let offset = 0;
          const writeLoop = () => {
            fs.write(session.fd, buf, offset, buf.length - offset, null, (err, written) => {
              if (err) {
                reject(err);
                return;
              }
              offset += written;
              session.bytesWritten += written;
              if (offset < buf.length) {
                writeLoop();
              } else {
                session.chunksCount += 1;
                resolve();
              }
            });
          };
          writeLoop();
        })
    );

    // Keep chain alive for subsequent ops while propagating errors to caller
    session.writeChain = writePromise.catch(() => undefined);
    return writePromise.then(() => session.bytesWritten);
  }

  async finish(sessionId: string): Promise<FinishedSession> {
    const session = this.sessions.get(sessionId);
    if (!session) {
      throw new Error(`Recording session not found: ${sessionId}`);
    }

    // Drain every queued chunk before closing descriptor
    await session.writeChain;

    if (!session.closed) {
      session.closed = true;
      try {
        fs.fsyncSync(session.fd);
      } finally {
        fs.closeSync(session.fd);
      }
    }

    this.sessions.delete(sessionId);

    const stat = fs.statSync(session.tempPath);
    if (stat.size !== session.bytesWritten) {
      throw new Error(
        `Recording byte mismatch: expected ${session.bytesWritten} bytes, got ${stat.size} bytes on disk`
      );
    }
    if (stat.size === 0) {
      throw new Error('Recording produced empty file (0 bytes written)');
    }

    return {
      sessionId,
      tempPath: session.tempPath,
      bytesWritten: session.bytesWritten,
      diskBytes: stat.size,
      chunksCount: session.chunksCount
    };
  }

  async discard(sessionId: string): Promise<void> {
    const session = this.sessions.get(sessionId);
    if (!session) return;

    await session.writeChain.catch(() => undefined);
    if (!session.closed) {
      session.closed = true;
      try {
        fs.closeSync(session.fd);
      } catch {
        // ignore close errors on discard
      }
    }
    this.sessions.delete(sessionId);
    try {
      if (fs.existsSync(session.tempPath)) {
        fs.unlinkSync(session.tempPath);
      }
    } catch {
      // ignore unlink error
    }
  }

  async discardAll(): Promise<void> {
    const ids = Array.from(this.sessions.keys());
    for (const id of ids) {
      await this.discard(id);
    }
  }

  /**
   * Removes orphaned .part.* files older than maxAgeMs left behind by previous crashes.
   */
  cleanupOrphans(maxAgeMs = 12 * 3600 * 1000): number {
    if (!fs.existsSync(this.tempRoot)) return 0;
    const activePaths = new Set(Array.from(this.sessions.values()).map((s) => path.resolve(s.tempPath)));
    let removed = 0;
    const now = Date.now();
    for (const entry of fs.readdirSync(this.tempRoot)) {
      if (!entry.includes('.part.')) continue;
      const fullPath = path.resolve(this.tempRoot, entry);
      if (activePaths.has(fullPath)) continue;
      try {
        const stat = fs.statSync(fullPath);
        if (now - stat.mtimeMs >= maxAgeMs) {
          fs.unlinkSync(fullPath);
          removed += 1;
        }
      } catch {
        // ignore locked files
      }
    }
    return removed;
  }

  hasActiveSessions(): boolean {
    return this.sessions.size > 0;
  }
}
