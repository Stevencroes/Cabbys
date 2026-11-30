import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

/**
 * An AudioContext that counts the notes it was asked to play. jsdom has
 * none; the state starts "suspended", as it does on iOS until a tap.
 */
let started = 0;
let state = "suspended";
class FakeContext {
  currentTime = 0;
  destination = {};
  get state() { return state; }
  resume() { state = "running"; return Promise.resolve(); }
  createOscillator() { return { type: "", frequency: { value: 0 }, connect: (g: unknown) => g, start: () => { started++; }, stop: () => {} }; }
  createGain() {
    const g = { gain: { setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} }, connect: (d: unknown) => d };
    return g;
  }
  createBuffer() { return {}; }
  createBufferSource() { return { buffer: null, connect: () => {}, start: () => {} }; }
}

const vibrated: unknown[] = [];

beforeEach(() => {
  started = 0;
  state = "suspended";
  vibrated.length = 0;
  vi.resetModules();
  vi.useFakeTimers();
  Object.defineProperty(window, "AudioContext", { value: FakeContext, configurable: true });
  Object.defineProperty(navigator, "vibrate", { value: (p: unknown) => { vibrated.push(p); return true; }, configurable: true });
});
afterEach(() => {
  vi.useRealTimers();
  delete (window as unknown as Record<string, unknown>).AudioContext;
  delete (navigator as unknown as Record<string, unknown>).vibrate;
});

describe("The offer chime", () => {
  // One chime on the way in was easy to miss with the radio on. It rings
  // softly every few seconds until the offer is answered — and stops the
  // moment it is.
  it("rings, repeats until stopped, and buzzes where the phone can", async () => {
    const { startRinging, REPEAT_MS } = await import("./chime");
    const stop = startRinging();
    await vi.advanceTimersByTimeAsync(0);
    expect(started).toBe(2); // two notes
    expect(vibrated).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(REPEAT_MS * 2);
    expect(started).toBe(6);
    expect(vibrated).toHaveLength(3);

    stop();
    await vi.advanceTimersByTimeAsync(REPEAT_MS * 3);
    expect(started).toBe(6);
  });

  // A context iOS left suspended (a call, the app in the background) is
  // resumed before every chime rather than trusted.
  it("resumes a suspended context before it plays", async () => {
    const { chime, audioReady } = await import("./chime");
    expect(audioReady()).toBe(false);
    await chime();
    expect(state).toBe("running");
    expect(started).toBe(2);
    expect(audioReady()).toBe(true);
  });

  it("does nothing, quietly, where there is no audio at all", async () => {
    delete (window as unknown as Record<string, unknown>).AudioContext;
    const { chime, primeAudio } = await import("./chime");
    expect(() => primeAudio()).not.toThrow();
    await expect(chime()).resolves.toBeUndefined();
  });
});
