import { expect, it, vi } from 'vitest';
import { listAuditLogs, logAudit } from './audit';

it('lists the later of two same-millisecond events first', () => {
  vi.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000);
  for (let i = 0; i < 20; i++) logAudit('entry.update', { n: i });
  vi.restoreAllMocks();
  const order = listAuditLogs({ page: 1, limit: 20 }).items.map((r) => JSON.parse(r.metadata ?? '{}').n);
  expect(order).toEqual([...Array(20).keys()].reverse());
});
