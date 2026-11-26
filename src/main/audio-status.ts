import { spawn, type ChildProcessWithoutNullStreams } from 'child_process';

const WIN_MUTE_HELPER_SCRIPT = `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;

public class GlintAudioEndpoint {
    [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
    private class MMDeviceEnumerator {}

    [Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IMMDeviceEnumerator {
        int NotImpl1();
        [PreserveSig]
        int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice ppDevice);
    }

    [Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IMMDevice {
        [PreserveSig]
        int Activate(ref Guid iid, int dwClsCtx, IntPtr pActivationParams, [MarshalAs(UnmanagedType.IUnknown)] out object ppInterface);
    }

    [Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IAudioEndpointVolume {
        int NotImpl1(); int NotImpl2(); int NotImpl3(); int NotImpl4();
        int NotImpl5(); int NotImpl6(); int NotImpl7(); int NotImpl8();
        int NotImpl9(); int NotImpl10(); int NotImpl11();
        [PreserveSig]
        int GetMute([MarshalAs(UnmanagedType.Bool)] out bool pbMute);
    }

    public static int IsMasterMuted() {
        try {
            var enumerator = (IMMDeviceEnumerator)(new MMDeviceEnumerator());
            IMMDevice device;
            if (enumerator.GetDefaultAudioEndpoint(0, 1, out device) != 0 || device == null) return 0;
            Guid iid = typeof(IAudioEndpointVolume).GUID;
            object obj;
            if (device.Activate(ref iid, 23, IntPtr.Zero, out obj) != 0 || obj == null) return 0;
            var vol = (IAudioEndpointVolume)obj;
            bool muted;
            if (vol.GetMute(out muted) != 0) return 0;
            return muted ? 1 : 0;
        } catch {
            return 0;
        }
    }
}
"@
[Console]::Out.WriteLine("READY")
[Console]::Out.Flush()
while ($true) {
    $line = [Console]::In.ReadLine()
    if ($null -eq $line -or $line -eq "EXIT") { break }
    $m = [GlintAudioEndpoint]::IsMasterMuted()
    [Console]::Out.WriteLine($m)
    [Console]::Out.Flush()
}
`;

/**
 * Lightweight Windows CoreAudio master-endpoint mute detector.
 * Keeps a single hidden helper process warm so queries return in <1ms without spawning shells repeatedly.
 * Safely degrades to `false` on non-Windows platforms or if CoreAudio is unavailable.
 */
export class SystemAudioMuteWatcher {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private ready = false;
  private initPromise: Promise<void> | null = null;
  private pending: Array<(muted: boolean) => void> = [];
  private buffer = '';
  private lastKnownMuted = false;
  private disposed = false;

  async isMuted(): Promise<boolean> {
    if (process.platform !== 'win32' || this.disposed) {
      return false;
    }

    try {
      await this.ensureStarted();
      if (!this.proc || !this.ready) return this.lastKnownMuted;

      return await new Promise<boolean>((resolve) => {
        const timer = setTimeout(() => {
          const idx = this.pending.indexOf(onResult);
          if (idx >= 0) this.pending.splice(idx, 1);
          resolve(this.lastKnownMuted);
        }, 1200);

        const onResult = (muted: boolean) => {
          clearTimeout(timer);
          this.lastKnownMuted = muted;
          resolve(muted);
        };

        this.pending.push(onResult);
        try {
          this.proc?.stdin.write('CHECK\n');
        } catch {
          const idx = this.pending.indexOf(onResult);
          if (idx >= 0) this.pending.splice(idx, 1);
          clearTimeout(timer);
          resolve(this.lastKnownMuted);
        }
      });
    } catch {
      return this.lastKnownMuted;
    }
  }

  private ensureStarted(): Promise<void> {
    if (this.ready && this.proc) return Promise.resolve();
    if (this.initPromise) return this.initPromise;

    this.initPromise = new Promise<void>((resolve) => {
      const encoded = Buffer.from(WIN_MUTE_HELPER_SCRIPT, 'utf16le').toString('base64');
      const child = spawn(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
        { windowsHide: true }
      );
      this.proc = child;

      const bootTimer = setTimeout(() => {
        resolve();
      }, 4000);

      child.stdout.on('data', (chunk: Buffer) => {
        this.buffer += chunk.toString('utf8');
        let idx = this.buffer.indexOf('\n');
        while (idx >= 0) {
          const line = this.buffer.slice(0, idx).trim();
          this.buffer = this.buffer.slice(idx + 1);
          if (line === 'READY') {
            this.ready = true;
            clearTimeout(bootTimer);
            resolve();
          } else if (line === '0' || line === '1') {
            const waiter = this.pending.shift();
            if (waiter) waiter(line === '1');
          }
          idx = this.buffer.indexOf('\n');
        }
      });

      child.on('exit', () => {
        clearTimeout(bootTimer);
        this.ready = false;
        this.proc = null;
        this.initPromise = null;
        while (this.pending.length > 0) {
          this.pending.shift()?.(this.lastKnownMuted);
        }
        resolve();
      });

      child.on('error', () => {
        clearTimeout(bootTimer);
        this.ready = false;
        this.proc = null;
        this.initPromise = null;
        resolve();
      });
    });

    return this.initPromise;
  }

  dispose(): void {
    this.disposed = true;
    if (this.proc) {
      try {
        this.proc.stdin.write('EXIT\n');
        this.proc.kill();
      } catch {
        // ignore
      }
      this.proc = null;
      this.ready = false;
    }
  }
}
