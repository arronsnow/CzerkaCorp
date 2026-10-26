// Loads worker/migrations/0001_init.sql + worker/seed.dev.sql into in-memory SQLite.
// Run: node --test worker/test/   (needs node:sqlite, Node 22.5+)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

let DatabaseSync;
try {
  ({ DatabaseSync } = await import('node:sqlite'));
} catch {
  // Falls through to the skipped test below.
}

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const skip = DatabaseSync ? false : `node:sqlite unavailable in Node ${process.version} (needs 22.5+)`;

function freshDb({ seed = true } = {}) {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;'); // D1 default
  db.exec(read('../migrations/0001_init.sql'));
  if (seed) db.exec(read('../seed.dev.sql'));
  return db;
}

test('migration creates every table', { skip }, () => {
  const db = freshDb({ seed: false });
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all().map((r) => r.name);
  for (const t of ['members', 'sessions', 'characters', 'dossier_fields_privacy', 'applications', 'ops',
    'op_signups', 'notices', 'service_records', 'member_orders', 'audit_log']) {
    assert.ok(tables.includes(t), `missing table ${t}`);
  }
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM ops').get().n, 5, 'roster rows from content.js');
});

test('dev seed loads with foreign keys intact', { skip }, () => {
  const db = freshDb();
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM members').get().n, 5);
  assert.equal(db.prepare("SELECT COUNT(DISTINCT game) AS n FROM characters WHERE member_id = 3").get().n, 2);
  assert.equal(db.prepare("SELECT COUNT(DISTINCT audience) AS n FROM notices").get().n, 3);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM applications WHERE status = 'new'").get().n, 1);
});

test('duplicate character name is rejected', { skip }, () => {
  const db = freshDb();
  const insert = db.prepare("INSERT INTO characters (member_id, game, server, name) VALUES (?, 'swg', 'restoration', ?)");
  assert.throws(() => insert.run(3, 'Pell Arrano'), /UNIQUE/); // same member, same game
  assert.throws(() => insert.run(4, 'pell arrano'), /UNIQUE/); // another member, case-insensitive
});

test('second primary character is rejected', { skip }, () => {
  const db = freshDb();
  assert.throws(() => db.prepare("UPDATE characters SET is_primary = 1 WHERE id = 2").run(), /UNIQUE/);
});

test('invalid privacy visibility is rejected', { skip }, () => {
  const db = freshDb();
  const insert = db.prepare('INSERT INTO dossier_fields_privacy (member_id, field, visibility) VALUES (?, ?, ?)');
  assert.throws(() => insert.run(2, 'biography', 'secret'), /CHECK/);
  assert.throws(() => insert.run(2, 'shoe_size', 'public'), /CHECK/);
});

test('deleting a member cascades owned rows and detaches the rest', { skip }, () => {
  const db = freshDb();
  db.prepare('DELETE FROM members WHERE id = 1').run();
  const count = (sql) => db.prepare(sql).get().n;
  assert.equal(count('SELECT COUNT(*) AS n FROM characters WHERE member_id = 1'), 0);
  assert.equal(count('SELECT COUNT(*) AS n FROM op_signups WHERE member_id = 1'), 0);
  assert.equal(count('SELECT COUNT(*) AS n FROM notices WHERE author_member_id IS NULL'), 3);
  assert.equal(count("SELECT COUNT(*) AS n FROM members WHERE mentor_member_id IS NULL"), 2);
});
