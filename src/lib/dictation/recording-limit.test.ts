import { describe, expect, it } from 'vitest';

import { AUDIO_BITS_PER_SECOND, MAX_RECORDING_MS, MAX_UPLOAD_BYTES } from './config';
import { recordingLimitMs } from './recording-limit';

describe('recordingLimitMs', () => {
  it('at the requested bitrate the time cap is what stops it', () => {
    expect(recordingLimitMs(AUDIO_BITS_PER_SECOND)).toBe(MAX_RECORDING_MS);
  });

  it('a browser that records faster stops before the upload limit', () => {
    const limit = recordingLimitMs(192_000);
    expect(limit).toBeLessThan(MAX_RECORDING_MS);
    expect((192_000 / 8) * (limit / 1000)).toBeLessThan(MAX_UPLOAD_BYTES);
  });

  it('an unusable bitrate leaves the time cap', () => {
    for (const bits of [undefined, 0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(recordingLimitMs(bits)).toBe(MAX_RECORDING_MS);
    }
  });
});
