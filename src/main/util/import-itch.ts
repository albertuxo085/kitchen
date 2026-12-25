import { existsSync } from "fs";
import { join, resolve } from "path";
import { DatabaseSync, SQLInputValue } from "node:sqlite";

// Brings in the games installed with the official app. butler's own scan of
// install folders skips the ones whose upload was since removed from itch.io,
// and doesn't know the time played, so this copies the records instead.

type Row = Record<string, SQLInputValue>;

export interface ImportableCave {
  row: Row;
  locationPath: string;
}

const samePath = (path: string) => resolve(path).toLowerCase();

function open<T>(path: string, readOnly: boolean, f: (db: DatabaseSync) => T) {
  const db = new DatabaseSync(path, { readOnly, timeout: 5000 });
  try {
    return f(db);
  } finally {
    db.close();
  }
}

function installedCaves(dbPath: string): ImportableCave[] {
  return open(dbPath, true, (db) => {
    const locations = new Map(
      (db.prepare("select id, path from install_locations").all() as Row[]).map(
        (l) => [l.id, String(l.path)]
      )
    );
    const caves: ImportableCave[] = [];
    for (const row of db.prepare("select * from caves").all() as Row[]) {
      const locationPath = locations.get(row.install_location_id);
      if (locationPath && row.game_id) {
        caves.push({ row, locationPath });
      }
    }
    return caves;
  });
}

function caveFolder({ row, locationPath }: ImportableCave): string {
  return row.custom_install_folder
    ? String(row.custom_install_folder)
    : join(locationPath, String(row.install_folder_name));
}

/** What's installed in their app, still on disk, and missing from ours */
export function findImportable(
  theirDb: string,
  ourDb: string
): ImportableCave[] {
  if (!existsSync(theirDb)) {
    return [];
  }
  const known = new Set(
    installedCaves(ourDb).map((cave) => samePath(caveFolder(cave)))
  );
  return installedCaves(theirDb).filter((cave) => {
    const folder = caveFolder(cave);
    return !known.has(samePath(folder)) && existsSync(folder);
  });
}

/**
 * `locationIds` maps the path of each install location to its id in our
 * database. All or nothing. Never writes to their database.
 */
export function importCaves(
  theirDb: string,
  ourDb: string,
  caves: ImportableCave[],
  locationIds: Map<string, string>
) {
  open(theirDb, true, (theirs) =>
    open(ourDb, false, (ours) => {
      const columnsOf = (table: string) =>
        new Set(
          (ours.prepare(`pragma table_info("${table}")`).all() as Row[]).map(
            (c) => String(c.name)
          )
        );
      const insert = (table: string, row: Row) => {
        const known = columnsOf(table);
        const columns = Object.keys(row).filter((c) => known.has(c));
        ours
          .prepare(
            `insert or ignore into "${table}" (${columns
              .map((c) => `"${c}"`)
              .join(", ")}) values (${columns.map(() => "?").join(", ")})`
          )
          .run(...columns.map((c) => row[c]));
      };
      const copy = (table: string, id: SQLInputValue): Row | undefined => {
        const row = id
          ? (theirs.prepare(`select * from "${table}" where id = ?`).get(id) as
              | Row
              | undefined)
          : undefined;
        if (row) {
          insert(table, row);
        }
        return row;
      };

      ours.exec("begin immediate");
      try {
        for (const { row, locationPath } of caves) {
          const locationId = locationIds.get(locationPath);
          if (!locationId) {
            throw new Error(`No install location for ${locationPath}`);
          }
          const game = copy("games", row.game_id);
          copy("users", game?.user_id ?? null);
          copy("uploads", row.upload_id);
          copy("builds", row.build_id);
          insert("caves", { ...row, install_location_id: locationId });
        }
        ours.exec("commit");
      } catch (e) {
        ours.exec("rollback");
        throw e;
      }
    })
  );
}
