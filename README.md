<p align="center"><img src="docs/icon.png" width="128" alt=""></p>

<h1 align="center">Kitchen</h1>

<p align="center">
An unofficial fork of the <a href="https://github.com/itchio/itch">itch.io desktop app</a><br>
that finds every game and installs the ones hosted elsewhere.
</p>

<p align="center"><a href="README.es.md">Leer en español</a></p>

> **Kitchen is not made, endorsed or supported by itch.io.** Please don't report
> its bugs to them: [open an issue here](https://github.com/albertuxo085/kitchen/issues)
> instead. If you don't need the extras below, use
> [the official app](https://itch.io/app).

## What it adds

- **External downloads.** Some developers host their files on Google Drive,
  Mega, MediaFire and similar sites, which the official app can't install.
  Kitchen installs them into your library like any other game.
- **A store search.** It covers all of itch.io instead of just your library,
  with filters for Windows, free and adult games. You can also paste a link to
  a game.
- **Your itch games.** If you have the official app, Kitchen offers to use the
  games you already installed with it, without copying or downloading them again.
  Both apps share the files, so uninstalling a game in one removes it from both.

Everything else works as in the official app, and both can be installed side
by side.

## How external downloads work

Pick the external file in the usual install dialog. Then:

- **Single files on Mega** are downloaded directly and their integrity is
  checked.
- **Any other site** opens in a window of its own, where *you* press the
  download button. Kitchen picks up the file from there, unpacks it and adds the
  game to your library. It doesn't get around captchas, waiting times or quotas.

| Host | Status |
| --- | --- |
| Google Drive | Tested with a real game, from download to launch |
| Mega, MediaFire, Gofile | The page opens in the app; full installs not tested yet |
| Others | Should work if the page offers a regular download |

Good to know:

- Only free games are supported.
- itch.io has no control over files hosted elsewhere. Install them only if you
  trust the developer.
- These games don't update by themselves: install the new version when it's out.

## Install

Windows 10 or 11, 64-bit. Get the installer from
[Releases](https://github.com/albertuxo085/kitchen/releases). It needs no
administrator rights. It isn't signed, so Windows may show a warning.

The installer offers 35 languages, and the app starts in the one you pick; you can
change it later in Preferences. Whatever isn't translated yet appears in English.

Kitchen doesn't update itself. To update, run the newer installer; your games and
your session are kept.

Known limitations:

- After logging in on the browser, itch.io may try to open the official app
  instead. If so, copy the code shown on the page into Kitchen.
- Steam shortcuts only work in "direct" mode.
- The code still supports Linux and macOS, but only Windows has been tested.

## Build it yourself

You need Node.js 24 and, for the installer, Git Bash on Windows.

```bash
npm install
npm start            # development version
npm run ts-check     # types
npm test             # unit tests
node release/windows-installer/build.mjs
```

The installer ends up in `artifacts/installer`. The app's architecture is
described in [the original README](https://github.com/itchio/itch#app-architecture).
What this fork adds is mostly in:

- `src/main/external/` and `src/main/reactors/tasks/install-external.ts`
- `src/main/net/search-games.ts` and `src/renderer/pages/SearchPage/`
- `release/windows-installer/`

## Credits and license

Kitchen is built on the work of the itch.io team and the contributors to
[itch](https://github.com/itchio/itch) and
[butler](https://github.com/itchio/butler), the tool that installs and launches
the games. If you like it, support the developers whose games you play.

[MIT License](LICENSE). "itch.io" and its logo belong to itch corp.
