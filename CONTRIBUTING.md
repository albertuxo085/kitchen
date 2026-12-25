# Contributing to Kitchen

Issues and pull requests are welcome, in English or Spanish.

- **Bugs:** say which version you use, what you did and what happened. For an
  external download, include the link to the game and the site hosting it.
  Issues are public: remove personal information from logs, such as your user
  name in file paths.
- **Bugs that also happen in the official app** belong in
  [itchio/itch](https://github.com/itchio/itch/issues).
- **Translations:** the app's texts are in `src/static/locales/` and the
  installer's in `release/windows-installer/strings.ini`. Those for the search,
  external downloads and the installer were machine-translated, so corrections by
  native speakers are especially welcome.
- **Code:** run `npm run ts-check` and `npm test` before opening a pull request.
  Formatting is applied automatically when you commit.

Kitchen won't bypass captchas, waiting times, download quotas or payments, so
please don't propose that.
