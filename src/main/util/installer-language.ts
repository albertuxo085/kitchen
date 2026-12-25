import { app } from "electron";
import { readFileSync } from "fs";
import { dirname, join } from "path";

/** The language picked in the Windows installer, if that's how we got here */
export function installerLanguage(): string | undefined {
  if (!app.isPackaged) {
    return undefined;
  }
  try {
    const file = join(dirname(process.execPath), "language.txt");
    return readFileSync(file, "utf8").trim() || undefined;
  } catch {
    return undefined;
  }
}
