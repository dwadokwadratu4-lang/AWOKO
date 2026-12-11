import type { BuildingSphereStage } from '../types/construction';

let sharedAudioCtx: AudioContext | null = null;
let lastChimeTimestamp = 0;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;

  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctor();
  }
  if (sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

function scheduleTone(
  ctx: AudioContext,
  freq: number,
  startOffset: number,
  duration: number,
  peakGain: number,
) {
  const now = ctx.currentTime + startOffset;

  const oscPrimary = ctx.createOscillator();
  const oscHarmonic = ctx.createOscillator();
  const gainNode = ctx.createGain();

  oscPrimary.type = 'sine';
  oscPrimary.frequency.setValueAtTime(freq, now);

  // Soft 2x harmonic overtone for a clear bell/chime timbre
  oscHarmonic.type = 'triangle';
  oscHarmonic.frequency.setValueAtTime(freq * 2, now);

  const harmonicGain = ctx.createGain();
  harmonicGain.gain.setValueAtTime(0.18, now);

  gainNode.gain.setValueAtTime(0.0001, now);
  gainNode.gain.exponentialRampToValueAtTime(peakGain, now + 0.018);
  gainNode.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  oscPrimary.connect(gainNode);
  oscHarmonic.connect(harmonicGain);
  harmonicGain.connect(gainNode);
  gainNode.connect(ctx.destination);

  oscPrimary.start(now);
  oscHarmonic.start(now);
  oscPrimary.stop(now + duration + 0.03);
  oscHarmonic.stop(now + duration + 0.03);
}

/**
 * Plays a gentle, pleasant synthesized chime via Web Audio API when a building
 * status sphere drops onto a new commissioning/handover stage.
 */
export function playSphereChime(stage: BuildingSphereStage, muted: boolean): void {
  if (muted || stage === 'NONE') return;

  const perfNow = performance.now();
  if (perfNow - lastChimeTimestamp < 160) {
    return; // Cooldown prevents overlapping chimes when multiple buildings switch simultaneously
  }
  lastChimeTimestamp = perfNow;

  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    if (stage === 'COLD_START') {
      // Gentle two-note yellow chime (C5 -> E5)
      scheduleTone(ctx, 523.25, 0, 0.42, 0.09);
      scheduleTone(ctx, 659.25, 0.09, 0.5, 0.08);
    } else if (stage === 'HOT_START') {
      // Warm ascending hot-commissioning chime (E5 -> G5 -> B5)
      scheduleTone(ctx, 659.25, 0, 0.4, 0.085);
      scheduleTone(ctx, 783.99, 0.08, 0.45, 0.085);
      scheduleTone(ctx, 987.77, 0.16, 0.55, 0.075);
    } else if (stage === 'HANDOVER') {
      // Bright celebratory handover chord (C5 -> E5 -> G5 -> C6)
      scheduleTone(ctx, 523.25, 0, 0.55, 0.09);
      scheduleTone(ctx, 659.25, 0.07, 0.58, 0.085);
      scheduleTone(ctx, 783.99, 0.14, 0.62, 0.085);
      scheduleTone(ctx, 1046.5, 0.21, 0.78, 0.095);
    }
  } catch {
    // Ignore audio errors if browser blocks autoplay before user gesture
  }
}
