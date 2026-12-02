// Synthesised audio: engine hum pitched by speed, tyre noise while drifting,
// beeps for the countdown and a chime on each lap. Everything is WebAudio
// oscillators and filtered noise — no audio files. The game reads perfectly
// muted: no information exists only in sound.
export function createAudio() {
  return {
    ctx: null,
    engineOsc: null,
    engineGain: null,
    skidSrc: null,
    skidGain: null,
    muted: false,
    ready: false,
  };
}

export function ensureAudio(audio) {
  if (audio.ready) return;
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    audio.ctx = ctx;
    // Engine: two detuned saws through a low-pass, pitch follows speed.
    audio.engineOsc = ctx.createOscillator();
    audio.engineOsc.type = 'sawtooth';
    audio.engineOsc.frequency.value = 55;
    const osc2 = ctx.createOscillator();
    osc2.type = 'square';
    osc2.frequency.value = 28;
    audio.engineGain = ctx.createGain();
    audio.engineGain.gain.value = 0;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 900;
    audio.engineOsc.connect(filter);
    osc2.connect(filter);
    filter.connect(audio.engineGain);
    audio.engineGain.connect(ctx.destination);
    audio.engineOsc.start();
    osc2.start();
    audio.osc2 = osc2;
    // Skid: looped noise through a band-pass. The noise is a fixed-seed
    // LCG, not Math.random: the game is fully deterministic and the noise
    // buffer is identical on every load.
    const len = ctx.sampleRate * 1;
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let s = 0x9e3779b9;
    for (let i = 0; i < len; i += 1) {
      s = (s * 1664525 + 1013904223) >>> 0;
      data[i] = (s / 4294967296) * 2 - 1;
    }
    audio.skidSrc = ctx.createBufferSource();
    audio.skidSrc.buffer = buffer;
    audio.skidSrc.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 1100;
    band.Q.value = 0.8;
    audio.skidGain = ctx.createGain();
    audio.skidGain.gain.value = 0;
    audio.skidSrc.connect(band);
    band.connect(audio.skidGain);
    audio.skidGain.connect(ctx.destination);
    audio.skidSrc.start();
    audio.ready = true;
  } catch {
    // Audio is decoration; a failure here never stops the game.
    audio.ready = false;
  }
}

export function updateAudio(audio, speed, topSpeed, drifting, racing) {
  if (!audio.ready || audio.muted) return;
  const ctx = audio.ctx;
  if (ctx.state === 'suspended') void ctx.resume();
  const ratio = Math.min(1, Math.abs(speed) / topSpeed);
  const freq = 55 + ratio * 165 + (drifting ? 18 : 0);
  audio.engineOsc.frequency.setTargetAtTime(freq, ctx.currentTime, 0.06);
  audio.osc2.frequency.setTargetAtTime(freq * 0.5, ctx.currentTime, 0.06);
  audio.engineGain.gain.setTargetAtTime(racing ? 0.045 + ratio * 0.05 : 0, ctx.currentTime, 0.1);
  audio.skidGain.gain.setTargetAtTime(drifting && racing ? 0.05 : 0, ctx.currentTime, 0.05);
}

export function beep(audio, freq, duration, when = 0) {
  if (!audio.ready || audio.muted) return;
  try {
    const ctx = audio.ctx;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = freq;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, ctx.currentTime + when);
    gain.gain.exponentialRampToValueAtTime(0.16, ctx.currentTime + when + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + when + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(ctx.currentTime + when);
    osc.stop(ctx.currentTime + when + duration + 0.05);
  } catch {
    // Beeps are decoration.
  }
}

export function toggleMute(audio) {
  audio.muted = !audio.muted;
  if (audio.ready) {
    audio.engineGain.gain.value = 0;
    audio.skidGain.gain.value = 0;
  }
  return audio.muted;
}
