import { spawn, type ChildProcessWithoutNullStreams } from 'child_process';
import type { SystemAudioEndpointStatus } from '../shared/types';

export const DEFAULT_AUDIO_ENDPOINT_STATUS: SystemAudioEndpointStatus = {
  muted: false,
  volumePercent: 100,
  effectivelySilent: false,
  consoleId: '',
  consoleName: '',
  commId: '',
  commName: '',
  splitDevice: false
};

const WIN_AUDIO_HELPER_SCRIPT = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;

public class GlintCoreAudio {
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
        [PreserveSig]
        int OpenPropertyStore(int stgmAccess, out IPropertyStore ppProperties);
        [PreserveSig]
        int GetId([MarshalAs(UnmanagedType.LPWStr)] out string ppstrId);
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct PROPERTYKEY {
        public Guid fmtid;
        public uint pid;
    }

    [StructLayout(LayoutKind.Explicit)]
    private struct PROPVARIANT {
        [FieldOffset(0)] public ushort vt;
        [FieldOffset(8)] public IntPtr ptr;
    }

    [Guid("886d8eeb-8cf2-4446-8d02-cdba1dbdcf99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IPropertyStore {
        int GetCount(out uint cProps);
        int GetAt(uint iProp, out PROPERTYKEY pkey);
        [PreserveSig]
        int GetValue(ref PROPERTYKEY key, out PROPVARIANT pv);
    }

    // Exact Microsoft endpointvolume.h IAudioEndpointVolume vtable (after IUnknown):
    // 1: RegisterControlChangeNotify   2: UnregisterControlChangeNotify
    // 3: GetChannelCount               4: SetMasterVolumeLevel
    // 5: SetMasterVolumeLevelScalar    6: GetMasterVolumeLevel
    // 7: GetMasterVolumeLevelScalar    8: SetChannelVolumeLevel
    // 9: SetChannelVolumeLevelScalar  10: GetChannelVolumeLevel
    // 11: GetChannelVolumeLevelScalar 12: SetMute
    // 13: GetMute
    [Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IAudioEndpointVolume {
        int RegisterControlChangeNotify();
        int UnregisterControlChangeNotify();
        int GetChannelCount(out uint channelCount);
        int SetMasterVolumeLevel();
        int SetMasterVolumeLevelScalar();
        int GetMasterVolumeLevel();
        [PreserveSig]
        int GetMasterVolumeLevelScalar(out float level);
        int SetChannelVolumeLevel();
        int SetChannelVolumeLevelScalar();
        int GetChannelVolumeLevel();
        int GetChannelVolumeLevelScalar();
        int SetMute();
        [PreserveSig]
        int GetMute([MarshalAs(UnmanagedType.Bool)] out bool pbMute);
    }

    [DllImport("ole32.dll")]
    private static extern int PropVariantClear(ref PROPVARIANT pvar);

    private static string GetFriendlyName(IMMDevice dev) {
        try {
            IPropertyStore store;
            if (dev.OpenPropertyStore(0, out store) != 0 || store == null) return "";
            var key = new PROPERTYKEY { fmtid = new Guid("a45c254e-df1c-4efd-8020-67d146a850e0"), pid = 14 };
            PROPVARIANT pv;
            if (store.GetValue(ref key, out pv) != 0) return "";
            string name = "";
            if (pv.vt == 31 && pv.ptr != IntPtr.Zero) {
                name = Marshal.PtrToStringUni(pv.ptr) ?? "";
            }
            PropVariantClear(ref pv);
            return name;
        } catch {
            return "";
        }
    }

    public static string QueryLine() {
        int mutedFlag = 0;
        int volPct = 100;
        string consoleId = "";
        string consoleName = "";
        string commId = "";
        string commName = "";
        try {
            var enumerator = (IMMDeviceEnumerator)(new MMDeviceEnumerator());
            IMMDevice consoleDev;
            if (enumerator.GetDefaultAudioEndpoint(0, 0, out consoleDev) == 0 && consoleDev != null) {
                consoleDev.GetId(out consoleId);
                consoleName = GetFriendlyName(consoleDev);
                Guid iid = typeof(IAudioEndpointVolume).GUID;
                object obj;
                if (consoleDev.Activate(ref iid, 23, IntPtr.Zero, out obj) == 0 && obj != null) {
                    var ep = (IAudioEndpointVolume)obj;
                    bool muted;
                    if (ep.GetMute(out muted) == 0 && muted) {
                        mutedFlag = 1;
                    }
                    float scalar;
                    if (ep.GetMasterVolumeLevelScalar(out scalar) == 0) {
                        volPct = Math.Max(0, Math.Min(100, (int)Math.Round(scalar * 100f)));
                    }
                }
            }
            IMMDevice commDev;
            if (enumerator.GetDefaultAudioEndpoint(0, 2, out commDev) == 0 && commDev != null) {
                commDev.GetId(out commId);
                commName = GetFriendlyName(commDev);
            }
        } catch {
            // graceful fallback
        }
        Func<string, string> b64 = (s) => Convert.ToBase64String(System.Text.Encoding.UTF8.GetBytes(s ?? ""));
        return mutedFlag + "|" + volPct + "|" + b64(consoleId) + "|" + b64(consoleName) + "|" + b64(commId) + "|" + b64(commName);
    }
}
"@
[Console]::Out.WriteLine("READY")
[Console]::Out.Flush()
while ($true) {
    $line = [Console]::In.ReadLine()
    if ($null -eq $line -or $line -eq "EXIT") { break }
    [Console]::Out.WriteLine([GlintCoreAudio]::QueryLine())
    [Console]::Out.Flush()
}
`;

export function parseCoreAudioLine(line: string): SystemAudioEndpointStatus | null {
  const parts = line.split('|');
  if (parts.length !== 6) return null;
  const decode = (b64: string) => {
    try {
      return Buffer.from(b64, 'base64').toString('utf8').trim();
    } catch {
      return '';
    }
  };
  const muted = parts[0] === '1';
  const rawVol = Number(parts[1]);
  const volumePercent = Number.isFinite(rawVol) ? Math.max(0, Math.min(100, Math.round(rawVol))) : 100;
  const consoleId = decode(parts[2]);
  const consoleName = decode(parts[3]);
  const commId = decode(parts[4]);
  const commName = decode(parts[5]);
  const splitDevice = Boolean(consoleId && commId && consoleId !== commId);
  return {
    muted,
    volumePercent,
    effectivelySilent: muted || volumePercent === 0,
    consoleId,
    consoleName,
    commId,
    commName,
    splitDevice
  };
}

/**
 * Lightweight Windows CoreAudio endpoint monitor.
 * Tracks master mute state, default console output device, and default communications output device
 * (detects Bluetooth Stereo vs Hands-Free split and hot headphone plug/unplug events).
 */
export class SystemAudioMuteWatcher {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private ready = false;
  private initPromise: Promise<void> | null = null;
  private pending: Array<(status: SystemAudioEndpointStatus) => void> = [];
  private buffer = '';
  private lastKnown: SystemAudioEndpointStatus = { ...DEFAULT_AUDIO_ENDPOINT_STATUS };
  private disposed = false;

  async getStatus(): Promise<SystemAudioEndpointStatus> {
    if (process.platform !== 'win32' || this.disposed) {
      return { ...DEFAULT_AUDIO_ENDPOINT_STATUS };
    }

    try {
      await this.ensureStarted();
      if (!this.proc || !this.ready) return { ...this.lastKnown };

      return await new Promise<SystemAudioEndpointStatus>((resolve) => {
        const timer = setTimeout(() => {
          const idx = this.pending.indexOf(onResult);
          if (idx >= 0) this.pending.splice(idx, 1);
          resolve({ ...this.lastKnown });
        }, 1400);

        const onResult = (status: SystemAudioEndpointStatus) => {
          clearTimeout(timer);
          this.lastKnown = status;
          resolve({ ...status });
        };

        this.pending.push(onResult);
        try {
          this.proc?.stdin.write('CHECK\n');
        } catch {
          const idx = this.pending.indexOf(onResult);
          if (idx >= 0) this.pending.splice(idx, 1);
          clearTimeout(timer);
          resolve({ ...this.lastKnown });
        }
      });
    } catch {
      return { ...this.lastKnown };
    }
  }

  async isMuted(): Promise<boolean> {
    const status = await this.getStatus();
    return status.muted;
  }

  private ensureStarted(): Promise<void> {
    if (this.ready && this.proc) return Promise.resolve();
    if (this.initPromise) return this.initPromise;

    this.initPromise = new Promise<void>((resolve) => {
      const encoded = Buffer.from(WIN_AUDIO_HELPER_SCRIPT, 'utf16le').toString('base64');
      const child = spawn(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
        { windowsHide: true }
      );
      this.proc = child;

      const bootTimer = setTimeout(() => {
        resolve();
      }, 4500);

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
          } else {
            const parsed = parseCoreAudioLine(line);
            if (parsed) {
              const waiter = this.pending.shift();
              if (waiter) waiter(parsed);
            }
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
          this.pending.shift()?.({ ...this.lastKnown });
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
