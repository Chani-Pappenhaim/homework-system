import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const sent = new Map<string, string>();
const queueAdd = vi.fn();
const findDue = vi.fn();

vi.mock('../../src/config/prisma', () => ({ prisma: {} }));
vi.mock('../../src/infrastructure/redis/connection', () => ({
  sharedConnection: {
    get: vi.fn(async (k: string) => sent.get(k) ?? null),
    setex: vi.fn(async (k: string, _ttl: number, v: string) => { sent.set(k, v); }),
  },
}));
vi.mock('../../src/infrastructure/queues/queues', () => ({ emailQueue: { add: (...a: unknown[]) => queueAdd(...a) } }));
vi.mock('../../src/services/deadline-report.service', () => ({
  findRecentlyDueAssignments: (...a: unknown[]) => findDue(...a),
  buildDeadlineReportRows: vi.fn(async () => []),
}));

import { runDeadlineCheck } from '../../src/workers/deadline-check';

const assignment = (id: string) => ({
  id, title: `T${id}`, deadline: new Date('2026-01-14T20:00:00Z'), lesson: { course: { name: 'C' } },
});

// Mirrors the real query: only deadlines before today's Israel midnight qualify.
function fakeDb(deadline: Date, id: string) {
  findDue.mockImplementation(async (now: Date) => {
    const midnight = new Date(`${now.toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' })}T00:00:00+02:00`);
    return deadline < midnight ? [{ ...assignment(id), deadline }] : [];
  });
}

describe('runDeadlineCheck', () => {
  beforeEach(() => { vi.useFakeTimers(); sent.clear(); queueAdd.mockReset(); findDue.mockReset(); });
  afterEach(() => vi.useRealTimers());

  it('does not report on the due date itself, only from the next Israel day', async () => {
    fakeDb(new Date('2026-01-14T20:00:00Z'), 'a1'); // 22:00 on 14 Jan in Israel
    vi.setSystemTime(new Date('2026-01-14T21:30:00Z')); // 23:30 on 14 Jan, after the deadline
    await runDeadlineCheck();
    expect(queueAdd).not.toHaveBeenCalled();

    vi.setSystemTime(new Date('2026-01-14T22:05:00Z')); // 00:05 on 15 Jan
    await runDeadlineCheck();
    expect(queueAdd).toHaveBeenCalledTimes(1);
    expect(queueAdd.mock.calls[0][0]).toBe('deadline-report');
  });

  it('sends each report once across repeated runs', async () => {
    fakeDb(new Date('2026-01-14T20:00:00Z'), 'a2');
    vi.setSystemTime(new Date('2026-01-15T08:00:00Z'));
    await runDeadlineCheck();
    vi.setSystemTime(new Date('2026-01-15T09:00:00Z'));
    await runDeadlineCheck();
    vi.setSystemTime(new Date('2026-01-16T09:00:00Z'));
    await runDeadlineCheck();
    expect(queueAdd).toHaveBeenCalledTimes(1);
  });
});
