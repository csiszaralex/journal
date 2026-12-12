// Where the comparison keeps its files. stt-samples/ is gitignored (see run.ts).

import { join } from 'node:path';

export const SAMPLES_DIR = 'stt-samples';
export const RESULTS_DIR = join(SAMPLES_DIR, 'results');

/** One variant's transcript of one recording, e.g. `01.elevenlabs+claude.txt`. */
export function transcriptPath(sample: string, variant: string): string {
  return join(RESULTS_DIR, `${sample}.${variant}.txt`);
}

/** The text Alex actually said, written by him: `<sample>.ref.txt` beside the recording. */
export function referencePath(sample: string): string {
  return join(SAMPLES_DIR, `${sample}.ref.txt`);
}
