// A two-note chime, synthesised rather than shipped.
//
// No audio file: a driver's data plan shouldn't pay for a 40KB mp3, and an
// oscillator is exact. Two soft sine tones a fifth apart with a quick decay
// — audible over road noise, not startling in a quiet car.
//
// Browsers refuse to start audio without a user gesture, and on iOS the
// context begins suspended. primeAudio() used to be called from the online
// switch alone, which left a hole the size of a whole shift: a driver who
// was ALREADY online when the portal opened (is_online is read back from
// the database) never touched the switch, so the context was never
// unlocked and the first offer of the day arrived in silence. The shell
// now primes on the first tap anywhere in the portal as well (DriverShell),
// and priming plays one silent sample, which is what iOS Safari actually
// counts as "audio was started by the user".
//
// iOS also suspends ("interrupted") a running context when the phone rings
// or the app goes to the background, so chime() resumes before every play
// rather than trusting the state it left behind.

let ctx: AudioContext | null = null;

type Ctor = typeof AudioContext;
function audioCtor(): Ctor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { AudioContext?: Ctor; webkitAudioContext?: Ctor };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

/** Call from a real user gesture so later chimes are permitted to sound. */
export function primeAudio(): void {
  const Ctor = audioCtor();
  if (!Ctor) return;
  try {
    ctx = ctx ?? new Ctor();
    if (ctx.state !== "running") void ctx.resume();
    // One sample of silence, inside the gesture: iOS unlocks output on a
    // source started from a touch, not on resume() alone.
    const src = ctx.createBufferSource();
    src.buffer = ctx.createBuffer(1, 1, 22050);
    src.connect(ctx.destination);
    src.start(0);
  } catch {
    ctx = null; // audio is a courtesy, never a requirement
  }
}

/** Is sound actually allowed right now? The profile's alert check reads it. */
export function audioReady(): boolean {
  return ctx !== null && ctx.state === "running";
}

function note(at: number, hz: number, seconds: number, peak: number): void {
  if (!ctx) return;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = "sine";
  osc.frequency.value = hz;
  // a soft attack and an exponential tail — no click at either end
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(peak, at + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + seconds);
  osc.connect(gain).connect(ctx.destination);
  osc.start(at);
  osc.stop(at + seconds + 0.02);
}

/**
 * Buzz the phone, where the platform lets a web page. Android Chrome
 * does; iOS Safari has no Vibration API at all, which is why the chime
 * and (when installed) the system notification carry the alert there.
 */
export function buzz(pattern: number[] = [180, 90, 180]): void {
  try {
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") navigator.vibrate(pattern);
  } catch { /* a buzz that can't happen is not an error */ }
}

/**
 * Sound the offer chime. Silently does nothing if audio isn't allowed.
 * `soft` is the repeat: the same two notes at a little over half the
 * level, so an offer left standing keeps asking without escalating.
 */
export async function chime(opts: { soft?: boolean } = {}): Promise<void> {
  const Ctor = audioCtor();
  if (!Ctor) return;
  try {
    ctx = ctx ?? new Ctor();
    if (ctx.state !== "running") await ctx.resume();
    if (ctx.state !== "running") return; // still blocked — stay quiet
    const t = ctx.currentTime;
    const peak = opts.soft ? 0.13 : 0.22;
    note(t, 880, 0.34, peak);           // A5
    note(t + 0.16, 1318.5, 0.42, peak); // E6 — a fifth above
  } catch {
    /* a chime that can't play is not an error worth surfacing */
  }
}

/** How often a standing offer asks again. Five times in a 20s offer. */
export const REPEAT_MS = 4000;

/**
 * Chime now, then gently every REPEAT_MS until stopped — the offer is
 * accepted, passed on, or lapses. One chime was easy to miss with the
 * radio on; a repeat is what makes an offer impossible to miss without
 * turning it into an alarm. Returns the stop function.
 */
export function startRinging(): () => void {
  void chime();
  buzz();
  const t = setInterval(() => { void chime({ soft: true }); buzz([120]); }, REPEAT_MS);
  return () => clearInterval(t);
}
