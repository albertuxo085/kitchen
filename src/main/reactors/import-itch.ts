import { actions } from "common/actions";
import { formatError } from "common/format/errors";
import { t, _ } from "common/format/t";
import { hookLogging } from "common/butlerd/utils";
import * as messages from "common/butlerd/messages";
import { Store } from "common/types";
import { Watcher } from "common/util/watcher";
import { mcall } from "main/butlerd/mcall";
import { mainLogger } from "main/logger";
import modals from "main/modals";
import { promisedModal } from "main/reactors/modals";
import {
  findImportable,
  importCaves,
  ImportableCave,
} from "main/util/import-itch";
import { butlerDbPath, officialAppDbPath } from "main/util/paths";
import { resolve } from "path";

const logger = mainLogger.child(__filename);

let ongoing = false;

async function performImport(caves: ImportableCave[]) {
  const { installLocations } = await mcall(messages.InstallLocationsList, {});
  const ids = new Map<string, string>();
  for (const path of new Set(caves.map((c) => c.locationPath))) {
    const same = (other: string) =>
      resolve(other).toLowerCase() === resolve(path).toLowerCase();
    let location = installLocations.find((l) => same(l.path))?.id;
    if (!location) {
      // the default location stays ours: new games shouldn't end up there
      const added = await mcall(
        messages.InstallLocationsAdd,
        { path },
        (convo) => hookLogging(convo, logger)
      );
      location = added.installLocation?.id;
    }
    if (!location) {
      throw new Error(`Could not add install location ${path}`);
    }
    ids.set(path, location);
  }
  importCaves(officialAppDbPath(), butlerDbPath(), caves, ids);
}

async function offerImport(store: Store, { asked }: { asked: boolean }) {
  if (ongoing) {
    return;
  }
  ongoing = true;
  try {
    const caves = findImportable(officialAppDbPath(), butlerDbPath());
    logger.info(`${caves.length} games to import from the official app`);
    if (caves.length === 0) {
      if (asked) {
        store.dispatch(
          actions.statusMessage({ message: ["itch_import.none"] })
        );
      }
    } else {
      const accepted = await promisedModal(
        store,
        modals.naked.make({
          wind: "root",
          title: ["itch_import.title"],
          message: ["itch_import.message", { count: caves.length }],
          detail: ["itch_import.detail"],
          buttons: [
            {
              label: ["itch_import.action"],
              icon: "plus",
              action: actions.modalResponse({}),
            },
            "cancel",
          ],
          widgetParams: null,
        })
      );
      if (accepted) {
        await performImport(caves);
        store.dispatch(actions.installLocationsChanged({}));
        store.dispatch(actions.newItemsImported({}));
        store.dispatch(
          actions.statusMessage({
            message: ["itch_import.success", { count: caves.length }],
          })
        );
      }
    }
    store.dispatch(actions.updatePreferences({ itchImportOffered: true }));
  } catch (e) {
    logger.error(`Could not import from the official app: ${e}`);
    if (asked) {
      store.dispatch(
        actions.openModal(
          modals.showError.make({
            wind: "root",
            title: _("prompt.show_error.generic_message"),
            message: t(store.getState().i18n, formatError(e)),
            widgetParams: { rawError: e, log: "", forceDetails: true },
            buttons: ["ok"],
          })
        )
      );
    }
  } finally {
    ongoing = false;
  }
}

export default function (watcher: Watcher) {
  watcher.on(actions.loginSucceeded, async (store, action) => {
    if (!store.getState().preferences.itchImportOffered) {
      await offerImport(store, { asked: false });
    }
  });

  watcher.on(actions.importFromItch, async (store, action) => {
    await offerImport(store, { asked: true });
  });
}
