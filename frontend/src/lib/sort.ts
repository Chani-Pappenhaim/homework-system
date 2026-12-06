import { groupDisplayName } from './utils';

/** Hebrew-aware, case-insensitive collation where digit runs compare as numbers ("קורס 2" before "קורס 10"). */
const collator = new Intl.Collator('he', { numeric: true, sensitivity: 'base' });

export function compareNames(a: string | null | undefined, b: string | null | undefined): number {
  return collator.compare(a ?? '', b ?? '');
}

/** A sorted copy of `items`, ordered by the text `key` returns; ties keep their original order. */
export function sortByName<T>(items: readonly T[], key: (item: T) => string | null | undefined): T[] {
  return [...items].sort((a, b) => compareNames(key(a), key(b)));
}

/** Groups in the order every list and picker shows them: by the full name the teacher sees. */
export function sortGroups<T extends { name: string; seminar?: string | null; year?: string | null }>(groups: readonly T[]): T[] {
  return sortByName(groups, groupDisplayName);
}

/** Courses in the order every list and picker shows them: by name, then by the group they belong to. */
export function sortCourses<T extends { name: string; groupName?: string | null }>(courses: readonly T[]): T[] {
  return [...courses].sort((a, b) => compareNames(a.name, b.name) || compareNames(a.groupName, b.groupName));
}
