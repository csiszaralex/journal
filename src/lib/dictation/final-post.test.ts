import { describe, expect, it } from 'vitest';

import { RECORDING_FIELD_MAX_LENGTH } from '@/lib/recordings/config';
import { finalPostBody, recordingFieldLabel } from './final-post';

const ID = '7d4f2c1e-3b6a-4e8d-9f0a-1c2b3d4e5f60';
const base = { id: ID, journalDate: '2027-01-01', field: 'text', source: 'dictation' as const };

describe('finalPostBody', () => {
  it('names the recording with mode=final and the four fields', () => {
    const body = finalPostBody(base);
    expect(body.get('mode')).toBe('final');
    expect(body.get('recordingId')).toBe(ID);
    expect(body.get('journalDate')).toBe('2027-01-01');
    expect(body.get('field')).toBe('text');
    expect(body.get('source')).toBe('dictation');
  });

  it('has no file when none is given', () => {
    expect(finalPostBody(base).has('file')).toBe(false);
  });

  it('adds the file under its name when given', async () => {
    const blob = new Blob(['abc'], { type: 'audio/webm' });
    const file = finalPostBody({ ...base, source: 'upload', file: { blob, name: 'recording.webm' } }).get('file');
    expect(file).toBeInstanceOf(File);
    expect((file as File).name).toBe('recording.webm');
    expect(await (file as File).text()).toBe('abc');
  });

  it('passes the source through', () => {
    expect(finalPostBody({ ...base, source: 'upload' }).get('source')).toBe('upload');
  });
});

describe('recordingFieldLabel', () => {
  it('keeps a label within the limit as it is', () => {
    expect(recordingFieldLabel('How was your day?')).toBe('How was your day?');
  });

  it('cuts a longer label to RECORDING_FIELD_MAX_LENGTH', () => {
    expect(recordingFieldLabel('x'.repeat(RECORDING_FIELD_MAX_LENGTH + 5))).toBe('x'.repeat(RECORDING_FIELD_MAX_LENGTH));
  });
});
