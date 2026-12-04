import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CRC_INIT,
  CRC_POLY,
  DEFAULT_TX_VOLUME,
  FFT_SIZE,
  FSK_FREQ_0,
  FSK_FREQ_1,
  MAX_PAYLOAD_BYTES,
  MAX_TX_VOLUME,
  MIN_TX_VOLUME,
  PREAMBLE_BIT_COUNT,
  PREAMBLE_THRESHOLD,
  PROTOCOL_VERSION,
  SYMBOL_DURATION,
  SYMBOL_DURATION_OPTIONS,
  SYMBOL_FADE_TIME,
  SYNC_MARKER,
} from './config.ts';
import { closeAudioContext } from './audioContext.ts';
import { getTransmitDuration, stopTransmission, transmitBits } from './transmitter.ts';

interface MockAudioContextOptions {
  state?: AudioContextState;
  resumeImpl?: () => Promise<void>;
  autoEnd?: boolean;
}

function installMockAudioContext(opts: MockAudioContextOptions = {}) {
  const freqEvents: Array<{ value: number; time: number }> = [];
  const gainValues: Array<{ value: number; time: number }> = [];
  const gainRamps: Array<{ value: number; time: number }> = [];

  const mockOscillator = {
    type: 'sine' as OscillatorType,
    frequency: {
      setValueAtTime: vi.fn((value: number, time: number) => {
        freqEvents.push({ value, time });
      }),
    },
    connect: vi.fn(),
    disconnect: vi.fn(),
    start: vi.fn(),
    stop: vi.fn((_when?: number) => {
      // Simulate real OscillatorNode behaviour only when stopped normally;
      // cancel tests may check stop() directly.
    }),
    onended: null as (() => void) | null,
  };

  const mockGain = {
    gain: {
      setValueAtTime: vi.fn((value: number, time: number) => {
        gainValues.push({ value, time });
      }),
      linearRampToValueAtTime: vi.fn((value: number, time: number) => {
        gainRamps.push({ value, time });
      }),
    },
    connect: vi.fn(),
    disconnect: vi.fn(),
  };

  let currentState: AudioContextState = opts.state ?? 'running';

  const mockCtx = {
    get state() {
      return currentState;
    },
    currentTime: 1.0,
    destination: {},
    resume: vi.fn(async () => {
      if (opts.resumeImpl) {
        await opts.resumeImpl();
      } else {
        currentState = 'running';
      }
    }),
    close: vi.fn(async () => {
      currentState = 'closed';
    }),
    createOscillator: vi.fn(() => {
      if (opts.autoEnd !== false) {
        queueMicrotask(() => {
          mockOscillator.onended?.();
        });
      }
      return mockOscillator;
    }),
    createGain: vi.fn(() => mockGain),
  };

  const AudioContextCtor = vi.fn(function () {
    return mockCtx;
  });

  vi.stubGlobal('AudioContext', AudioContextCtor);

  return {
    mockCtx,
    mockOscillator,
    mockGain,
    freqEvents,
    gainValues,
    gainRamps,
  };
}

afterEach(() => {
  stopTransmission();
  closeAudioContext();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('protocol config invariants', () => {
  it('matches the locked SONICDROP protocol constants', () => {
    expect(FSK_FREQ_0).toBe(1200);
    expect(FSK_FREQ_1).toBe(2200);
    expect(FSK_FREQ_0).not.toBe(FSK_FREQ_1);
    expect(SYMBOL_DURATION).toBe(0.06);
    expect(SYMBOL_DURATION).toBeGreaterThanOrEqual(2 * SYMBOL_FADE_TIME);
    expect(PREAMBLE_BIT_COUNT).toBe(32);
    expect(PREAMBLE_THRESHOLD).toBe(16);
    expect(PREAMBLE_BIT_COUNT).toBe(PREAMBLE_THRESHOLD * 2);
    expect(SYNC_MARKER).toBe(0x16f3);
    expect(PROTOCOL_VERSION).toBe(0x01);
    expect(CRC_POLY).toBe(0x1021);
    expect(CRC_INIT).toBe(0xffff);
    expect(FFT_SIZE).toBe(2048);
    expect(FFT_SIZE & (FFT_SIZE - 1)).toBe(0);
    expect(MAX_PAYLOAD_BYTES).toBe(255);
    expect(DEFAULT_TX_VOLUME).toBe(0.15);
    expect(MAX_TX_VOLUME).toBe(0.75);
    expect(DEFAULT_TX_VOLUME).toBeGreaterThanOrEqual(MIN_TX_VOLUME);
    expect(DEFAULT_TX_VOLUME).toBeLessThanOrEqual(MAX_TX_VOLUME);
    expect(SYMBOL_DURATION_OPTIONS).toEqual([0.04, 0.06, 0.08]);
  });
});

describe('getTransmitDuration', () => {
  it('computes duration using default and custom symbol durations', () => {
    expect(getTransmitDuration(0)).toBe(0);
    expect(getTransmitDuration(10)).toBeCloseTo(0.6);
    expect(getTransmitDuration(96)).toBeCloseTo(5.76);
    expect(getTransmitDuration(10, 0.1)).toBeCloseTo(1.0);
    for (const duration of SYMBOL_DURATION_OPTIONS) {
      expect(getTransmitDuration(10, duration)).toBeCloseTo(duration * 10);
    }
  });
});

describe('transmitBits default speed', () => {
  it('uses the configured 60 ms symbol duration when none is provided', async () => {
    const { mockOscillator } = installMockAudioContext({ state: 'running' });
    const bits = new Uint8Array([1, 0]);

    await transmitBits(bits);

    const expectedStart = 1.0 + 0.05;
    expect(mockOscillator.start).toHaveBeenCalledWith(expectedStart);
    expect(mockOscillator.stop.mock.calls[0][0]).toBeCloseTo(
      expectedStart + bits.length * SYMBOL_DURATION + 0.02,
      6,
    );
  });
});

describe('transmitBits volume levels', () => {
  it('reports the configured gain and estimated output peak', async () => {
    installMockAudioContext({ state: 'running' });
    const diagnostics = vi
      .spyOn(console, 'info')
      .mockImplementation(() => undefined);

    await transmitBits(new Uint8Array([1]));

    expect(diagnostics).toHaveBeenCalledWith(
      expect.stringContaining('gain=15% (0.15 linear)'),
    );
    expect(diagnostics).toHaveBeenCalledWith(
      expect.stringContaining('estimated post-gain peak=0.150 (-16.5 dBFS)'),
    );
    expect(diagnostics).toHaveBeenCalledWith(
      expect.stringContaining('digital clipping=not expected before device output'),
    );
  });

  it.each([0.1, 0.15, 0.2, 0.25, 0.35, 0.5, 0.75])(
    'schedules the requested linear gain at %s',
    async (volume) => {
      const { gainRamps } = installMockAudioContext({ state: 'running' });
      await transmitBits(new Uint8Array([1]), { volume });
      expect(gainRamps.some((ramp) => ramp.value === volume)).toBe(true);
    },
  );

  it('rejects output gain above the 75% safety ceiling', async () => {
    installMockAudioContext({ state: 'running' });
    await expect(
      transmitBits(new Uint8Array([1]), { volume: MAX_TX_VOLUME + 0.01 }),
    ).rejects.toThrow(/volume must be between/i);
  });
});

describe('transmitBits validation', () => {
  it('rejects empty bit arrays', async () => {
    await expect(transmitBits(new Uint8Array(0))).rejects.toThrow(/empty/i);
  });

  it('rejects bit arrays containing values other than 0 or 1', async () => {
    await expect(transmitBits(new Uint8Array([0, 1, 2, 0]))).rejects.toThrow(
      /invalid bit value 2 at index 2/i,
    );
  });

  it('rejects invalid frequencies', async () => {
    const bits = new Uint8Array([0, 1]);
    await expect(transmitBits(bits, { freq0: 0 })).rejects.toThrow(/freq0/i);
    await expect(transmitBits(bits, { freq0: -1200 })).rejects.toThrow(/freq0/i);
    await expect(transmitBits(bits, { freq0: Number.NaN })).rejects.toThrow(/freq0/i);
    await expect(transmitBits(bits, { freq1: 0 })).rejects.toThrow(/freq1/i);
    await expect(transmitBits(bits, { freq1: Number.POSITIVE_INFINITY })).rejects.toThrow(
      /freq1/i,
    );
  });

  it('rejects invalid or too-short symbol durations', async () => {
    const bits = new Uint8Array([0, 1]);
    await expect(transmitBits(bits, { symbolDuration: 0 })).rejects.toThrow(/symbolDuration/i);
    await expect(transmitBits(bits, { symbolDuration: -0.05 })).rejects.toThrow(
      /symbolDuration/i,
    );
    await expect(transmitBits(bits, { symbolDuration: Number.NaN })).rejects.toThrow(
      /symbolDuration/i,
    );
    await expect(
      transmitBits(bits, { symbolDuration: SYMBOL_FADE_TIME }),
    ).rejects.toThrow(/symbolDuration/i);
  });

  it('rejects out-of-range or non-finite volume', async () => {
    const bits = new Uint8Array([0, 1]);
    await expect(transmitBits(bits, { volume: 0 })).rejects.toThrow(/volume/i);
    await expect(transmitBits(bits, { volume: MIN_TX_VOLUME - 0.01 })).rejects.toThrow(
      /volume/i,
    );
    await expect(transmitBits(bits, { volume: MAX_TX_VOLUME + 0.1 })).rejects.toThrow(
      /volume/i,
    );
    await expect(transmitBits(bits, { volume: Number.NaN })).rejects.toThrow(/volume/i);
  });
});

describe('transmitBits AudioContext lifecycle (mocked)', () => {
  it('returns a rejected Promise (does not throw synchronously) when AudioContext is unsupported', async () => {
    vi.stubGlobal('AudioContext', undefined);
    vi.stubGlobal('webkitAudioContext', undefined);

    const promise = transmitBits(new Uint8Array([1, 0]));
    expect(promise).toBeInstanceOf(Promise);
    await expect(promise).rejects.toThrow(/AudioContext is not supported/i);
  });

  it('awaits resume() when AudioContext starts suspended and resolves on end', async () => {
    const { mockCtx, mockOscillator, mockGain } = installMockAudioContext({
      state: 'suspended',
    });
    const onEnd = vi.fn();

    await transmitBits(new Uint8Array([1, 0]), { onEnd });

    expect(mockCtx.resume).toHaveBeenCalledTimes(1);
    expect(mockOscillator.start).toHaveBeenCalledTimes(1);
    expect(mockOscillator.stop).toHaveBeenCalledTimes(1);
    expect(mockOscillator.disconnect).toHaveBeenCalledTimes(1);
    expect(mockGain.disconnect).toHaveBeenCalledTimes(1);
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it('rejects when AudioContext.resume() fails', async () => {
    installMockAudioContext({
      state: 'suspended',
      resumeImpl: async () => {
        throw new Error('Autoplay blocked');
      },
    });

    await expect(transmitBits(new Uint8Array([1, 0]))).rejects.toThrow(
      /Failed to resume AudioContext: Autoplay blocked/i,
    );
  });

  it('rejects when AudioContext remains suspended after resume()', async () => {
    installMockAudioContext({
      state: 'suspended',
      resumeImpl: async () => {
        // state remains 'suspended'
      },
    });

    await expect(transmitBits(new Uint8Array([1, 0]))).rejects.toThrow(
      /AudioContext is not running/i,
    );
  });

  it('schedules expected FSK frequencies for 0 and 1 bits', async () => {
    const { freqEvents } = installMockAudioContext({ state: 'running' });

    await transmitBits(new Uint8Array([0, 1, 0]));

    const scheduledFreqs = freqEvents.map((e) => e.value);
    expect(scheduledFreqs).toContain(FSK_FREQ_0);
    expect(scheduledFreqs).toContain(FSK_FREQ_1);
    expect(freqEvents[0].value).toBe(FSK_FREQ_0);
  });

  it('prevents overlapping transmissions and supports stopTransmission()', async () => {
    const { mockOscillator } = installMockAudioContext({
      state: 'running',
      autoEnd: false,
    });

    const first = transmitBits(new Uint8Array([1, 0]));
    await Promise.resolve();
    await expect(transmitBits(new Uint8Array([0, 1]))).rejects.toThrow(
      /already in progress/i,
    );

    stopTransmission();
    await expect(first).rejects.toThrow(/stopped/i);
    expect(mockOscillator.stop).toHaveBeenCalled();
  });

  it('uses DEFAULT_TX_VOLUME by default and respects custom volume', async () => {
    const { gainRamps } = installMockAudioContext({ state: 'running' });
    await transmitBits(new Uint8Array([1]));
    expect(gainRamps.some((r) => r.value === DEFAULT_TX_VOLUME)).toBe(true);

    closeAudioContext();
    const { gainRamps: customRamps } = installMockAudioContext({ state: 'running' });
    await transmitBits(new Uint8Array([1]), { volume: 0.7 });
    expect(customRamps.some((r) => r.value === 0.7)).toBe(true);
  });

  it('holds steady gain across identical consecutive bits and fades only on transitions', async () => {
    const { gainRamps } = installMockAudioContext({ state: 'running' });
    await transmitBits(new Uint8Array([0, 0, 0, 0]));
    // Only initial fade-in (to DEFAULT_TX_VOLUME) and final fade-out (to 0)
    expect(gainRamps.map((r) => r.value)).toEqual([DEFAULT_TX_VOLUME, 0]);

    closeAudioContext();
    const { gainRamps: transitionRamps } = installMockAudioContext({ state: 'running' });
    await transmitBits(new Uint8Array([0, 1]));
    // Fade-in, dip to 0 at transition, fade back in, final fade-out
    expect(transitionRamps.map((r) => r.value)).toEqual([
      DEFAULT_TX_VOLUME,
      0,
      DEFAULT_TX_VOLUME,
      0,
    ]);
  });

  it.each(SYMBOL_DURATION_OPTIONS)(
    'schedules oscillator stop time accurately for %ss symbol duration',
    async (symbolDuration) => {
      const { mockOscillator } = installMockAudioContext({ state: 'running' });
      const bits = new Uint8Array([1, 0, 1, 0]);

      await transmitBits(bits, { symbolDuration });

      const expectedStart = 1.0 + 0.05;
      const expectedStop = expectedStart + bits.length * symbolDuration + 0.02;
      expect(mockOscillator.start).toHaveBeenCalledWith(expectedStart);
      expect(mockOscillator.stop.mock.calls[0][0]).toBeCloseTo(expectedStop, 6);
    },
  );
});
