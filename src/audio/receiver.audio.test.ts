import { afterEach, describe, expect, it, vi } from 'vitest';
import { closeAudioContext } from './audioContext.ts';
import {
  FFT_SIZE,
  FSK_FREQ_0,
  FSK_FREQ_1,
  SYMBOL_DURATION_OPTIONS,
  SYMBOL_FADE_TIME,
} from './config.ts';
import { frequencyToBin } from './fftAnalyser.ts';
import { AcousticReceiver } from './receiver.ts';
import { buildFrame, decodeText, encodeText, parseFrame } from '../protocol/frame.ts';

const SAMPLE_RATE = 48000;
const BIN_0 = frequencyToBin(FSK_FREQ_0, FFT_SIZE, SAMPLE_RATE);
const BIN_1 = frequencyToBin(FSK_FREQ_1, FFT_SIZE, SAMPLE_RATE);

function installGeneratedAudio(
  transmittedBits: Uint8Array,
  symbolDuration: number,
  startSeconds: number,
  afterRead: () => void = () => undefined,
  outputGain = 0.7,
) {
  const frequencies = Array.from(transmittedBits, (bit) =>
    bit ? FSK_FREQ_1 : FSK_FREQ_0,
  );
  const phaseAtSymbol = new Float64Array(frequencies.length);
  for (let i = 1; i < frequencies.length; i++) {
    phaseAtSymbol[i] =
      phaseAtSymbol[i - 1] + frequencies[i - 1] * symbolDuration;
  }

  const sampleAt = (absoluteSample: number): number => {
    const time = absoluteSample / SAMPLE_RATE;
    const frameTime = time - startSeconds;
    const symbolIndex = Math.floor(frameTime / symbolDuration);
    let value = 0;

    if (symbolIndex >= 0 && symbolIndex < frequencies.length) {
      const symbolStart = startSeconds + symbolIndex * symbolDuration;
      const withinSymbol = time - symbolStart;
      const fadeIn =
        symbolIndex === 0 || frequencies[symbolIndex] !== frequencies[symbolIndex - 1];
      const fadeOut =
        symbolIndex === frequencies.length - 1 ||
        frequencies[symbolIndex] !== frequencies[symbolIndex + 1];
      let envelope = outputGain;
      if (fadeIn) envelope *= Math.min(1, Math.max(0, withinSymbol / SYMBOL_FADE_TIME));
      if (fadeOut) {
        envelope *= Math.min(
          1,
          Math.max(0, (symbolDuration - withinSymbol) / SYMBOL_FADE_TIME),
        );
      }
      const cycles =
        phaseAtSymbol[symbolIndex] + frequencies[symbolIndex] * withinSymbol;
      value = envelope * Math.sin(2 * Math.PI * cycles);
    }

    const noiseSeed = (Math.imul(absoluteSample, 1664525) + 1013904223) >>> 0;
    return value + ((noiseSeed / 0xffffffff) * 2 - 1) * 0.025;
  };

  const analyser = {
    fftSize: FFT_SIZE,
    get frequencyBinCount() {
      return this.fftSize / 2;
    },
    smoothingTimeConstant: 0,
    getFloatFrequencyData: vi.fn((output: Float32Array) => {
      const endSample = Math.floor((performance.now() / 1000) * SAMPLE_RATE);
      const firstSample = endSample - FFT_SIZE;
      const coefficients = [BIN_0, BIN_1].map(
        (bin) => 2 * Math.cos((2 * Math.PI * bin) / FFT_SIZE),
      );
      const states = coefficients.map(() => [0, 0]);

      for (let i = 0; i < FFT_SIZE; i++) {
        const absoluteSample = firstSample + i;
        const value = sampleAt(absoluteSample);
        const window =
          0.42 -
          0.5 * Math.cos((2 * Math.PI * i) / (FFT_SIZE - 1)) +
          0.08 * Math.cos((4 * Math.PI * i) / (FFT_SIZE - 1));

        for (let candidate = 0; candidate < coefficients.length; candidate++) {
          const [previous, previous2] = states[candidate];
          const current = value * window + coefficients[candidate] * previous - previous2;
          states[candidate][1] = previous;
          states[candidate][0] = current;
        }
      }

      output.fill(-120);
      for (let candidate = 0; candidate < states.length; candidate++) {
        const [previous, previous2] = states[candidate];
        const power = Math.max(
          previous2 * previous2 +
            previous * previous -
            coefficients[candidate] * previous * previous2,
          1e-12,
        );
        output[candidate === 0 ? BIN_0 : BIN_1] = 10 * Math.log10(power);
      }
      afterRead();
    }),
    getFloatTimeDomainData: vi.fn((output: Float32Array) => {
      const endSample = Math.floor((performance.now() / 1000) * SAMPLE_RATE);
      const firstSample = endSample - output.length;
      for (let i = 0; i < output.length; i++) {
        output[i] = sampleAt(firstSample + i);
      }
    }),
  };
  const source = { connect: vi.fn(), disconnect: vi.fn() };
  const track = {
    stop: vi.fn(),
    getSettings: vi.fn(() => ({
      sampleRate: SAMPLE_RATE,
      channelCount: 1,
      autoGainControl: false,
      echoCancellation: false,
      noiseSuppression: false,
    })),
    readyState: 'live',
    muted: false,
  };
  const stream = {
    getTracks: vi.fn(() => [track]),
    getAudioTracks: vi.fn(() => [track]),
  };
  const audioContext = {
    state: 'running' as AudioContextState,
    sampleRate: SAMPLE_RATE,
    destination: {},
    createAnalyser: vi.fn(() => analyser),
    createMediaStreamSource: vi.fn(() => source),
    resume: vi.fn(async () => undefined),
    close: vi.fn(async () => undefined),
  };

  vi.stubGlobal(
    'AudioContext',
    vi.fn(function () {
      return audioContext;
    }),
  );
  vi.stubGlobal('navigator', {
    mediaDevices: { getUserMedia: vi.fn(async () => stream) },
  });
}

afterEach(() => {
  closeAudioContext();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('AcousticReceiver generated audio simulation', () => {
  it.each(
    SYMBOL_DURATION_OPTIONS.flatMap((symbolDuration, durationIndex) =>
      [0, 0.007, 0.013].map((phaseOffset, offsetIndex) => ({
        symbolDuration,
        phaseOffset,
        payload: [
          'A',
          'a longer message to exercise different frame lengths',
          '🎵 नमस्ते',
        ][(durationIndex + offsetIndex) % 3],
      })),
    ),
  )(
    'decodes generated $symbolDuration s audio with $phaseOffset s timing offset',
    async ({ symbolDuration, phaseOffset, payload }) => {
      vi.useFakeTimers();
      const payloadBytes = encodeText(payload);
      const transmittedBits = buildFrame(payloadBytes);
      const transmitStart = 0.2 + phaseOffset;
      installGeneratedAudio(transmittedBits, symbolDuration, transmitStart);

      const onBitsReady = vi.fn<(bits: Uint8Array) => void>();
      const receiver = new AcousticReceiver({
        freq0: FSK_FREQ_0,
        freq1: FSK_FREQ_1,
        symbolDuration,
        fftSize: FFT_SIZE,
        onPreamble: vi.fn(),
        onBitsReady,
        onError: vi.fn(),
      });

      const diagnostics = vi
        .spyOn(console, 'info')
        .mockImplementation(() => undefined);
      await receiver.start();
      vi.advanceTimersByTime(
        (transmitStart + transmittedBits.length * symbolDuration + 1) * 1000,
      );

      expect(onBitsReady).toHaveBeenCalledTimes(1);
      const result = parseFrame(onBitsReady.mock.calls[0][0]);
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.payload).toEqual(payloadBytes);
        expect(decodeText(result.payload)).toBe(payload);
      }
      const logText = diagnostics.mock.calls
        .map(([message]) => String(message))
        .join('\n');
      expect(logText).toContain('tones=1200Hz:');
      expect(logText).toContain('avg bin margin=');
      expect(logText).toContain('mic peak=');
      receiver.stop();
    },
  );

  it.each([0.1, 0.15, 0.2, 0.25, 0.35, 0.5, 0.75])(
    'decodes under simulated linear transmitter gain %s',
    async (outputGain) => {
      vi.useFakeTimers();
      const symbolDuration = 0.08;
      const payloadBytes = encodeText('volume response');
      const transmittedBits = buildFrame(payloadBytes);
      const transmitStart = 0.2;
      installGeneratedAudio(
        transmittedBits,
        symbolDuration,
        transmitStart,
        () => undefined,
        outputGain,
      );

      const onBitsReady = vi.fn<(bits: Uint8Array) => void>();
      const receiver = new AcousticReceiver({
        freq0: FSK_FREQ_0,
        freq1: FSK_FREQ_1,
        symbolDuration,
        fftSize: FFT_SIZE,
        onPreamble: vi.fn(),
        onBitsReady,
        onError: vi.fn(),
      });

      await receiver.start();
      vi.advanceTimersByTime(
        (transmitStart + transmittedBits.length * symbolDuration + 1) * 1000,
      );

      expect(onBitsReady).toHaveBeenCalledTimes(1);
      const result = parseFrame(onBitsReady.mock.calls[0][0]);
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.payload).toEqual(payloadBytes);
      receiver.stop();
    },
  );

  it('uses the available votes when one sample slot is missed within a symbol', async () => {
    vi.useFakeTimers();
    const symbolDuration = 0.08;
    const payloadBytes = encodeText('timer jitter test payload '.repeat(2));
    const transmittedBits = buildFrame(payloadBytes);
    const transmitStart = 0.2;
    let injectedDelay = 0;
    const realPerformanceNow = performance.now.bind(performance);
    vi.spyOn(performance, 'now').mockImplementation(
      () => realPerformanceNow() + injectedDelay,
    );

    let reads = 0;
    installGeneratedAudio(transmittedBits, symbolDuration, transmitStart, () => {
      reads++;
      if (reads === 200) injectedDelay = 35;
    });

    const onBitsReady = vi.fn<(bits: Uint8Array) => void>();
    const receiver = new AcousticReceiver({
      freq0: FSK_FREQ_0,
      freq1: FSK_FREQ_1,
      symbolDuration,
      fftSize: FFT_SIZE,
      onPreamble: vi.fn(),
      onBitsReady,
      onError: vi.fn(),
    });

    await receiver.start();
    vi.advanceTimersByTime(
      (transmitStart + transmittedBits.length * symbolDuration + 2) * 1000,
    );

    expect(onBitsReady).toHaveBeenCalledTimes(1);
    const result = parseFrame(onBitsReady.mock.calls[0][0]);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.payload).toEqual(payloadBytes);
    receiver.stop();
  });

  it('abandons a frame explicitly when a timer gap skips a whole symbol', async () => {
    vi.useFakeTimers();
    const symbolDuration = 0.08;
    const payloadBytes = encodeText('timer jitter test payload '.repeat(2));
    const transmittedBits = buildFrame(payloadBytes);
    const transmitStart = 0.2;
    let injectedDelay = 0;
    const realPerformanceNow = performance.now.bind(performance);
    vi.spyOn(performance, 'now').mockImplementation(
      () => realPerformanceNow() + injectedDelay,
    );
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    let reads = 0;
    installGeneratedAudio(transmittedBits, symbolDuration, transmitStart, () => {
      reads++;
      if (reads === 200) injectedDelay = 55;
    });

    const onBitsReady = vi.fn<(bits: Uint8Array) => void>();
    const receiver = new AcousticReceiver({
      freq0: FSK_FREQ_0,
      freq1: FSK_FREQ_1,
      symbolDuration,
      fftSize: FFT_SIZE,
      onPreamble: vi.fn(),
      onBitsReady,
      onError: vi.fn(),
    });

    await receiver.start();
    vi.advanceTimersByTime(
      (transmitStart + transmittedBits.length * symbolDuration + 2) * 1000,
    );

    expect(onBitsReady).toHaveBeenCalledTimes(1);
    expect(parseFrame(onBitsReady.mock.calls[0][0]).ok).toBe(false);
    expect(warning).toHaveBeenCalledWith(
      expect.stringContaining('Frame abandoned: skipped 2 FFT slots'),
    );
    receiver.stop();
  });
});
