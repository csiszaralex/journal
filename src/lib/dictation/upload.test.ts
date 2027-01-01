import { describe, expect, it } from 'vitest';

import { RECORDING_EXTENSIONS, recordingExtension } from '@/lib/recordings/config';
import { MAX_RECORDING_MS, MAX_UPLOAD_BYTES } from './config';
import { UPLOAD_LIMITS, uploadRefusal } from './upload';

describe('uploadRefusal', () => {
  it('refuses a file longer than MAX_RECORDING_MS', () => {
    expect(uploadRefusal({ name: 'a.m4a', size: 1000 }, 600_001)).toBe('too-long');
  });

  it('accepts one exactly MAX_RECORDING_MS long', () => {
    expect(uploadRefusal({ name: 'a.m4a', size: 1000 }, MAX_RECORDING_MS)).toBeNull();
  });

  it('skips the length check when the duration is unknown', () => {
    expect(uploadRefusal({ name: 'a.m4a', size: 1000 }, null)).toBeNull();
  });

  it('refuses a file over MAX_UPLOAD_BYTES', () => {
    expect(uploadRefusal({ name: 'a.m4a', size: 10 * 1024 * 1024 + 1 }, null)).toBe('too-large');
    expect(uploadRefusal({ name: 'a.m4a', size: MAX_UPLOAD_BYTES }, null)).toBeNull();
  });

  it('refuses an extension outside RECORDING_EXTENSIONS', () => {
    expect(uploadRefusal({ name: 'a.txt', size: 1000 }, null)).toBe('bad-type');
    expect(uploadRefusal({ name: 'm4a', size: 1000 }, null)).toBe('bad-type');
    expect(uploadRefusal({ name: 'a.m4a.', size: 1000 }, null)).toBe('bad-type');
  });

  it('reads the extension case-insensitively', () => {
    expect(uploadRefusal({ name: 'A.M4A', size: 1000 }, null)).toBeNull();
  });
});

describe('recordingExtension', () => {
  it('is the lower-cased extension', () => {
    expect(recordingExtension('Voice Memo.M4A')).toBe('m4a');
  });

  it('is null for a name without an accepted one', () => {
    expect(recordingExtension('notes.txt')).toBeNull();
  });
});

describe('UPLOAD_LIMITS', () => {
  it('is derived from the config', () => {
    expect(UPLOAD_LIMITS).toEqual({ minutes: 10, megabytes: 10, extensions: RECORDING_EXTENSIONS.join(', ') });
  });
});
