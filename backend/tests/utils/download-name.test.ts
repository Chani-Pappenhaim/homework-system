import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../src/config/prisma', () => ({
  prisma: { course: { findUnique: vi.fn() }, assignment: { findUnique: vi.fn() } },
}));

import { prisma } from '../../src/config/prisma';
import { assignmentLabel, courseLabel, dayRangeLabel, downloadFileName } from '../../src/utils/download-name';

const p = prisma as any;
const GROUP = { name: 'קבוצה א', seminar: 'סמינר', year: 'תשפ״ז' };

beforeEach(() => vi.clearAllMocks());

describe('downloadFileName', () => {
  it('joins the parts it has, skipping the empty ones', () => {
    expect(downloadFileName(['נוכחות', 'ריאקט', '', null, undefined, 'סמינר קבוצה א'], 'xlsx')).toBe('נוכחות ריאקט סמינר קבוצה א.xlsx');
  });

  it('turns characters Windows forbids in a file name into spaces', () => {
    expect(downloadFileName(['ציונים', 'C/C++: "בסיס"?'], 'xlsx')).toBe('ציונים C C++ בסיס.xlsx');
  });

  it('never returns a bare extension', () => {
    expect(downloadFileName(['', '  '], 'zip')).toBe('download.zip');
  });
});

describe('dayRangeLabel', () => {
  it('writes the days the way the page does', () => {
    expect(dayRangeLabel({ from: '2026-10-01', to: '2026-10-31' })).toBe('01.10.2026 עד 31.10.2026');
    expect(dayRangeLabel({ from: '2026-10-01' })).toBe('מ-01.10.2026');
    expect(dayRangeLabel({ to: '2026-10-31' })).toBe('עד 31.10.2026');
    expect(dayRangeLabel({})).toBe('');
  });
});

describe('courseLabel / assignmentLabel', () => {
  it('names the course with its group', async () => {
    p.course.findUnique.mockResolvedValue({ name: 'ריאקט', group: GROUP });
    expect(await courseLabel('c1')).toBe('ריאקט סמינר קבוצה א תשפ״ז');
  });

  it('names the assignment with its course and group', async () => {
    p.assignment.findUnique.mockResolvedValue({ title: 'תרגיל 1', lesson: { course: { name: 'ריאקט', group: GROUP } } });
    expect(await assignmentLabel('a1')).toBe('תרגיל 1 ריאקט סמינר קבוצה א תשפ״ז');
  });

  it('answers 404 for a course or assignment that is gone', async () => {
    p.course.findUnique.mockResolvedValue(null);
    p.assignment.findUnique.mockResolvedValue(null);
    await expect(courseLabel('x')).rejects.toMatchObject({ status: 404 });
    await expect(assignmentLabel('x')).rejects.toMatchObject({ status: 404 });
  });
});
