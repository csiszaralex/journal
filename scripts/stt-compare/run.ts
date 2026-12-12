// Which speech-to-text service understands Alex best: every recording in
// stt-samples/ goes to each service in providers.ts, and each transcript is
// also passed through Claude once, asked only to fix punctuation and words
// that were plainly misheard. score.ts then compares all of them with the
// reference text Alex writes.
//
//   pnpm exec tsx --env-file=.env.local scripts/stt-compare/run.ts [provider…]
//
// With provider ids (providers.ts) only those are asked; without, all of them.
//
// Spends real money (a few cents for five one-minute samples). A transcript
// already on disk is not requested again, so a rerun only fills the gaps.
//
// stt-samples/ is gitignored: the recordings and their transcripts are
// Alex's own voice and words and never go into a commit.

import Anthropic from '@anthropic-ai/sdk';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { extname, join, parse } from 'node:path';
import { z } from 'zod';
import { askStructured } from '@/lib/ai/ask';
import { askOptionsFor, QUESTIONS_MODEL } from '@/lib/ai/model-config';
import { AUDIO_EXTENSIONS, PROVIDERS, TRANSCRIBE, type ProviderId } from './providers';
import { RESULTS_DIR, SAMPLES_DIR, transcriptPath } from './paths';

const correction = {
  system: [
    'You receive the raw transcript of a Hungarian journal entry that its author dictated.',
    'Fix punctuation and capitalisation, and replace a word only where the transcript plainly misheard it',
    'and the intended word is clear from the context. Keep every other word exactly as it is:',
    'do not rephrase, shorten, add or translate anything. Return the whole text.',
  ].join(' '),
  maxTokens: 2048,
  output: z.object({ text: z.string() }),
};

async function main() {
  if (!existsSync(SAMPLES_DIR)) throw new Error(`Put the recordings in ${SAMPLES_DIR}/`);
  mkdirSync(RESULTS_DIR, { recursive: true });
  const samples = readdirSync(SAMPLES_DIR).filter((f) => AUDIO_EXTENSIONS.includes(extname(f).toLowerCase()));
  if (samples.length === 0) throw new Error(`No recordings in ${SAMPLES_DIR}/ (${AUDIO_EXTENSIONS.join(', ')})`);

  const asked = process.argv.slice(2);
  const unknown = asked.filter((p) => !PROVIDERS.includes(p as ProviderId));
  if (unknown.length > 0) throw new Error(`Unknown provider: ${unknown.join(', ')} (known: ${PROVIDERS.join(', ')})`);
  const providers = asked.length > 0 ? (asked as ProviderId[]) : PROVIDERS;

  const claude = new Anthropic();
  const timings: Record<string, number> = {};

  for (const file of samples) {
    const sample = parse(file).name;
    for (const provider of providers) {
      const raw = transcriptPath(sample, provider);
      if (!existsSync(raw)) {
        const started = Date.now();
        try {
          writeFileSync(raw, await TRANSCRIBE[provider](join(SAMPLES_DIR, file)));
          timings[`${sample}.${provider}`] = Date.now() - started;
          console.log(`${sample} ${provider}: ${Date.now() - started} ms`);
        } catch (err) {
          console.error(`${sample} ${provider}: ${err instanceof Error ? err.message : String(err)}`);
          continue;
        }
      }

      const fixed = transcriptPath(sample, `${provider}+claude`);
      if (existsSync(fixed)) continue;
      const request = { ...correction, user: readFileSync(raw, 'utf8') };
      const answer = await askStructured(claude, QUESTIONS_MODEL, request, askOptionsFor(request));
      if (!answer.ok) {
        console.error(`${sample} ${provider}+claude: ${answer.error}`);
        continue;
      }
      writeFileSync(fixed, answer.data.text);
      console.log(`${sample} ${provider}+claude: done`);
    }
  }

  // Wall-clock time per request, which the dictation button will make Alex wait.
  const timingsFile = join(RESULTS_DIR, 'timings.json');
  const previous = existsSync(timingsFile) ? (JSON.parse(readFileSync(timingsFile, 'utf8')) as Record<string, number>) : {};
  writeFileSync(timingsFile, JSON.stringify({ ...previous, ...timings }, null, 2));
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
