import { describe, it, expect } from 'vitest';
import { compareNames, sortByName, sortCourses } from '@/lib/sort';
import { parseEmailList } from '@/lib/emails';

describe('sortByName', () => {
  it('orders Hebrew names alphabetically', () => {
    const names = ['תנ"ך', 'אמונה', 'גמרא', 'בראשית'].map((name) => ({ name }));
    expect(sortByName(names, (n) => n.name).map((n) => n.name)).toEqual(['אמונה', 'בראשית', 'גמרא', 'תנ"ך']);
  });

  it('orders digit runs as numbers, so 2 comes before 10', () => {
    expect(sortByName(['קורס 10', 'קורס 2', 'קורס 1'], (s) => s)).toEqual(['קורס 1', 'קורס 2', 'קורס 10']);
  });

  it('ignores letter case and does not change the input', () => {
    const input = ['b', 'A', 'c'];
    expect(sortByName(input, (s) => s)).toEqual(['A', 'b', 'c']);
    expect(input).toEqual(['b', 'A', 'c']);
  });

  it('treats a missing name as empty and sorts it first', () => {
    expect(sortByName([{ n: 'ב' }, { n: null }, { n: 'א' }], (x) => x.n).map((x) => x.n)).toEqual([null, 'א', 'ב']);
    expect(compareNames(undefined, '')).toBe(0);
  });
});

describe('sortCourses', () => {
  it('orders by name, then by group for courses sharing a name', () => {
    const courses = [
      { name: 'חשבון', groupName: 'ב' },
      { name: 'אנגלית', groupName: 'ג' },
      { name: 'חשבון', groupName: 'א' },
    ];
    expect(sortCourses(courses).map((c) => `${c.name}/${c.groupName}`)).toEqual(['אנגלית/ג', 'חשבון/א', 'חשבון/ב']);
  });
});

describe('parseEmailList', () => {
  it('splits on lines, commas and semicolons and keeps only addresses', () => {
    expect(parseEmailList('a@x.com, b@x.com;c@x.com\r\nnot-an-email\n\n d@x.org ')).toEqual(['a@x.com', 'b@x.com', 'c@x.com', 'd@x.org']);
  });

  it('returns nothing for text without addresses', () => {
    expect(parseEmailList('שם\nטלפון')).toEqual([]);
  });
});
