import { BrowserWindow, DownloadItem, dialog, session } from "electron";
import { t } from "common/format/t";
import { fileSize } from "common/format/filesize";
import { Cancelled, LocalizedString, Store } from "common/types";
import { hasSupportedExtension, safeFileName } from "main/external/archive";
import { ExternalInstallError } from "main/external/errors";
import { mainLogger } from "main/logger";
import { restrictSessionPermissions } from "main/util/session-permissions";

const logger = mainLogger.child(__filename);

const isWebUrl = (url: string) => /^https?:\/\//i.test(url);

/** close enough to tell a host's own pages from the ads they open */
export function isSameSite(a: string, b: string): boolean {
  if (!URL.canParse(a) || !URL.canParse(b)) {
    return false;
  }
  const site = (url: string) =>
    new URL(url).hostname.split(".").slice(-2).join(".");
  return site(a) === site(b);
}

/** Small window with a progress bar. Closing it cancels. */
export class ProgressWindow {
  private win: BrowserWindow;
  private lastUpdate = 0;
  private finished = false;

  constructor(private store: Store, title: string, onCancel: () => void) {
    this.win = new BrowserWindow({
      title,
      width: 460,
      height: 130,
      useContentSize: true,
      resizable: false,
      maximizable: false,
      fullscreenable: false,
      backgroundColor: "#1c1c1c",
      webPreferences: { sandbox: true, partition: "external-progress" },
    });
    this.win.removeMenu();
    this.win.on("page-title-updated", (ev) => ev.preventDefault());
    this.win.on("closed", () => {
      if (!this.finished) {
        onCancel();
      }
    });
    const html = `<!doctype html><meta charset="utf-8"><style>
      body{font:14px system-ui;color:#eee;margin:28px 24px}
      progress{width:100%;height:14px;margin-top:14px;accent-color:#fa5c5c}
      </style><div id="label"></div><progress id="bar" max="1"></progress>`;
    this.win
      .loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`)
      .catch((e) => logger.warn(`Progress window: ${e}`));
  }

  private show(message: LocalizedString, value: number | null) {
    if (this.win.isDestroyed()) {
      return;
    }
    const label = JSON.stringify(t(this.store.getState().i18n, message));
    // 2 is Electron's value for "indeterminate"
    this.win.setProgressBar(value ?? 2);
    this.win.webContents
      .executeJavaScript(
        `label.textContent=${label};${
          value === null ? `bar.removeAttribute("value")` : `bar.value=${value}`
        };0`
      )
      .catch(() => {
        // window went away
      });
  }

  downloading(received: number, total: number) {
    const now = Date.now();
    if (now - this.lastUpdate < 250) {
      return;
    }
    this.lastUpdate = now;
    this.show(
      total > 0
        ? [
            "external_install.downloading",
            { received: fileSize(received), total: fileSize(total) },
          ]
        : [
            "external_install.downloading_unknown",
            { received: fileSize(received) },
          ],
      total > 0 ? received / total : null
    );
  }

  unpacking() {
    this.show(["external_install.unpacking"], null);
  }

  close() {
    this.finished = true;
    if (!this.win.isDestroyed()) {
      this.win.destroy();
    }
  }
}

/**
 * Opens the host's own page and lets the user start the download there, so
 * whatever the host asks for (waiting, captchas, confirmations) is up to them.
 * Resolves with the file's name once it's completely saved to `dest`.
 */
export async function downloadThroughWindow(opts: {
  store: Store;
  url: URL;
  gameTitle: string;
  dest: string;
  signal: AbortSignal;
  onStart: () => void;
  onProgress: (received: number, total: number) => void;
}): Promise<string> {
  const { store, url, gameTitle, dest, signal, onStart, onProgress } = opts;
  const tr = (message: LocalizedString) => t(store.getState().i18n, message);

  // kept apart from the itch.io session
  const ses = session.fromPartition("persist:external-downloads");
  restrictSessionPermissions(ses, []);

  const win = new BrowserWindow({
    width: 1100,
    height: 800,
    backgroundColor: "#fff",
    webPreferences: { sandbox: true, contextIsolation: true, session: ses },
  });
  win.removeMenu();
  const wc = win.webContents;

  const updateTitle = () => {
    const current = wc.getURL();
    const host = URL.canParse(current) ? new URL(current).hostname : "";
    win.setTitle(
      tr([
        "external_install.window_title",
        { host: host || url.hostname, title: gameTitle },
      ])
    );
  };
  updateTitle();
  win.on("page-title-updated", (ev) => ev.preventDefault());
  wc.on("did-navigate", updateTitle);

  wc.on("will-frame-navigate", (ev) => {
    if (ev.isMainFrame && !isWebUrl(ev.url)) {
      ev.preventDefault();
    }
  });
  wc.setWindowOpenHandler(({ url: target }) => {
    if (isWebUrl(target) && isSameSite(target, wc.getURL())) {
      wc.loadURL(target).catch((e) => logger.info(`Not a page: ${e}`));
    }
    return { action: "deny" };
  });

  let current: DownloadItem | null = null;
  let onDownload:
    | ((ev: Electron.Event, item: DownloadItem, from: any) => void)
    | null = null;
  let onAbort: (() => void) | null = null;

  try {
    return await new Promise<string>((resolve, reject) => {
      onAbort = () => reject(new Cancelled());
      signal.addEventListener("abort", onAbort);
      win.on("closed", () => reject(new Cancelled()));

      onDownload = (ev, item, from) => {
        if (from !== wc) {
          return;
        }
        const name = safeFileName(item.getFilename());
        if (current || !hasSupportedExtension(name)) {
          ev.preventDefault();
          if (!current) {
            dialog
              .showMessageBox(win, {
                type: "warning",
                message: tr(["external_install.wrong_type", { name }]),
              })
              .catch(() => {});
          }
          return;
        }

        current = item;
        item.setSavePath(dest);
        item.pause();
        item.on("updated", () => {
          if (!item.isPaused()) {
            onProgress(item.getReceivedBytes(), item.getTotalBytes());
          }
        });

        const ask = async () => {
          const source = URL.canParse(item.getURL())
            ? new URL(item.getURL()).hostname || url.hostname
            : url.hostname;
          const total = item.getTotalBytes();
          const { response } = await dialog.showMessageBox(win, {
            type: "question",
            message: tr([
              "external_install.confirm",
              { name, title: gameTitle },
            ]),
            detail: tr([
              "external_install.confirm_detail",
              { host: source, size: total > 0 ? fileSize(total) : "?" },
            ]),
            buttons: [tr(["grid.item.install"]), tr(["prompt.action.cancel"])],
            defaultId: 0,
            cancelId: 1,
            noLink: true,
          });
          if (response !== 0) {
            // probably the wrong file: stay on the page
            current = null;
            item.cancel();
            return;
          }
          item.once("done", (_ev, state) => {
            if (state === "completed") {
              resolve(name);
            } else if (state === "cancelled") {
              reject(new Cancelled());
            } else {
              reject(new ExternalInstallError("external_install.interrupted"));
            }
          });
          // small files may be done before anyone answers
          if (item.getState() === "completed") {
            resolve(name);
            return;
          }
          win.hide();
          onStart();
          item.resume();
        };
        ask().catch(reject);
      };
      ses.on("will-download", onDownload);

      wc.loadURL(url.href).catch((e) => {
        // links straight to a file abort the navigation
        logger.info(`While opening ${url.hostname}: ${e}`);
      });
    });
  } finally {
    if (onDownload) {
      ses.off("will-download", onDownload);
    }
    if (onAbort) {
      signal.removeEventListener("abort", onAbort);
    }
    const item = current as DownloadItem | null;
    if (item && item.getState() === "progressing") {
      item.cancel();
    }
    if (!win.isDestroyed()) {
      win.destroy();
    }
  }
}
