import { spawn } from "child_process";
import { copyFile, open } from "fs/promises";
import { join } from "path";
import { ExternalInstallError } from "main/external/errors";

const SUPPORTED_NAME = /\.(zip|7z|rar|tar|tar\.(gz|bz2|xz)|tgz|tbz2|txz|exe)$/i;

export function hasSupportedExtension(name: string): boolean {
  return SUPPORTED_NAME.test(name);
}

/** A name chosen by a website, reduced to something safe to create */
export function safeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  const clean = base.replace(/[<>:"|?*\x00-\x1f]/g, "_").replace(/[. ]+$/, "");
  return clean || "download";
}

const MAGICS: [string, "archive" | "exe"][] = [
  ["504b0304", "archive"], // zip
  ["377abcaf271c", "archive"], // 7z
  ["526172211a07", "archive"], // rar
  ["1f8b", "archive"], // gzip
  ["425a68", "archive"], // bzip2
  ["fd377a585a00", "archive"], // xz
  ["4d5a", "exe"],
];

/** Many external links are webpages, so go by contents and not by name */
export function sniffKind(head: Buffer): "archive" | "exe" | null {
  if (head.toString("latin1", 257, 262) === "ustar") {
    return "archive";
  }
  const hex = head.toString("hex");
  return MAGICS.find(([magic]) => hex.startsWith(magic))?.[1] ?? null;
}

export async function unpack(
  file: string,
  name: string,
  dest: string,
  signal: AbortSignal
): Promise<void> {
  const head = Buffer.alloc(512);
  const handle = await open(file);
  try {
    await handle.read(head, 0, head.length, 0);
  } finally {
    await handle.close();
  }

  const kind = sniffKind(head);
  if (!kind) {
    throw new ExternalInstallError("external_install.not_a_game");
  }
  if (kind === "exe") {
    await copyFile(file, join(dest, safeFileName(name)));
    return;
  }

  // Windows ships bsdtar, which reads zip, 7z and rar as well and refuses
  // entries that would land outside of the destination
  const tar =
    process.platform === "win32"
      ? join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe")
      : "tar";
  await new Promise<void>((resolve, reject) => {
    const child = spawn(tar, ["-xf", file, "-C", dest], {
      signal,
      windowsHide: true,
      stdio: ["ignore", "ignore", "pipe"],
    });
    let stderr = "";
    child.stderr.on("data", (data) => {
      stderr = (stderr + data).slice(-2000);
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(
          new ExternalInstallError("external_install.unpack_failed", {
            detail: stderr.trim().slice(0, 300),
          })
        );
      }
    });
  });
}
