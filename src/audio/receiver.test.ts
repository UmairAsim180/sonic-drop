/**
 * receiver.test.ts — Unit tests for AcousticReceiver and fftAnalyser utilities
 *
 * All Web Audio API and getUserMedia calls are mocked; no microphone or speaker
 * is required. The test environment is Node (Vitest default for this project).
 *
 * Test groups:
 *  1. fftAnalyser utilities (pure functions — no mocks needed)
 *  2. AcousticReceiver constructor validation
 *  3. AcousticReceiver.start() — getUserMedia error paths
 *  4. AcousticReceiver.start() — successful startup and audio graph setup
 *  5. Preamble detection state machine (driven by injected FFT data)
 *  6. Receive timeout fires onBitsReady
 *  7. stop() cleanup and idempotency
 */

import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockedFunction,
} from 'vitest';
import {
  frequencyToBin,
  binToFrequency,
  getBinMagnitude,
  averageBinMagnitude,
  dominantBin,
  snrMargin,
  configureAnalyser,
} from './fftAnalyser.ts';
import { AcousticReceiver } from './receiver.ts';
import { closeAudioContext } from './audioContext.ts';
import {
  FFT_SIZE,
  PROTOCOL_VERSION,
  RECEIVE_TIMEOUT_MS,
  SAMPLES_PER_SYMBOL,
  SYMBOL_DURATION,
  SYMBOL_DURATION_OPTIONS,
  SYNC_MARKER,
} from './config.ts';
import type { ReceiveOptions } from '../types.ts';

const TEST_BIN_0 = frequencyToBin(1200, FFT_SIZE, 48000);
const TEST_BIN_1 = frequencyToBin(2200, FFT_SIZE, 48000);

// ══════════════════════════════════════════════════════════════════════════
// Mock Infrastructure
// ══════════════════════════════════════════════════════════════════════════

/** Minimal mock for a MediaStreamTrack */
function makeMockTrack() {
  return {
    stop: vi.fn(),
    getSettings: vi.fn(() => ({
      sampleRate: 48000,
      channelCount: 1,
      autoGainControl: false,
      echoCancellation: false,
      noiseSuppression: false,
    })),
    kind: 'audio',
    readyState: 'live',
    muted: false,
  };
}

/** Minimal mock for a MediaStream */
function makeMockMediaStream(tracks = [makeMockTrack()]) {
  return {
    getTracks: vi.fn(() => tracks),
    getAudioTracks: vi.fn(() => tracks),
  };
}

/**
 * Build a complete Web Audio API mock and install it via vi.stubGlobal.
 *
 * Returns handles to key objects so tests can manipulate them directly.
 *
 * The `fftDataOverride` callback lets individual tests inject specific
 * FFT data for each `getFloatFrequencyData` call.
 */
function installMockWebAudio(opts: {
  sampleRate?: number;
  fftDataOverride?: (buf: Float32Array) => void;
  timeDomainDataOverride?: (buf: Float32Array) => void;
  getUserMediaImpl?: () => Promise<unknown>;
} = {}) {
  const sampleRate = opts.sampleRate ?? 48000;

  // Track all interval/timeout ids so we can control fake timers.
  // (We use vi.useFakeTimers for the receiver tests.)

  const mockTracks = [makeMockTrack()];
  const mockStream = makeMockMediaStream(mockTracks);

  const mockAnalyser = {
    fftSize: FFT_SIZE,
    get frequencyBinCount() {
      return this.fftSize / 2;
    },
    smoothingTimeConstant: 0,
    getFloatFrequencyData: vi.fn((buf: Float32Array) => {
      if (opts.fftDataOverride) {
        opts.fftDataOverride(buf);
      } else {
        buf.fill(-100); // silence by default
      }
    }),
    getFloatTimeDomainData: vi.fn((buf: Float32Array) => {
      if (opts.timeDomainDataOverride) {
        opts.timeDomainDataOverride(buf);
      } else {
        buf.fill(0);
      }
    }),
    connect: vi.fn(),
    disconnect: vi.fn(),
  };

  const mockSource = {
    connect: vi.fn(),
    disconnect: vi.fn(),
  };

  const mockCtx = {
    state: 'running' as AudioContextState,
    sampleRate,
    destination: {},
    createAnalyser: vi.fn(() => mockAnalyser),
    createMediaStreamSource: vi.fn(() => mockSource),
    resume: vi.fn(async () => undefined),
    close: vi.fn(async () => undefined),
  };

  const AudioContextCtor = vi.fn(function () { return mockCtx; });
  vi.stubGlobal('AudioContext', AudioContextCtor);

  const getUserMedia =
    opts.getUserMediaImpl ??
    vi.fn(async () => mockStream);

  vi.stubGlobal('navigator', {
    mediaDevices: {
      getUserMedia,
    },
  });

  return { mockCtx, mockAnalyser, mockSource, mockStream, mockTracks };
}

/** Build a minimal valid ReceiveOptions object with spy callbacks. */
type MockReceiveOptions = ReceiveOptions & {
  onPreamble: MockedFunction<() => void>;
  onBitsReady: MockedFunction<(bits: Uint8Array) => void>;
  onError: MockedFunction<(err: Error) => void>;
};

function makeOptions(overrides: Partial<ReceiveOptions> = {}): MockReceiveOptions {
  return {
    freq0: 1200,
    freq1: 2200,
    symbolDuration: SYMBOL_DURATION,
    fftSize: FFT_SIZE,
    onPreamble: vi.fn(),
    onBitsReady: vi.fn(),
    onError: vi.fn(),
    ...overrides,
  } as MockReceiveOptions;
}

function numberToBits(value: number, bitCount: number): number[] {
  return Array.from(
    { length: bitCount },
    (_, index) => (value >> (bitCount - index - 1)) & 1,
  );
}

afterEach(() => {
  closeAudioContext();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

// ══════════════════════════════════════════════════════════════════════════
// 1. fftAnalyser utilities
// ══════════════════════════════════════════════════════════════════════════

describe('frequencyToBin', () => {
  it('maps 1200 Hz to the correct bin at 48 kHz / fftSize 2048', () => {
    // 1200 * 2048 / 48000 = 51.2 → round → 51
    expect(frequencyToBin(1200, 2048, 48000)).toBe(51);
  });

  it('maps 2200 Hz to the correct bin at 48 kHz / fftSize 2048', () => {
    // 2200 * 2048 / 48000 = 93.9 → round → 94
    expect(frequencyToBin(2200, 2048, 48000)).toBe(94);
  });

  it('maps 1200 Hz at 44100 Hz sample rate', () => {
    // 1200 * 2048 / 44100 = 55.7 → round → 56
    expect(frequencyToBin(1200, 2048, 44100)).toBe(56);
  });

  it('throws for frequency = 0', () => {
    expect(() => frequencyToBin(0, 2048, 48000)).toThrow(RangeError);
  });

  it('throws for frequency at Nyquist limit', () => {
    expect(() => frequencyToBin(24000, 2048, 48000)).toThrow(RangeError);
  });

  it('throws for negative frequency', () => {
    expect(() => frequencyToBin(-100, 2048, 48000)).toThrow(RangeError);
  });
});

describe('binToFrequency', () => {
  it('inverts frequencyToBin (lossy round-trip)', () => {
    const bin = frequencyToBin(1200, 2048, 48000); // 51
    const freq = binToFrequency(bin, 2048, 48000);  // 51 * 48000 / 2048 ≈ 1195 Hz
    // The round-trip is lossy; just verify it is within half a bin
    const binWidth = 48000 / 2048;
    expect(Math.abs(freq - 1200)).toBeLessThanOrEqual(binWidth / 2);
  });
});

describe('getBinMagnitude', () => {
  it('returns the correct dBFS value for an in-range bin', () => {
    const data = new Float32Array(1024).fill(-80);
    data[51] = -30;
    expect(getBinMagnitude(data, 51)).toBe(-30);
  });

  it('returns -Infinity for an out-of-range bin', () => {
    const data = new Float32Array(1024).fill(-80);
    expect(getBinMagnitude(data, 2000)).toBe(-Infinity);
    expect(getBinMagnitude(data, -1)).toBe(-Infinity);
  });
});

describe('averageBinMagnitude', () => {
  it('averages values over a bin range', () => {
    const data = new Float32Array(1024).fill(-100);
    data[50] = -40;
    data[51] = -30;
    data[52] = -20;
    // average of 3 finite values: (-40 + -30 + -20) / 3 = -30
    expect(averageBinMagnitude(data, 50, 52)).toBeCloseTo(-30);
  });

  it('ignores -Infinity values', () => {
    const data = new Float32Array(1024).fill(-Infinity);
    data[51] = -30;
    // only one finite value
    expect(averageBinMagnitude(data, 50, 52)).toBeCloseTo(-30);
  });

  it('returns -Infinity for an empty or invalid range', () => {
    const data = new Float32Array(1024).fill(-80);
    expect(averageBinMagnitude(data, 100, 50)).toBe(-Infinity);
  });

  it('clamps to array bounds without throwing', () => {
    const data = new Float32Array(10).fill(-60);
    // range [8, 15] exceeds array; should clamp to [8, 9]
    expect(averageBinMagnitude(data, 8, 15)).toBeCloseTo(-60);
  });
});

describe('dominantBin', () => {
  it('returns the bin with the highest magnitude', () => {
    const data = new Float32Array(1024).fill(-100);
    data[51] = -30; // bin 51 is louder
    data[94] = -60;
    expect(dominantBin(data, [51, 94])).toBe(51);
  });

  it('returns bin1 when bin1 is louder (represents binary 1)', () => {
    const data = new Float32Array(1024).fill(-100);
    data[51] = -60;
    data[94] = -20; // bin 94 is louder
    expect(dominantBin(data, [51, 94])).toBe(94);
  });

  it('returns first candidate when all magnitudes are equal', () => {
    const data = new Float32Array(1024).fill(-50);
    expect(dominantBin(data, [51, 94])).toBe(51);
  });

  it('throws for empty candidates array', () => {
    const data = new Float32Array(1024);
    expect(() => dominantBin(data, [])).toThrow(RangeError);
  });
});

describe('snrMargin', () => {
  it('returns the dB difference between the loudest and second-loudest bin', () => {
    const data = new Float32Array(1024).fill(-100);
    data[51] = -20;  // winner
    data[94] = -40;  // runner-up
    // margin = -20 - (-40) = 20 dB
    expect(snrMargin(data, [51, 94])).toBeCloseTo(20);
  });

  it('returns 0 for a single candidate', () => {
    const data = new Float32Array(1024).fill(-50);
    expect(snrMargin(data, [51])).toBe(0);
  });

  it('returns 0 for an empty candidate list', () => {
    const data = new Float32Array(1024).fill(-50);
    expect(snrMargin(data, [])).toBe(0);
  });

  it('ignores -Infinity values when fewer than 2 finite values remain', () => {
    const data = new Float32Array(1024).fill(-Infinity);
    data[51] = -30;
    // only one finite value → returns 0
    expect(snrMargin(data, [51, 94])).toBe(0);
  });
});

describe('configureAnalyser', () => {
  it('sets fftSize and smoothingTimeConstant on the analyser', () => {
    const analyser = {
      fftSize: 0,
      smoothingTimeConstant: 0,
      frequencyBinCount: 1024,
    } as unknown as AnalyserNode;
    const buf = configureAnalyser(analyser, 2048, 0.1);
    expect(analyser.fftSize).toBe(2048);
    expect(analyser.smoothingTimeConstant).toBe(0.1);
    expect(buf).toBeInstanceOf(Float32Array);
    expect(buf.length).toBe(1024); // frequencyBinCount
  });
});

// ══════════════════════════════════════════════════════════════════════════
// 2. AcousticReceiver constructor validation
// ══════════════════════════════════════════════════════════════════════════

describe('AcousticReceiver constructor validation', () => {
  it('throws for freq0 = 0', () => {
    expect(() => new AcousticReceiver(makeOptions({ freq0: 0 }))).toThrow(RangeError);
  });

  it('throws for negative freq1', () => {
    expect(() => new AcousticReceiver(makeOptions({ freq1: -1 }))).toThrow(RangeError);
  });

  it('throws when freq0 === freq1', () => {
    expect(() => new AcousticReceiver(makeOptions({ freq0: 1200, freq1: 1200 }))).toThrow(
      RangeError,
    );
  });

  it('throws for symbolDuration = 0', () => {
    expect(() => new AcousticReceiver(makeOptions({ symbolDuration: 0 }))).toThrow(RangeError);
  });

  it('throws for non-power-of-2 fftSize', () => {
    expect(() => new AcousticReceiver(makeOptions({ fftSize: 1000 }))).toThrow(RangeError);
  });

  it('throws for fftSize smaller than 32', () => {
    expect(() => new AcousticReceiver(makeOptions({ fftSize: 16 }))).toThrow(RangeError);
  });

  it('throws when onPreamble is not a function', () => {
    expect(() =>
      new AcousticReceiver(makeOptions({ onPreamble: 'not-a-fn' as unknown as () => void })),
    ).toThrow(TypeError);
  });

  it('constructs successfully with valid options', () => {
    expect(() => new AcousticReceiver(makeOptions())).not.toThrow();
  });
});

// ══════════════════════════════════════════════════════════════════════════
// 3. AcousticReceiver.start() — getUserMedia error paths
// ══════════════════════════════════════════════════════════════════════════

describe('AcousticReceiver.start() — getUserMedia failures', () => {
  it('calls onError and rejects when microphone permission is denied', async () => {
    installMockWebAudio({
      getUserMediaImpl: async () => {
        throw new DOMException('Permission denied', 'NotAllowedError');
      },
    });

    const opts = makeOptions();
    const receiver = new AcousticReceiver(opts);
    await expect(receiver.start()).rejects.toThrow(/Permission denied/i);
    expect(opts.onError).toHaveBeenCalledTimes(1);
  });

  it('calls onError and rejects when no microphone is available', async () => {
    installMockWebAudio({
      getUserMediaImpl: async () => {
        throw new DOMException('No device found', 'NotFoundError');
      },
    });

    const opts = makeOptions();
    const receiver = new AcousticReceiver(opts);
    await expect(receiver.start()).rejects.toThrow(/No device found/i);
    expect(opts.onError).toHaveBeenCalledTimes(1);
  });

  it('calls onError and rejects when AudioContext is unsupported', async () => {
    vi.stubGlobal('AudioContext', undefined);
    vi.stubGlobal('navigator', {
      mediaDevices: { getUserMedia: vi.fn() },
    });

    const opts = makeOptions();
    const receiver = new AcousticReceiver(opts);
    await expect(receiver.start()).rejects.toThrow(/AudioContext is not supported/i);
    expect(opts.onError).toHaveBeenCalledTimes(1);
  });

  it('rejects and calls onError if start() is called twice on the same instance', async () => {
    vi.useFakeTimers();
    installMockWebAudio();

    const opts = makeOptions();
    const receiver = new AcousticReceiver(opts);

    await receiver.start();

    // Second call should reject immediately
    await expect(receiver.start()).rejects.toThrow(/already started/i);
    expect(opts.onError).toHaveBeenCalledTimes(1);

    receiver.stop();
    vi.useRealTimers();
  });
});

// ══════════════════════════════════════════════════════════════════════════
// 4. AcousticReceiver.start() — successful startup
// ══════════════════════════════════════════════════════════════════════════

describe('AcousticReceiver.start() — successful startup', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  it('waits for a suspended AudioContext to resume before requesting the microphone', async () => {
    const startupSteps: string[] = [];
    const { mockCtx } = installMockWebAudio({
      getUserMediaImpl: async () => {
        startupSteps.push('microphone');
        return makeMockMediaStream();
      },
    });
    mockCtx.state = 'suspended';
    mockCtx.resume.mockImplementation(async () => {
      startupSteps.push('resume-start');
      await Promise.resolve();
      mockCtx.state = 'running';
      startupSteps.push('resume-end');
    });

    const receiver = new AcousticReceiver(makeOptions());
    await receiver.start();

    expect(startupSteps).toEqual(['resume-start', 'resume-end', 'microphone']);
    receiver.stop();
  });

  it('requests microphone with AGC/echo/noise suppression disabled', async () => {
    installMockWebAudio();

    const opts = makeOptions();
    const receiver = new AcousticReceiver(opts);
    await receiver.start();

    expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledWith({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
      video: false,
    });

    receiver.stop();
  });

  it('connects source node to analyser but NOT to destination (no mic feedback)', async () => {
    const { mockSource, mockAnalyser, mockCtx } = installMockWebAudio();

    const opts = makeOptions();
    const receiver = new AcousticReceiver(opts);
    await receiver.start();

    expect(mockCtx.createMediaStreamSource).toHaveBeenCalledTimes(1);
    expect(mockCtx.createAnalyser).toHaveBeenCalledTimes(1);
    expect(mockSource.connect).toHaveBeenCalledWith(mockAnalyser);
    // The analyser must NOT be connected to destination
    expect(mockAnalyser.connect).not.toHaveBeenCalled();

    receiver.stop();
  });

  it('configures the analyser with the fftSize from options', async () => {
    const { mockAnalyser } = installMockWebAudio();

    const opts = makeOptions({ fftSize: 4096 });
    const receiver = new AcousticReceiver(opts);
    await receiver.start();

    expect(mockAnalyser.fftSize).toBe(4096);

    receiver.stop();
  });

  it('does not call onPreamble or onBitsReady during silent startup', async () => {
    installMockWebAudio(); // default: fftData filled with -100 dBFS (silence)

    const opts = makeOptions();
    const receiver = new AcousticReceiver(opts);
    await receiver.start();

    // Advance time by several symbol periods
    vi.advanceTimersByTime(opts.symbolDuration * 1000 * 10);

    expect(opts.onPreamble).not.toHaveBeenCalled();
    expect(opts.onBitsReady).not.toHaveBeenCalled();

    receiver.stop();
  });

  it('takes the configured number of FFT samples per symbol', async () => {
    const { mockAnalyser } = installMockWebAudio();
    const opts = makeOptions();
    const receiver = new AcousticReceiver(opts);
    await receiver.start();

    vi.advanceTimersByTime(opts.symbolDuration * 1000 * 10 + 1);

    expect(mockAnalyser.getFloatFrequencyData).toHaveBeenCalledTimes(
      10 * SAMPLES_PER_SYMBOL,
    );
    receiver.stop();
  });
});

// ══════════════════════════════════════════════════════════════════════════
// 5. Preamble detection state machine
// ══════════════════════════════════════════════════════════════════════════

describe('AcousticReceiver — preamble detection', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  /**
   * Inject alternating bits by controlling FFT data:
   *   bit = 0 → bin0 is louder (by > MIN_SNR_MARGIN_DB = 3 dB)
   *   bit = 1 → bin1 is louder
   *
   * At 48 kHz and fftSize 2048: bin0 = 51, bin1 = 94.
   */

  it('fires onPreamble after ≥ 16 consecutive alternating bit pairs', async () => {
    // We need to control which bin is louder on each sample tick.
    // The FFT override receives a call per setInterval tick.
    let callCount = 0;

    installMockWebAudio({
      fftDataOverride: (buf: Float32Array) => {
        buf.fill(-100);
        const symbolIndex = Math.floor(callCount / SAMPLES_PER_SYMBOL);
        // Preamble alternates by symbol; each symbol uses the configured sample count.
        // With 48 kHz and fftSize 2048: bin0=51, bin1=94.
        if (symbolIndex % 2 === 0) {
          buf[TEST_BIN_1] = -20; // bit 1: freq1 is loud
        } else {
          buf[TEST_BIN_0] = -20; // bit 0: freq0 is loud
        }
        callCount++;
      },
    });

    const opts = makeOptions();
    const receiver = new AcousticReceiver(opts);
    await receiver.start();

    // We need 32 alternating bits (PREAMBLE_BIT_COUNT) for 16 pairs (PREAMBLE_THRESHOLD).
    // Each tick fires once per symbolDuration. Advance enough ticks.
    const symbolMs = opts.symbolDuration * 1000;
    vi.advanceTimersByTime(symbolMs * 35); // 35 ticks > 32 needed

    expect(opts.onPreamble).toHaveBeenCalledTimes(1);

    receiver.stop();
  });

  it('does not fire onPreamble for fewer than PREAMBLE_THRESHOLD pairs', async () => {
    // Only send 10 alternating bits (5 pairs), then silence.
    let callCount = 0;
    installMockWebAudio({
      fftDataOverride: (buf: Float32Array) => {
        buf.fill(-100);
        const symbolIndex = Math.floor(callCount / SAMPLES_PER_SYMBOL);
        if (symbolIndex < 10) {
          if (symbolIndex % 2 === 0) {
            buf[TEST_BIN_1] = -20;
          } else {
            buf[TEST_BIN_0] = -20;
          }
        }
        // After 10 ticks: all bins equal (-100 dBFS).
        // During scanning, margin = 0 < MIN_SNR_MARGIN_DB → sample skipped → preamble window
        // does not advance beyond 10 bits → 5 pairs < PREAMBLE_THRESHOLD → no preamble fired.
        callCount++;
      },
    });

    const opts = makeOptions();
    const receiver = new AcousticReceiver(opts);
    await receiver.start();

    vi.advanceTimersByTime(opts.symbolDuration * 1000 * 30);

    expect(opts.onPreamble).not.toHaveBeenCalled();

    receiver.stop();
  });

  it('does not fire onPreamble for non-alternating bits (all 1s)', async () => {
    installMockWebAudio({
      fftDataOverride: (buf: Float32Array) => {
        buf.fill(-100);
        buf[TEST_BIN_1] = -20; // always freq1: bit = 1 — not alternating
      },
    });

    const opts = makeOptions();
    const receiver = new AcousticReceiver(opts);
    await receiver.start();

    vi.advanceTimersByTime(opts.symbolDuration * 1000 * 50);

    expect(opts.onPreamble).not.toHaveBeenCalled();

    receiver.stop();
  });

  it('fires onPreamble exactly once even if more alternating bits follow', async () => {
    // Continuous alternating signal — preamble fires once, then collecting frame bits.
    let callCount = 0;
    installMockWebAudio({
      fftDataOverride: (buf: Float32Array) => {
        buf.fill(-100);
        const symbolIndex = Math.floor(callCount / SAMPLES_PER_SYMBOL);
        if (symbolIndex % 2 === 0) {
          buf[TEST_BIN_1] = -20;
        } else {
          buf[TEST_BIN_0] = -20;
        }
        callCount++;
      },
    });

    const opts = makeOptions();
    const receiver = new AcousticReceiver(opts);
    await receiver.start();

    vi.advanceTimersByTime(opts.symbolDuration * 1000 * 100);

    expect(opts.onPreamble).toHaveBeenCalledTimes(1);

    receiver.stop();
  });
});

describe('AcousticReceiver audio diagnostics', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  it('reports detected tones, frequency margin, microphone peak, and clipping suspicion', async () => {
    let sampleCount = 0;
    const diagnostics = vi
      .spyOn(console, 'info')
      .mockImplementation(() => undefined);
    installMockWebAudio({
      fftDataOverride: (buf: Float32Array) => {
        buf.fill(-100);
        const symbolIndex = Math.floor(sampleCount / SAMPLES_PER_SYMBOL);
        buf[symbolIndex % 2 === 0 ? TEST_BIN_1 : TEST_BIN_0] = -20;
        sampleCount++;
      },
      timeDomainDataOverride: (buf) => buf.fill(1),
    });

    const options = makeOptions();
    const receiver = new AcousticReceiver(options);
    await receiver.start();
    vi.advanceTimersByTime(options.symbolDuration * 1000 * 40);

    const logText = diagnostics.mock.calls
      .map(([message]) => String(message))
      .join('\n');
    expect(logText).toContain('Mic active');
    expect(logText).toContain('agc=false');
    expect(logText).toContain('tones=1200Hz:');
    expect(logText).toContain('2200Hz:');
    expect(logText).toContain('avg bin margin=');
    expect(logText).toContain('mic peak=1.000 (0.0dBFS)');
    expect(logText).toContain('possible flat-top clipping');

    receiver.stop();
  });
});

// ══════════════════════════════════════════════════════════════════════════
// 5b. SNR gating: phase-conditional behaviour
// ══════════════════════════════════════════════════════════════════════════

describe('AcousticReceiver — SNR gating is phase-conditional', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  it('skips low-SNR samples during scanning (preamble window does not advance)', async () => {
    // Send exactly PREAMBLE_THRESHOLD * 2 - 2 = 30 high-SNR alternating bits,
    // then switch to low-SNR (equal bins) for the rest.
    // The preamble window gets 30 bits (15 pairs) — one pair short of threshold.
    // Low-SNR ticks during scanning are skipped, so the window stays at 30.
    let callCount = 0;
    const HIGH_SNR_TICKS = 30; // 15 pairs — just below PREAMBLE_THRESHOLD (16)

    installMockWebAudio({
      fftDataOverride: (buf: Float32Array) => {
        buf.fill(-100); // equal bins → SNR margin = 0
        const symbolIndex = Math.floor(callCount / SAMPLES_PER_SYMBOL);
        if (symbolIndex < HIGH_SNR_TICKS) {
          if (symbolIndex % 2 === 0) buf[TEST_BIN_1] = -20; // bit 1
          else buf[TEST_BIN_0] = -20;                      // bit 0
        }
        // After HIGH_SNR_TICKS: all bins equal → skipped during scanning
        callCount++;
      },
    });

    const opts = makeOptions();
    const receiver = new AcousticReceiver(opts);
    await receiver.start();

    vi.advanceTimersByTime(opts.symbolDuration * 1000 * 60);

    // Should NOT have detected a preamble (only 15 pairs, need 16)
    expect(opts.onPreamble).not.toHaveBeenCalled();

    receiver.stop();
  });

  it('records every low-SNR tick as a bit during frame accumulation (no dropped positions)', async () => {
    const headerBits = [
      ...Array.from({ length: 32 }, (_, index) => (index % 2 === 0 ? 1 : 0)),
      ...numberToBits(SYNC_MARKER, 16),
      ...numberToBits(PROTOCOL_VERSION, 8),
      ...numberToBits(1, 8),
    ];
    const N_FRAME_TICKS = 24;
    let callCount = 0;

    installMockWebAudio({
      fftDataOverride: (buf: Float32Array) => {
        buf.fill(-100); // default: equal bins
        const symbolIndex = Math.floor(callCount / SAMPLES_PER_SYMBOL);
        if (symbolIndex < headerBits.length) {
          const bit = headerBits[symbolIndex];
          buf[bit === 1 ? TEST_BIN_1 : TEST_BIN_0] = -20;
        }
        // After the complete header, equal-bin samples are still frame positions.
        callCount++;
      },
    });

    const opts = makeOptions();
    const receiver = new AcousticReceiver(opts);
    await receiver.start();

    const symbolMs = opts.symbolDuration * 1000;

    vi.advanceTimersByTime(symbolMs * headerBits.length + 10);
    expect(opts.onPreamble).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(symbolMs * N_FRAME_TICKS);
    vi.advanceTimersByTime(10_000);

    expect(opts.onBitsReady).toHaveBeenCalledTimes(1);
    const bits: Uint8Array = opts.onBitsReady.mock.calls[0][0];

    expect(bits.length).toBe(headerBits.length - 32 + N_FRAME_TICKS);
    expect(Array.from(bits.slice(-N_FRAME_TICKS))).toEqual(
      new Array(N_FRAME_TICKS).fill(0),
    );
    for (const bit of bits) {
      expect(bit === 0 || bit === 1).toBe(true);
    }

    receiver.stop();
  });

  it('high-SNR frame bits are still correctly decoded after the fix', async () => {
    const FRAME_BITS = [1, 0, 1, 0, 1, 0, 1, 0];
    const frameBits = [
      ...numberToBits(SYNC_MARKER, 16),
      ...numberToBits(PROTOCOL_VERSION, 8),
      ...numberToBits(1, 8),
      ...FRAME_BITS,
      ...numberToBits(0xabcd, 16),
    ];
    const transmittedBits = [
      ...Array.from({ length: 32 }, (_, index) => (index % 2 === 0 ? 1 : 0)),
      ...frameBits,
    ];
    let callCount = 0;

    installMockWebAudio({
      fftDataOverride: (buf: Float32Array) => {
        buf.fill(-100);
        const symbolIndex = Math.floor(callCount / SAMPLES_PER_SYMBOL);
        const bit = transmittedBits[symbolIndex] ?? 0;
        buf[bit === 1 ? TEST_BIN_1 : TEST_BIN_0] = -20;
        callCount++;
      },
    });

    const opts = makeOptions();
    const receiver = new AcousticReceiver(opts);
    await receiver.start();

    const symbolMs = opts.symbolDuration * 1000;

    vi.advanceTimersByTime(symbolMs * transmittedBits.length + 10);
    expect(opts.onPreamble).toHaveBeenCalledTimes(1);

    expect(opts.onBitsReady).toHaveBeenCalledTimes(1);
    const bits: Uint8Array = opts.onBitsReady.mock.calls[0][0];
    expect(bits).toEqual(Uint8Array.from(frameBits));
    expect(Array.from(bits.slice(32, 32 + FRAME_BITS.length))).toEqual(FRAME_BITS);

    receiver.stop();
  });
});

// ══════════════════════════════════════════════════════════════════════════
// 6. Receive timeout fires onBitsReady
// ══════════════════════════════════════════════════════════════════════════

describe('AcousticReceiver — receive timeout', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  it.each(SYMBOL_DURATION_OPTIONS)(
    'decodes a complete frame at %ss symbol duration',
    async (symbolDuration) => {
      const frameBits = [
        ...numberToBits(SYNC_MARKER, 16),
        ...numberToBits(PROTOCOL_VERSION, 8),
        ...numberToBits(1, 8),
        ...numberToBits(0x41, 8),
        ...numberToBits(0xabcd, 16),
      ];
      const transmittedBits = [
        ...Array.from({ length: 32 }, (_, index) => (index % 2 === 0 ? 1 : 0)),
        ...frameBits,
      ];
      let sampleIndex = 0;

      installMockWebAudio({
        fftDataOverride: (buf: Float32Array) => {
          buf.fill(-100);
          const bit =
            transmittedBits[Math.floor(sampleIndex / SAMPLES_PER_SYMBOL)] ?? 0;
          buf[bit === 1 ? TEST_BIN_1 : TEST_BIN_0] = -20;
          sampleIndex++;
        },
      });

      const opts = makeOptions({ symbolDuration });
      const receiver = new AcousticReceiver(opts);
      await receiver.start();

      vi.advanceTimersByTime(
        transmittedBits.length * symbolDuration * 1000 + 20,
      );

      expect(opts.onPreamble).toHaveBeenCalledTimes(1);
      expect(opts.onBitsReady).toHaveBeenCalledTimes(1);
      expect(opts.onBitsReady.mock.calls[0][0]).toEqual(
        Uint8Array.from(frameBits),
      );
      receiver.stop();
    },
  );

  it('finds the sync marker after a one-bit acquisition offset', async () => {
    const frameBits = [
      ...numberToBits(SYNC_MARKER, 16),
      ...numberToBits(PROTOCOL_VERSION, 8),
      ...numberToBits(1, 8),
      ...numberToBits(0x41, 8),
      ...numberToBits(0xabcd, 16),
    ];
    const transmittedBits = [
      ...Array.from({ length: 32 }, (_, index) => (index % 2 === 0 ? 1 : 0)),
      1,
      ...frameBits,
    ];
    let sampleIndex = 0;

    installMockWebAudio({
      fftDataOverride: (buf: Float32Array) => {
        buf.fill(-100);
        const bit =
          transmittedBits[Math.floor(sampleIndex / SAMPLES_PER_SYMBOL)] ?? 0;
        buf[bit === 1 ? TEST_BIN_1 : TEST_BIN_0] = -20;
        sampleIndex++;
      },
    });

    const opts = makeOptions();
    const receiver = new AcousticReceiver(opts);
    await receiver.start();

    vi.advanceTimersByTime(
      transmittedBits.length * opts.symbolDuration * 1000 + 20,
    );

    expect(opts.onBitsReady).toHaveBeenCalledTimes(1);
    expect(opts.onBitsReady.mock.calls[0][0]).toEqual(Uint8Array.from(frameBits));
    receiver.stop();
  });

  it('delivers a complete frame immediately after its declared length arrives', async () => {
    const frameBits = [
      ...numberToBits(SYNC_MARKER, 16),
      ...numberToBits(PROTOCOL_VERSION, 8),
      ...numberToBits(1, 8),
      ...numberToBits(0x41, 8),
      ...numberToBits(0xabcd, 16),
    ];
    const transmittedBits = [
      ...Array.from({ length: 32 }, (_, index) => (index % 2 === 0 ? 1 : 0)),
      ...frameBits,
    ];
    let sampleIndex = 0;

    installMockWebAudio({
      fftDataOverride: (buf: Float32Array) => {
        buf.fill(-100);
        const signalBit = transmittedBits[
          Math.floor(sampleIndex / SAMPLES_PER_SYMBOL)
        ] ?? 0;
        const bit = signalBit ^ (
          sampleIndex === (32 + 5) * SAMPLES_PER_SYMBOL + 1 ? 1 : 0
        );
        buf[bit === 1 ? TEST_BIN_1 : TEST_BIN_0] = -20;
        sampleIndex++;
      },
    });

    const opts = makeOptions();
    const receiver = new AcousticReceiver(opts);
    await receiver.start();

    vi.advanceTimersByTime(
      transmittedBits.length * opts.symbolDuration * 1000 + 10,
    );

    expect(opts.onBitsReady).toHaveBeenCalledTimes(1);
    expect(opts.onBitsReady.mock.calls[0][0]).toEqual(Uint8Array.from(frameBits));
    receiver.stop();
  });

  it('fires onBitsReady with accumulated bits after RECEIVE_TIMEOUT_MS', async () => {
    // Send only a preamble; silence must not be mistaken for a complete frame.
    let callCount = 0;
    const PREAMBLE_TICKS = 32;

    installMockWebAudio({
      fftDataOverride: (buf: Float32Array) => {
        buf.fill(-100);
        const symbolIndex = Math.floor(callCount / SAMPLES_PER_SYMBOL);
        if (symbolIndex < PREAMBLE_TICKS) {
          // alternating preamble
          if (symbolIndex % 2 === 0) buf[TEST_BIN_1] = -20;
          else buf[TEST_BIN_0] = -20;
        }
        callCount++;
      },
    });

    const opts = makeOptions();
    const receiver = new AcousticReceiver(opts);
    await receiver.start();

    const symbolMs = opts.symbolDuration * 1000;

    // Advance enough symbols to trigger preamble
    vi.advanceTimersByTime(symbolMs * PREAMBLE_TICKS + 1);
    expect(opts.onPreamble).toHaveBeenCalledTimes(1);

    const fixedHeaderBits = 16 + 8 + 8;
    vi.advanceTimersByTime(RECEIVE_TIMEOUT_MS - 1);
    expect(opts.onBitsReady).not.toHaveBeenCalled();

    vi.advanceTimersByTime(fixedHeaderBits * symbolMs + 100);

    expect(opts.onBitsReady).toHaveBeenCalledTimes(1);
    const deliveredBits: Uint8Array = opts.onBitsReady.mock.calls[0][0];
    expect(deliveredBits).toBeInstanceOf(Uint8Array);
    // Should have received some bits (at least the frame bits we sent)
    expect(deliveredBits.length).toBeGreaterThan(0);
    // All values must be 0 or 1
    for (const bit of deliveredBits) {
      expect(bit === 0 || bit === 1).toBe(true);
    }

    receiver.stop();
  });

  it('does not fire onBitsReady before preamble is detected', async () => {
    installMockWebAudio(); // silence throughout

    const opts = makeOptions();
    const receiver = new AcousticReceiver(opts);
    await receiver.start();

    // Advance well past RECEIVE_TIMEOUT_MS
    vi.advanceTimersByTime(10000);

    expect(opts.onBitsReady).not.toHaveBeenCalled();

    receiver.stop();
  });
});

// ══════════════════════════════════════════════════════════════════════════
// 7. stop() cleanup
// ══════════════════════════════════════════════════════════════════════════

describe('AcousticReceiver.stop()', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  it('stops all media tracks on stop()', async () => {
    const { mockTracks } = installMockWebAudio();

    const opts = makeOptions();
    const receiver = new AcousticReceiver(opts);
    await receiver.start();

    receiver.stop();

    for (const track of mockTracks) {
      expect(track.stop).toHaveBeenCalledTimes(1);
    }
  });

  it('disconnects the source node on stop()', async () => {
    const { mockSource } = installMockWebAudio();

    const opts = makeOptions();
    const receiver = new AcousticReceiver(opts);
    await receiver.start();

    receiver.stop();

    expect(mockSource.disconnect).toHaveBeenCalledTimes(1);
  });

  it('is idempotent — calling stop() twice does not throw', async () => {
    installMockWebAudio();

    const opts = makeOptions();
    const receiver = new AcousticReceiver(opts);
    await receiver.start();

    expect(() => {
      receiver.stop();
      receiver.stop();
    }).not.toThrow();
  });

  it('cancels preamble / frame accumulation — no callbacks fire after stop()', async () => {
    let callCount = 0;
    installMockWebAudio({
      fftDataOverride: (buf: Float32Array) => {
        buf.fill(-100);
        const symbolIndex = Math.floor(callCount / SAMPLES_PER_SYMBOL);
        if (symbolIndex % 2 === 0) buf[TEST_BIN_1] = -20;
        else buf[TEST_BIN_0] = -20;
        callCount++;
      },
    });

    const opts = makeOptions();
    const receiver = new AcousticReceiver(opts);
    await receiver.start();

    // Stop immediately — before preamble fires
    receiver.stop();

    // Advance timers far past when preamble and timeout would have fired
    vi.advanceTimersByTime(10000);

    expect(opts.onPreamble).not.toHaveBeenCalled();
    expect(opts.onBitsReady).not.toHaveBeenCalled();
    expect(opts.onError).not.toHaveBeenCalled();
  });

  it('releases mic even if stop() is called while getUserMedia is in-flight', async () => {
    // Simulate getUserMedia taking time, and stop() called before it resolves.
    let resolveGetUserMedia!: (stream: unknown) => void;
    const mockTrack = makeMockTrack();
    const delayedStream = { getTracks: vi.fn(() => [mockTrack]) };

    installMockWebAudio({
      getUserMediaImpl: () =>
        new Promise<unknown>((resolve) => {
          resolveGetUserMedia = resolve;
        }),
    });

    const opts = makeOptions();
    const receiver = new AcousticReceiver(opts);

    const startPromise = receiver.start(); // in flight — not resolved yet

    // start() waits for AudioContext readiness before calling getUserMedia.
    await Promise.resolve();

    // Stop before getUserMedia resolves
    receiver.stop();

    // Now resolve getUserMedia
    resolveGetUserMedia(delayedStream);

    // start() should resolve without throwing (stopped early)
    await startPromise;

    // The track that arrived late must still be stopped
    expect(mockTrack.stop).toHaveBeenCalled();
  });
});
