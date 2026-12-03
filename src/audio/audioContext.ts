/**
 * audioContext.ts — Singleton Web Audio API context manager
 *
 * Provides a single, lazily-initialized AudioContext shared across
 * the transmitter and receiver modules. Handles mobile browser
 * suspended-state issues by resuming the context when needed.
 */

let audioContextInstance: AudioContext | null = null;

function getAudioContextConstructor(): typeof AudioContext | undefined {
  if (typeof AudioContext !== 'undefined') {
    return AudioContext;
  }
  const win = globalThis as unknown as { webkitAudioContext?: typeof AudioContext };
  return win.webkitAudioContext;
}

/**
 * Get the singleton AudioContext instance.
 * Creates a new context on first call; returns the cached instance on subsequent calls.
 * Triggers resume if suspended (for async callers, prefer `ensureAudioContextReady()`).
 *
 * @throws {Error} if AudioContext is not supported by the browser
 */
export function getAudioContext(): AudioContext {
  const ctx = getOrCreateAudioContext();

  // Resume if suspended (mobile Safari suspends contexts until a user gesture)
  if (ctx.state === 'suspended') {
    ctx.resume().catch((err) => {
      console.error('Failed to resume AudioContext:', err);
    });
  }

  return ctx;
}

function getOrCreateAudioContext(): AudioContext {
  if (!audioContextInstance || audioContextInstance.state === 'closed') {
    const AudioCtx = getAudioContextConstructor();
    if (!AudioCtx) {
      throw new Error(
        'AudioContext is not supported in this browser. SONICDROP requires a modern browser with Web Audio API support.',
      );
    }

    audioContextInstance = new AudioCtx();
  }

  return audioContextInstance;
}

/**
 * Get the singleton AudioContext and ensure it is resumed and running.
 * Awaits `resume()` when the context is suspended and throws if it cannot start.
 *
 * @throws {Error} if AudioContext is unsupported or fails to resume into 'running' state
 */
export async function ensureAudioContextReady(): Promise<AudioContext> {
  const ctx = getOrCreateAudioContext();

  if (ctx.state === 'suspended') {
    try {
      await ctx.resume();
    } catch (err) {
      throw new Error(
        `Failed to resume AudioContext: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  if (ctx.state !== 'running') {
    throw new Error(
      `AudioContext is not running (state: "${ctx.state}"). Ensure audio playback is triggered by a user gesture.`,
    );
  }

  return ctx;
}

/**
 * Close the AudioContext (cleanup).
 * Only needed if the app needs to fully release audio resources.
 * Not typically required for SONICDROP's single-page use case.
 */
export function closeAudioContext(): void {
  if (audioContextInstance) {
    audioContextInstance.close().catch((err) => {
      console.error('Failed to close AudioContext:', err);
    });
    audioContextInstance = null;
  }
}
