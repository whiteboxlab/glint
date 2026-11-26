import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { ChunkRecorder } from '../src/main/recorder';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glint-rec-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const d of tempDirs.splice(0)) {
    fs.rmSync(d, { recursive: true, force: true });
  }
});

describe('main/recorder ChunkRecorder', () => {
  it('writes chunks strictly in order and verifies exact disk bytes on finish', async () => {
    const dir = makeTempDir();
    const recorder = new ChunkRecorder(dir);
    const { sessionId } = recorder.begin('webm');

    // Queue multiple concurrent appends to test serialization
    const p1 = recorder.append(sessionId, Buffer.from('CHUNK-001-'));
    const p2 = recorder.append(sessionId, Buffer.from('CHUNK-002-'));
    const p3 = recorder.append(sessionId, new Uint8Array(Buffer.from('CHUNK-003')));
    await Promise.all([p1, p2, p3]);

    const done = await recorder.finish(sessionId);
    expect(done.chunksCount).toBe(3);
    expect(done.bytesWritten).toBe(done.diskBytes);
    expect(fs.readFileSync(done.tempPath, 'utf8')).toBe('CHUNK-001-CHUNK-002-CHUNK-003');
  });

  it('rejects empty recordings cleanly', async () => {
    const dir = makeTempDir();
    const recorder = new ChunkRecorder(dir);
    const { sessionId } = recorder.begin('mp4');
    await expect(recorder.finish(sessionId)).rejects.toThrow(/empty/i);
  });

  it('discards active sessions and removes orphaned temp files', async () => {
    const dir = makeTempDir();
    const recorder = new ChunkRecorder(dir);

    const { sessionId, tempPath } = recorder.begin('webm');
    await recorder.append(sessionId, Buffer.from('data'));
    await recorder.discard(sessionId);
    expect(fs.existsSync(tempPath)).toBe(false);

    // Plant an aged orphan part file
    const orphanPath = path.join(dir, 'rec_old.part.webm');
    fs.writeFileSync(orphanPath, 'orphan');
    const oldTime = new Date(Date.now() - 48 * 3600 * 1000);
    fs.utimesSync(orphanPath, oldTime, oldTime);

    const removed = recorder.cleanupOrphans(12 * 3600 * 1000);
    expect(removed).toBe(1);
    expect(fs.existsSync(orphanPath)).toBe(false);
  });
});
