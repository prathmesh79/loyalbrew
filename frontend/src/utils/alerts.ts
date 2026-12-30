/** Alert tone, plus keeping the screen awake so a waiting device can actually play it. */
import { useEffect, useState } from 'react';

let audio: AudioContext | undefined;
const listeners = new Set<() => void>();

/** Browsers only allow sound after the person has tapped the page once. */
export function unlockSound() {
  if (!audio) {
    audio = new AudioContext();
    audio.onstatechange = () => listeners.forEach((update) => update());
  }
  return audio.resume().catch(() => {});
}
document.addEventListener('pointerdown', () => void unlockSound());

export function useSoundReady() {
  const [ready, setReady] = useState(audio?.state === 'running');
  useEffect(() => {
    const update = () => setReady(audio?.state === 'running');
    listeners.add(update);
    update();
    return () => void listeners.delete(update);
  }, []);
  return ready;
}

/** Three rising notes, twice. */
export function chime() {
  navigator.vibrate?.([250, 120, 250]);
  if (audio?.state !== 'running') return;
  [880, 1175, 1568, 880, 1175, 1568].forEach((frequency, i) => {
    const start = audio!.currentTime + i * 0.16 + (i > 2 ? 0.25 : 0);
    const note = audio!.createOscillator();
    const volume = audio!.createGain();
    note.frequency.value = frequency;
    volume.gain.setValueAtTime(0.0001, start);
    volume.gain.exponentialRampToValueAtTime(0.5, start + 0.02);
    volume.gain.exponentialRampToValueAtTime(0.0001, start + 0.3);
    note.connect(volume).connect(audio!.destination);
    note.start(start);
    note.stop(start + 0.32);
  });
}

export function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | undefined;
    let done = false;
    const request = () => {
      if (document.visibilityState !== 'visible') return;
      navigator.wakeLock.request('screen').then((l) => (done ? void l.release() : void (lock = l))).catch(() => {});
    };
    request();
    document.addEventListener('visibilitychange', request);
    return () => { done = true; document.removeEventListener('visibilitychange', request); void lock?.release(); };
  }, [active]);
}
