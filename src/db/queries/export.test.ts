import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/db/client';
import { profileVersions } from '@/db/schema';
import { getProfileVersionsForExport } from './export';

beforeEach(() => {
  db.delete(profileVersions).run();
});

describe('getProfileVersionsForExport', () => {
  it('returns every version oldest first, with qa as an array', () => {
    const qa2 = [{ position: 0, question: 'q', answer: 'a' }];
    // Inserted newest first: the order must come from version_number.
    db.insert(profileVersions)
      .values([
        { id: 'v2', version_number: 2, bio: 'two', qa: JSON.stringify(qa2), created_at: 2, updated_at: 3, locked_at: null },
        { id: 'v1', version_number: 1, bio: 'one', qa: '[]', created_at: 1, updated_at: 1, locked_at: 1 },
      ])
      .run();

    const exported = getProfileVersionsForExport();
    expect(exported.map((v) => v.version_number)).toEqual([1, 2]);
    expect(exported[0]).toMatchObject({ id: 'v1', bio: 'one', qa: [], locked_at: 1 });
    expect(exported[1]).toMatchObject({ id: 'v2', bio: 'two', qa: qa2, locked_at: null });
  });
});
