import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { findImportable, importCaves } from "main/util/import-itch";

function makeDb(path: string, extraColumn = "") {
  const db = new DatabaseSync(path);
  db.exec(`pragma journal_mode = wal;
    create table install_locations (id text primary key, path text);
    create table games (id integer primary key, title text, user_id integer${extraColumn});
    create table users (id integer primary key, username text);
    create table uploads (id integer primary key, filename text);
    create table builds (id integer primary key, version integer);
    create table caves (id text primary key, game_id integer, upload_id integer,
      build_id integer, seconds_run integer, install_location_id text,
      install_folder_name text, custom_install_folder text);`);
  return db;
}

test("imports what's on disk and not known yet, without touching the source", () => {
  const dir = mkdtempSync(join(tmpdir(), "import-itch-"));
  try {
    const apps = join(dir, "apps");
    mkdirSync(join(apps, "one"), { recursive: true });
    mkdirSync(join(apps, "two"));
    const theirPath = join(dir, "theirs.db");
    const ourPath = join(dir, "ours.db");
    // a column we don't have: their app may be newer
    const theirs = makeDb(theirPath, ", added_later text");
    const ours = makeDb(ourPath);
    theirs.exec(`insert into games values (1, 'One', 7, 'x'), (2, 'Two', 0, null), (3, 'Gone', 0, null);
      insert into users values (7, 'ana');
      insert into uploads values (11, 'one.zip'), (12, 'two.zip');`);
    theirs
      .prepare("insert into install_locations values ('appdata', ?)")
      .run(apps);
    theirs.exec(`insert into caves values
      ('a', 1, 11, 0, 60, 'appdata', 'one', ''),
      ('b', 2, 12, 0, 0, 'appdata', 'two', ''),
      ('c', 3, 13, 0, 0, 'appdata', 'gone', '');`);
    ours
      .prepare("insert into install_locations values ('ours', ?)")
      .run(apps.toUpperCase());
    ours.exec("insert into caves values ('z', 2, 12, 0, 5, 'ours', 'two', '')");

    const found = findImportable(theirPath, ourPath);
    assert.deepEqual(
      found.map((c) => c.row.id),
      ["a"]
    );

    assert.throws(() => importCaves(theirPath, ourPath, found, new Map()));
    assert.equal(ours.prepare("select * from games").all().length, 0);

    importCaves(theirPath, ourPath, found, new Map([[apps, "ours"]]));
    const cave = ours.prepare("select * from caves where id = 'a'").get()!;
    assert.equal(cave.install_location_id, "ours");
    assert.equal(cave.seconds_run, 60);
    assert.equal(ours.prepare("select title from games").get()!.title, "One");
    assert.equal(ours.prepare("select * from users").all().length, 1);
    assert.equal(ours.prepare("select * from uploads").all().length, 1);
    assert.deepEqual(findImportable(theirPath, ourPath), []);
    assert.equal(theirs.prepare("select * from caves").all().length, 3);
    theirs.close();
    ours.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("nothing to import without the other app", () => {
  assert.deepEqual(findImportable(join(tmpdir(), "nope.db"), "unused"), []);
});
