import { randomUUID } from "crypto";
import { existsSync } from "fs";
import { mkdir, rename, rm } from "fs/promises";
import { join } from "path";
import { session } from "electron";
import { actions } from "common/actions";
import * as messages from "common/butlerd/messages";
import { hookLogging } from "common/butlerd/utils";
import { formatError } from "common/format/errors";
import { Cancelled } from "common/types";
import { partitionForUser } from "common/util/partition-for-user";
import { Watcher } from "common/util/watcher";
import { mcall } from "main/butlerd/mcall";
import { unpack } from "main/external/archive";
import { ExternalInstallError } from "main/external/errors";
import { parseGameUrl, resolveExternalLink } from "main/external/link";
import {
  downloadMegaFile,
  fetchMegaFile,
  parseMegaLink,
} from "main/external/mega";
import { downloadThroughWindow, ProgressWindow } from "main/external/windows";
import modals from "main/modals";
import asTask from "main/reactors/tasks/as-task";

/** uploads being installed, so that a second click doesn't start over */
const ongoing = new Set<number>();

function freeFolderName(location: string, slug: string): string {
  let name = slug;
  for (let i = 2; existsSync(join(location, name)); i++) {
    name = `${slug}-${i}`;
  }
  return name;
}

export default function (watcher: Watcher) {
  watcher.on(actions.installExternalUpload, async (store, action) => {
    const { game, upload, installLocationId } = action.payload;
    if (ongoing.has(upload.id)) {
      return;
    }
    ongoing.add(upload.id);

    await asTask({
      store,
      name: "install",
      gameId: game.id,
      caveId: null,
      work: async (ctx, logger) => {
        const profileId = store.getState().profile.profile?.id;
        const userId = store.getState().profile.profile?.user.id;
        const page = parseGameUrl(game.url);
        const { installLocations } = await mcall(
          messages.InstallLocationsList,
          {}
        );
        const location = installLocations.find(
          (il) => il.id === installLocationId
        );
        if (!page || !location) {
          throw new ExternalInstallError("external_install.no_link");
        }

        const abort = new AbortController();
        const { signal } = abort;
        let progress: ProgressWindow | undefined;
        const openProgress = () => {
          progress = new ProgressWindow(store, game.title, () => abort.abort());
        };
        const onProgress = (received: number, total: number) => {
          progress?.downloading(received, total);
          if (total > 0) {
            ctx.emitProgress({ progress: received / total });
          }
        };

        // on the same disk as the game, so the last step is a rename
        const staging = join(location.path, `.itch-external-${randomUUID()}`);
        const file = join(staging, "download");
        const content = join(staging, "content");

        const work = async () => {
          const ses = session.fromPartition(partitionForUser(String(userId)));
          const url = await resolveExternalLink(
            (u, init) => ses.fetch(u, init),
            page.base,
            upload.id
          );
          logger.info(`Upload ${upload.id} is hosted on ${url.hostname}`);
          await mkdir(content, { recursive: true });

          let name: string;
          const megaLink = parseMegaLink(url);
          if (megaLink) {
            openProgress();
            const megaFile = await fetchMegaFile(megaLink, signal);
            name = megaFile.name;
            await downloadMegaFile({
              link: megaLink,
              file: megaFile,
              dest: file,
              signal,
              onProgress,
            });
          } else {
            name = await downloadThroughWindow({
              store,
              url,
              gameTitle: game.title,
              dest: file,
              signal,
              onStart: openProgress,
              onProgress,
            });
          }
          logger.info(`Downloaded (${name}), unpacking`);

          progress?.unpacking();
          await unpack(file, name, content, signal);
          signal.throwIfAborted();

          const folder = freeFolderName(location.path, page.slug);
          const installed = join(location.path, folder);
          await rename(content, installed);
          try {
            await mcall(
              messages.InstallAdopt,
              {
                gameId: game.id,
                uploadId: upload.id,
                installLocationId: location.id,
                installFolderName: folder,
                profileId,
              },
              (convo) => {
                hookLogging(convo, logger);
              }
            );
          } catch (e) {
            // we just made this folder, and nothing knows about it
            await rm(installed, { recursive: true, force: true });
            throw e;
          }
        };

        try {
          ctx.on("abort", () => abort.abort());
          await work();
        } catch (e) {
          throw signal.aborted ? new Cancelled() : e;
        } finally {
          progress?.close();
          await rm(staging, {
            recursive: true,
            force: true,
            maxRetries: 5,
          }).catch((e) => logger.warn(`Could not clean up ${staging}: ${e}`));
        }

        store.dispatch(actions.newItemsImported({}));
        store.dispatch(
          actions.statusMessage({
            message: ["external_install.success", { title: game.title }],
          })
        );
      },
      onError: async (e) => {
        store.dispatch(
          actions.openModal(
            modals.naked.make({
              wind: "root",
              title: ["prompt.install_error.title"],
              message:
                e instanceof ExternalInstallError
                  ? e.localized
                  : formatError(e),
              buttons: ["ok"],
              widgetParams: null,
            })
          )
        );
      },
    });
    ongoing.delete(upload.id);
  });
}
