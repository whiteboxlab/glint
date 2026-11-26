/**
 * Plays a gentle two-note sine chime (C5 -> E5) through the default system output device
 * so pre-recording audio check can verify real OS loopback capture without harsh beeps.
 */
export async function playGentleTestChime(): Promise<void> {
  const ctx = new AudioContext();
  try {
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    const now = ctx.currentTime;
    const notes = [
      { freq: 523.25, start: 0.02, dur: 0.28 },
      { freq: 659.25, start: 0.24, dur: 0.38 }
    ];

    for (const note of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(note.freq, now + note.start);

      gain.gain.setValueAtTime(0.0001, now + note.start);
      gain.gain.exponentialRampToValueAtTime(0.16, now + note.start + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + note.start + note.dur);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + note.start);
      osc.stop(now + note.start + note.dur + 0.02);
    }

    await new Promise<void>((resolve) => window.setTimeout(resolve, 720));
  } finally {
    await ctx.close().catch(() => undefined);
  }
}
