import { describe, it, expect } from 'vitest';
import { automaticScore, completenessShare, computeSubmissionScore, daysLate, requiresBothParts } from '../../src/utils/grading';

const deadline = new Date('2026-10-20T23:59:00Z');
const at = (iso: string) => new Date(iso);

describe('daysLate', () => {
  it('is 0 for a submission on time', () => {
    expect(daysLate(false, at('2026-10-25T10:00:00Z'), deadline)).toBe(0);
  });

  it('counts a started day as a whole one', () => {
    expect(daysLate(true, at('2026-10-21T00:05:00Z'), deadline)).toBe(1);
    expect(daysLate(true, at('2026-10-21T23:59:00Z'), deadline)).toBe(1);
    expect(daysLate(true, at('2026-10-22T00:00:00Z'), deadline)).toBe(2);
  });

  it('is one day for a submission the teacher marked late without a passed deadline', () => {
    expect(daysLate(true, at('2026-10-19T10:00:00Z'), deadline)).toBe(1);
    expect(daysLate(true, at('2026-10-19T10:00:00Z'), null)).toBe(1);
  });
});

describe('computeSubmissionScore', () => {
  it('docks the penalty for each day late, up to the maximum', () => {
    expect(computeSubmissionScore(0)).toBe(100);
    expect(computeSubmissionScore(3)).toBe(94);
    expect(computeSubmissionScore(30)).toBe(80);
    expect(computeSubmissionScore(3, undefined, { perDay: 10, max: 10 })).toBe(90);
    expect(computeSubmissionScore(3, undefined, { perDay: 0, max: 20 })).toBe(100);
  });

  it('also docks unchecked checklist items, never below 0', () => {
    expect(computeSubmissionScore(1, [{ checked: false }, { checked: true }])).toBe(93);
    expect(computeSubmissionScore(50, [{ checked: false }], { perDay: 100, max: 100 })).toBe(0);
  });
});

describe('required submission parts', () => {
  const both = { allowGithub: true, allowFile: true, requireBoth: true };
  const repoOnly = { githubUrl: 'https://github.com/a/b', fileUrl: null };
  const policy = { perDay: 2, max: 20 };

  it('requires both parts only when the assignment allows both', () => {
    expect(requiresBothParts(both)).toBe(true);
    expect(requiresBothParts({ ...both, allowFile: false })).toBe(false);
    expect(requiresBothParts({ ...both, requireBoth: false })).toBe(false);
  });

  it('counts the share of the required parts handed in', () => {
    expect(completenessShare(both, repoOnly)).toBe(0.5);
    expect(completenessShare(both, { githubUrl: 'g', fileUrl: 'f' })).toBe(1);
    expect(completenessShare({ ...both, requireBoth: false }, repoOnly)).toBe(1);
  });

  it('scales the score by the share, after the late and checklist deductions', () => {
    expect(computeSubmissionScore(0, undefined, policy, 0.5)).toBe(50);
    expect(computeSubmissionScore(3, undefined, policy, 0.5)).toBe(47);
  });

  it('gives half of the full score for one of two required parts', () => {
    const submission = { ...repoOnly, isLate: false, submittedAt: new Date(), checklist: null };
    expect(automaticScore(both, submission, null, policy)).toBe(50);
    expect(automaticScore(both, { ...submission, fileUrl: 'f' }, null, policy)).toBe(100);
  });
});
