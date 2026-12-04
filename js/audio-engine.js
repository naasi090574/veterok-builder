import { audioBlob } from './audio-store.js';
import { builtinSounds } from './audio.js';

function sourceBytes(ref, library) {
  const [kind, id] = ref.split(':');
  if (kind === 'builtin' && Object.hasOwn(builtinSounds, id)) {
    return fetch(new URL(`../assets/audio/${id}.mp3`, import.meta.url)).then(response => {
      if (!response.ok) throw new Error('Встроенный звук недоступен.');
      return response.arrayBuffer();
    });
  }
  const asset = kind === 'custom' && library.find(sound => sound.id === id)?.asset;
  if (!asset) return Promise.reject(new Error('Звук недоступен.'));
  return audioBlob(asset).then(blob => {
    if (!blob) throw new Error('Аудиофайл отсутствует в браузере.');
    return blob.arrayBuffer();
  });
}

export function createAudioEngine({ library, volumes, muted = false, onError = () => {} }) {
  const bytes = new Map(), buffers = new Map(), jobs = new Set();
  let context, master, compressor;
  let closed = false;

  function preload(ref) {
    if (!bytes.has(ref)) {
      const reading = sourceBytes(ref, library);
      reading.catch(() => { if (bytes.get(ref) === reading) bytes.delete(ref); });
      bytes.set(ref, reading);
    }
    return bytes.get(ref);
  }

  function unlock() {
    if (closed) return Promise.resolve(false);
    try {
      if (!context) {
        const AudioContext = window.AudioContext ?? window.webkitAudioContext;
        if (!AudioContext) throw new Error('Браузер не поддерживает воспроизведение звука.');
        context = new AudioContext();
        master = context.createGain();
        master.gain.value = muted ? 0 : (volumes.master ?? 65) / 100;
        compressor = context.createDynamicsCompressor();
        compressor.threshold.value = -16;
        compressor.ratio.value = 8;
        compressor.attack.value = 0.006;
        compressor.release.value = 0.22;
        master.connect(compressor).connect(context.destination);
      }
      return context.state === 'running' ? Promise.resolve(true) : context.resume().then(() => true, () => false);
    } catch (error) {
      onError(error);
      return Promise.resolve(false);
    }
  }

  function buffer(ref) {
    if (!buffers.has(ref)) {
      if (buffers.size >= 12) buffers.delete(buffers.keys().next().value);
      const decoded = preload(ref).then(data => context.decodeAudioData(data.slice(0))).then(sample => {
        if (sample.duration > 20 && buffers.get(ref) === decoded) buffers.delete(ref);
        if (ref.startsWith('custom:')) bytes.delete(ref);
        return sample;
      });
      decoded.catch(() => { if (buffers.get(ref) === decoded) buffers.delete(ref); });
      buffers.set(ref, decoded);
    }
    return buffers.get(ref);
  }

  function remove(job) {
    jobs.delete(job);
    job.source?.disconnect();
    job.gain?.disconnect();
  }

  function stop(job, fade = 0.045) {
    if (job.cancelled) return;
    job.cancelled = true;
    clearTimeout(job.timer);
    if (!job.source || !context || context.state !== 'running') {
      remove(job);
      return;
    }
    const now = context.currentTime;
    job.gain.gain.cancelAndHoldAtTime?.(now);
    job.gain.gain.setTargetAtTime(0, now, Math.max(0.008, fade / 5));
    job.source.stop(now + fade);
  }

  function play(ref, { token, bus = 'action', delay = 0, loop = false, fade = 0.018, music = false, priority = false } = {}) {
    if (!ref || muted || closed || (volumes[bus] ?? 100) <= 0 || !context) return false;
    const active = [...jobs].filter(job => !job.cancelled);
    if (active.some(job => job.ref === ref)) return false;
    for (const job of jobs) if (job.cancelled && job.ref === ref && job.source) remove(job);
    const effects = active.filter(job => !job.music);
    if (!music && effects.length >= 3) {
      if (!priority) return false;
      stop(effects[0]);
    }
    const job = { token, ref, music, cancelled: false };
    jobs.add(job);
    async function start() {
      try {
        const sample = await buffer(ref);
        if (job.cancelled || closed || muted || context.state !== 'running') {
          remove(job);
          return;
        }
        const now = context.currentTime;
        const source = job.source = context.createBufferSource();
        const level = job.gain = context.createGain();
        const target = Math.min(1, Math.max(0, (volumes[bus] ?? 100) / 100));
        source.buffer = sample;
        source.loop = loop;
        level.gain.setValueAtTime(0, now);
        level.gain.linearRampToValueAtTime(target, now + Math.min(fade, sample.duration / 2));
        if (!loop) {
          const end = now + sample.duration;
          level.gain.setValueAtTime(target, Math.max(now + Math.min(fade, sample.duration / 2), end - 0.035));
          level.gain.linearRampToValueAtTime(0, end);
        }
        source.connect(level).connect(master);
        source.onended = () => remove(job);
        source.start();
      } catch (error) {
        if (!job.cancelled && !closed) onError(error);
        remove(job);
      }
    }
    if (delay > 0) job.timer = setTimeout(start, delay);
    else start();
    return true;
  }

  return {
    preload,
    unlock,
    play,
    get muted() { return muted; },
    get running() { return context?.state === 'running'; },
    setMuted(value) {
      muted = value;
      if (context) master.gain.setTargetAtTime(value ? 0 : (volumes.master ?? 65) / 100, context.currentTime, 0.025);
      if (value) for (const job of jobs) if (!job.music) stop(job);
    },
    cancel(token, fade) { for (const job of jobs) if (job.token === token) stop(job, fade); },
    stopAll(fade) { for (const job of jobs) stop(job, fade); },
    close() {
      closed = true;
      for (const job of jobs) { clearTimeout(job.timer); remove(job); }
      context?.close().catch(() => {});
    }
  };
}
