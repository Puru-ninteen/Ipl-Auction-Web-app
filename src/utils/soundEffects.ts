const MUTE_STORAGE_KEY = 'auctionSoundMuted'

let audioCtx: AudioContext | null = null
let unlockListenersAttached = false

function readStoredMute(): boolean {
  if (typeof window === 'undefined') {
    return false
  }
  try {
    return window.localStorage.getItem(MUTE_STORAGE_KEY) === 'true'
  } catch {
    return false
  }
}

let mutedState = readStoredMute()

function getAudioContextConstructor(): typeof AudioContext | null {
  if (typeof window === 'undefined') {
    return null
  }
  const win = window as Window & { webkitAudioContext?: typeof AudioContext }
  return window.AudioContext ?? win.webkitAudioContext ?? null
}

function ensureAudioContext(): AudioContext | null {
  try {
    if (!audioCtx) {
      const Ctor = getAudioContextConstructor()
      if (!Ctor) {
        return null
      }
      audioCtx = new Ctor()
    }
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume().catch(() => {})
    }
    return audioCtx
  } catch {
    return null
  }
}

export function initAudioUnlock(): void {
  if (typeof window === 'undefined' || unlockListenersAttached) {
    return
  }
  unlockListenersAttached = true
  const unlock = () => {
    const ctx = ensureAudioContext()
    if (ctx && ctx.state === 'running') {
      window.removeEventListener('pointerdown', unlock)
      window.removeEventListener('keydown', unlock)
    }
  }
  window.addEventListener('pointerdown', unlock, { passive: true })
  window.addEventListener('keydown', unlock, { passive: true })
}

initAudioUnlock()

export function isMuted(): boolean {
  return mutedState
}

export function toggleMute(): boolean {
  mutedState = !mutedState
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(MUTE_STORAGE_KEY, String(mutedState))
    }
  } catch {
    return mutedState
  }
  if (!mutedState) {
    ensureAudioContext()
  }
  return mutedState
}

function playTone(
  ctx: AudioContext,
  type: OscillatorType,
  startFreq: number,
  endFreq: number,
  startOffsetSec: number,
  durationSec: number,
  peakGain: number,
): void {
  const startTime = ctx.currentTime + startOffsetSec
  const endTime = startTime + durationSec
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()

  osc.type = type
  osc.frequency.setValueAtTime(startFreq, startTime)
  if (endFreq !== startFreq) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), endTime)
  }

  gain.gain.setValueAtTime(0.0001, startTime)
  gain.gain.exponentialRampToValueAtTime(peakGain, startTime + Math.min(0.015, durationSec * 0.25))
  gain.gain.exponentialRampToValueAtTime(0.0001, endTime)

  osc.connect(gain)
  gain.connect(ctx.destination)

  osc.start(startTime)
  osc.stop(endTime + 0.01)
}

export function playBidPlaced(outbidSelf: boolean = false): void {
  if (mutedState) {
    return
  }
  try {
    const ctx = ensureAudioContext()
    if (!ctx) {
      return
    }
    if (outbidSelf) {
      playTone(ctx, 'triangle', 660, 880, 0, 0.08, 0.14)
      playTone(ctx, 'sine', 880, 1080, 0.055, 0.09, 0.12)
      return
    }
    playTone(ctx, 'triangle', 500, 740, 0, 0.09, 0.12)
  } catch {
    return
  }
}

export function playCountdownTick(secondsLeft: number): void {
  if (mutedState) {
    return
  }
  try {
    const ctx = ensureAudioContext()
    if (!ctx) {
      return
    }
    const clamped = Math.max(1, Math.min(3, Math.round(secondsLeft)))
    const freq = clamped === 1 ? 920 : clamped === 2 ? 700 : 560
    const gain = clamped === 1 ? 0.13 : 0.09
    const dur = clamped === 1 ? 0.065 : 0.045
    playTone(ctx, 'sine', freq, freq * 0.88, 0, dur, gain)
  } catch {
    return
  }
}

export function playSoldGavel(): void {
  if (mutedState) {
    return
  }
  try {
    const ctx = ensureAudioContext()
    if (!ctx) {
      return
    }
    playTone(ctx, 'sine', 150, 48, 0, 0.16, 0.28)
    playTone(ctx, 'triangle', 320, 110, 0, 0.06, 0.15)
    playTone(ctx, 'triangle', 523.25, 523.25, 0.12, 0.26, 0.1)
    playTone(ctx, 'triangle', 659.25, 659.25, 0.14, 0.26, 0.09)
    playTone(ctx, 'sine', 783.99, 783.99, 0.16, 0.3, 0.09)
  } catch {
    return
  }
}

export function playUnsold(): void {
  if (mutedState) {
    return
  }
  try {
    const ctx = ensureAudioContext()
    if (!ctx) {
      return
    }
    playTone(ctx, 'sawtooth', 210, 145, 0, 0.12, 0.08)
    playTone(ctx, 'triangle', 165, 110, 0.13, 0.16, 0.1)
  } catch {
    return
  }
}

export function playNewPlayer(): void {
  if (mutedState) {
    return
  }
  try {
    const ctx = ensureAudioContext()
    if (!ctx) {
      return
    }
    playTone(ctx, 'sine', 880, 880, 0, 0.18, 0.1)
    playTone(ctx, 'sine', 1318.5, 1318.5, 0.03, 0.2, 0.06)
  } catch {
    return
  }
}

export function playChampionFanfare(): void {
  if (mutedState) {
    return
  }
  try {
    const ctx = ensureAudioContext()
    if (!ctx) {
      return
    }
    playTone(ctx, 'triangle', 523.25, 523.25, 0, 0.14, 0.13)
    playTone(ctx, 'triangle', 659.25, 659.25, 0.12, 0.14, 0.13)
    playTone(ctx, 'triangle', 783.99, 783.99, 0.24, 0.14, 0.13)
    playTone(ctx, 'triangle', 1046.5, 1046.5, 0.36, 0.45, 0.15)
    playTone(ctx, 'sine', 523.25, 523.25, 0.36, 0.45, 0.08)
  } catch {
    return
  }
}
