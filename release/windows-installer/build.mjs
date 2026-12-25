//@ts-check

// Builds the app and a single-file, per-user Windows installer for it:
//
//   node release/windows-installer/build.mjs
//
// Run it from Git Bash, since the release scripts rely on cp, mv and rm. It
// needs nothing else besides `npm install`: the C# compiler and tar come with
// Windows. Pass --skip-app to reuse artifacts/windows-amd64.

import { execFileSync } from "child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
} from "fs";
import { join, resolve } from "path";

const windir = process.env.WINDIR || "C:\\Windows";
const csc = join(windir, "Microsoft.NET/Framework64/v4.0.30319/csc.exe");
const tar = join(windir, "System32/tar.exe");

const { version } = JSON.parse(readFileSync("package.json", "utf-8"));
const source = "release/windows-installer";
const app = resolve("artifacts/windows-amd64");
const out = resolve("artifacts/installer");

// The release scripts take the version from the tag that is being built
const env = {
  ...process.env,
  GITHUB_REF_TYPE: "tag",
  GITHUB_REF_NAME: `v${version}`,
};

/**
 * @param {string} target
 * @param {string[]} extra
 */
function compile(target, extra) {
  execFileSync(
    csc,
    [
      "/nologo",
      "/target:winexe",
      "/platform:x64",
      "/optimize+",
      "/codepage:65001",
      `/out:${target}`,
      `/win32icon:${resolve("release/images/kitchen-icons/itch.ico")}`,
      `/win32manifest:${resolve(source, "installer.manifest")}`,
      "/r:System.IO.Compression.dll",
      "/r:System.IO.Compression.FileSystem.dll",
      "/r:System.Windows.Forms.dll",
      "/r:System.Drawing.dll",
      `/resource:${resolve(source, "strings.ini")},strings.ini`,
      ...extra,
      resolve(source, "Installer.cs"),
    ],
    { stdio: "inherit" }
  );
}

if (!process.argv.includes("--skip-app")) {
  for (const script of ["release/build.js", "release/package.js"]) {
    execFileSync(
      process.execPath,
      [script, "--os", "windows", "--arch", "amd64"],
      { stdio: "inherit", env }
    );
  }
}
if (!existsSync(join(app, "kitchen.exe"))) {
  throw new Error(`No packaged app in ${app}`);
}

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

compile(join(app, "uninstall.exe"), ["/define:UNINSTALLER"]);
copyFileSync("LICENSE", join(app, "LICENSE-itch.txt"));

const payload = join(out, "payload.zip");
execFileSync(tar, ["-a", "-c", "-f", payload, "-C", app, "."], {
  stdio: "inherit",
});

const installer = join(out, `Kitchen-Setup-${version}.exe`);
compile(installer, [`/resource:${payload},payload.zip`]);
rmSync(payload);

const megabytes = Math.round(statSync(installer).size / 1024 / 1024);
console.log(`${installer} (${megabytes} MB)`);
