import { describe, expect, it } from 'vitest';
import * as emotionQueries from './emotions';
import { createEntry } from './entries';
import * as tagQueries from './tags';

// Tags and emotions are kept as two parallel modules rather than one generic
// one (their tables differ by the emotion's emoji). This test is what keeps the
// copies from drifting: the same steps must give the same results on both.

const modules = [
  {
    kind: 'tag',
    getOrCreate: tagQueries.getOrCreateTag,
    listByUsage: tagQueries.listTagsByUsage,
    suggest: tagQueries.suggestTags,
    listAll: tagQueries.listAllTags,
    byNames: tagQueries.getTagsByNames,
    update: (id: string, name: string) =>
      tagQueries.updateTag({ id, name, display_name: name, color: '#123456' }),
    remove: tagQueries.deleteTag,
    Conflict: tagQueries.TagNameConflictError,
    attach: (id: string, entry_date: string) => createEntry({ entry_date, tag_ids: [id] }),
  },
  {
    kind: 'emotion',
    getOrCreate: emotionQueries.getOrCreateEmotion,
    listByUsage: emotionQueries.listEmotionsByUsage,
    suggest: emotionQueries.suggestEmotions,
    listAll: emotionQueries.listAllEmotions,
    byNames: emotionQueries.getEmotionsByNames,
    update: (id: string, name: string) =>
      emotionQueries.updateEmotion({ id, name, display_name: name, color: '#123456', emoji: null }),
    remove: emotionQueries.deleteEmotion,
    Conflict: emotionQueries.EmotionNameConflictError,
    attach: (id: string, entry_date: string) => createEntry({ entry_date, emotion_ids: [id] }),
  },
];

describe.each(modules)('$kind queries', (m) => {
  const day = m.kind === 'tag' ? '2026-05' : '2026-06';

  it('normalise names and reuse an existing row', () => {
    const a = m.getOrCreate('  Éjszakai Séta ');
    expect(a).toMatchObject({ name: 'éjszakai séta', display_name: 'Éjszakai Séta' });
    expect(m.getOrCreate('ÉJSZAKAI SÉTA').id).toBe(a.id);
    expect(() => m.getOrCreate('   ')).toThrow();
  });

  it('order by live usage, then name, and search without accents', () => {
    const rare = m.getOrCreate('Alma');
    const common = m.getOrCreate('Zene');
    m.attach(common.id, `${day}-01`);
    m.attach(common.id, `${day}-02`);
    m.attach(rare.id, `${day}-03`);
    const popular = m.listByUsage().map((r) => r.name);
    expect(popular.indexOf('zene')).toBeLessThan(popular.indexOf('alma'));
    expect(m.suggest('seta').map((r) => r.name)).toContain('éjszakai séta');
    const all = m.listAll().map((r) => r.name);
    expect(all).toEqual([...all].sort());
    expect(m.byNames(['Zene', ' alma ']).map((r) => r.name).sort()).toEqual(['alma', 'zene']);
  });

  it('refuse a rename onto another name, and delete', () => {
    const zene = m.getOrCreate('Zene');
    expect(() => m.update(zene.id, 'Alma')).toThrow(m.Conflict);
    m.remove(zene.id);
    expect(m.byNames(['zene'])).toEqual([]);
  });
});
