// Scores every transcript run.ts wrote against the reference text Alex wrote
// for that recording (stt-samples/<sample>.ref.txt).
//
//   pnpm exec tsx scripts/stt-compare/score.ts
//
// Two error rates, both as edits needed per unit of the reference:
// - WER on words, after lowercasing and dropping punctuation, so a missing
//   comma does not count but a wrong suffix does (Hungarian packs much of the
//   meaning into suffixes, so one wrong ending is one wrong word);
// - CER on characters of the same normalised text, which shows how far off a
//   wrong word was.
// Punctuation is judged by reading the texts, not by a number.
//
// A reference may accept more than one spelling for a word Alex's voice
// cannot tell apart, written {cloudot|Claude-ot}: he says "Claude" the way
// "cloud" sounds, so without context (such as "AI" next to it) either is
// right. Each alternative must normalise to a single word.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { extname, parse } from 'node:path';
import { AUDIO_EXTENSIONS, PROVIDERS } from './providers';
import { referencePath, SAMPLES_DIR, transcriptPath } from './paths';

export function normalise(text: string): string {
  return text
    .toLocaleLowerCase('hu')
    // "Claude-ot" and "Claudeot" are the same word.
    .replace(/-/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * The reference's words, each as the set of spellings accepted for it; a word
 * without {…} accepts only itself.
 */
export function referenceWords(reference: string): Set<string>[] {
  return reference
    .split(/(\{[^}]*\})/)
    .flatMap((part) => {
      if (!part.startsWith('{')) return normalise(part).split(' ').filter(Boolean).map((w) => new Set([w]));
      const spellings = part.slice(1, -1).split('|').map(normalise);
      if (spellings.some((w) => w === '' || w.includes(' '))) throw new Error(`Each alternative must be one word: ${part}`);
      return [new Set(spellings)];
    });
}

/** Levenshtein distance between two sequences, `same` deciding a match. */
export function editDistance<A, B>(a: A[], b: B[], same: (x: A, y: B) => boolean): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (same(a[i - 1], b[j - 1]) ? 0 : 1));
    }
    prev = row;
  }
  return prev[b.length];
}

export function errorRates(reference: string, hypothesis: string) {
  const refWords = referenceWords(reference);
  const hypWords = normalise(hypothesis).split(' ').filter(Boolean);
  const edits = editDistance(refWords, hypWords, (r, h) => r.has(h));
  // CER needs one text: an alternative counts as whichever spelling the
  // hypothesis used, if it used one of them, otherwise the first.
  const used = new Set(hypWords);
  const ref = refWords.map((r) => [...r].find((w) => used.has(w)) ?? [...r][0]).join(' ');
  const hyp = hypWords.join(' ');
  const same = (x: string, y: string) => x === y;
  return {
    wer: edits / Math.max(1, refWords.length),
    cer: editDistance([...ref], [...hyp], same) / Math.max(1, ref.length),
    edits,
    words: refWords.length,
  };
}

function main() {
  const samples = readdirSync(SAMPLES_DIR)
    .filter((f) => AUDIO_EXTENSIONS.includes(extname(f).toLowerCase()))
    .map((f) => parse(f).name)
    .filter((s) => existsSync(referencePath(s)));
  if (samples.length === 0) throw new Error(`No reference texts yet (${SAMPLES_DIR}/<sample>.ref.txt)`);

  const variants = PROVIDERS.flatMap((p) => [p, `${p}+claude`]);
  const totals = Object.fromEntries(variants.map((v) => [v, { edits: 0, words: 0, cer: 0, n: 0 }]));

  console.log(`sample\t${variants.join('\t')}`);
  for (const sample of samples) {
    const reference = readFileSync(referencePath(sample), 'utf8');
    const cells = variants.map((v) => {
      const path = transcriptPath(sample, v);
      if (!existsSync(path)) return '-';
      const r = errorRates(reference, readFileSync(path, 'utf8'));
      const t = totals[v];
      t.edits += r.edits;
      t.words += r.words;
      t.cer += r.cer;
      t.n += 1;
      return `${(r.wer * 100).toFixed(1)}%`;
    });
    console.log(`${sample}\t${cells.join('\t')}`);
  }

  console.log('\nvariant\tWER (all words)\tCER (mean)\tsamples');
  for (const v of variants) {
    const t = totals[v];
    if (t.n === 0) continue;
    console.log(`${v}\t${((t.edits / t.words) * 100).toFixed(1)}%\t${((t.cer / t.n) * 100).toFixed(1)}%\t${t.n}`);
  }
}

if (process.argv[1]?.endsWith('score.ts')) main();
