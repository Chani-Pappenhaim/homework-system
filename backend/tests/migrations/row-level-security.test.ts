import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const MIGRATIONS_DIR = path.resolve(__dirname, '../../prisma/migrations');
const RLS_BASELINE = '20261112120000_enable_row_level_security';

function migrationFolders(): string[] {
  return fs
    .readdirSync(MIGRATIONS_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}

function readSql(folder: string): string {
  return fs.readFileSync(path.join(MIGRATIONS_DIR, folder, 'migration.sql'), 'utf8');
}

describe('row-level security migrations', () => {
  it('keeps the baseline migration that locks every public table', () => {
    expect(migrationFolders()).toContain(RLS_BASELINE);
    expect(readSql(RLS_BASELINE)).toMatch(/ENABLE ROW LEVEL SECURITY/);
  });

  it('enables RLS on every table created after the baseline', () => {
    const folders = migrationFolders();
    const later = folders.filter((folder) => folder > RLS_BASELINE);
    const missing: string[] = [];

    for (const folder of later) {
      const created = [...readSql(folder).matchAll(/CREATE TABLE\s+(?:IF NOT EXISTS\s+)?(?:"public"\.)?"([^"]+)"/gi)].map(
        (match) => match[1],
      );
      const laterSql = folders
        .filter((candidate) => candidate >= folder)
        .map(readSql)
        .join('\n');

      for (const table of created) {
        const enabled = new RegExp(
          `ALTER TABLE\s+(?:"public"\.)?"${table}"\s+ENABLE ROW LEVEL SECURITY`,
          'i',
        ).test(laterSql);
        if (!enabled) missing.push(`${table} (created in ${folder})`);
      }
    }

    expect(missing, 'add ALTER TABLE "<name>" ENABLE ROW LEVEL SECURITY to the migration').toEqual([]);
  });
});
