import classNames from "classnames";
import { actions } from "common/actions";
import { formatError } from "common/format/errors";
import * as messages from "common/butlerd/messages";
import { asError } from "common/butlerd/errors";
import { doAsync } from "common/helpers/doAsync";
import { StoreGame } from "common/ipc";
import {
  ambientTab,
  ambientWind,
  parseGamePageUrl,
  urlForSearch,
} from "common/util/navigation";
import React, { useEffect, useRef, useState } from "react";
import { useIntl } from "react-intl";
import Button from "renderer/basics/Button";
import EmptyState from "renderer/basics/EmptyState";
import Icon from "renderer/basics/Icon";
import LoadingCircle from "renderer/basics/LoadingCircle";
import { electron } from "renderer/bridge";
import { rcall } from "renderer/butlerd/rcall";
import {
  dispatchTabEvolve,
  dispatchTabPageUpdate,
} from "renderer/helpers/tab-utils";
import { useAppDispatch, useAppSelector } from "renderer/hooks/redux";
import { useProfile } from "renderer/hooks/useProfile";
import { useTab } from "renderer/hooks/useTab";
import Page from "renderer/pages/common/Page";
import { MeatProps } from "renderer/scenes/HubScene/Meats/types";
import shared from "renderer/shared.module.css";
import { T, TString, _ } from "renderer/t";
import styles from "./SearchPage.module.css";

const platformIcons: { [K in StoreGame["platforms"][number]]: string } = {
  windows: "windows8",
  linux: "tux",
  osx: "apple",
  android: "android",
  web: "earth",
};

/** a filter that's remembered between searches */
function useStoredToggle(
  name: string,
  fallback: boolean
): [boolean, () => void] {
  const key = `search.${name}`;
  const [value, setValue] = useState(() => {
    const stored = localStorage.getItem(key);
    return stored === null ? fallback : stored === "true";
  });
  const toggle = () => {
    localStorage.setItem(key, String(!value));
    setValue(!value);
  };
  return [value, toggle];
}

const Toggle = ({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) => (
  <button
    type="button"
    aria-pressed={active}
    className={classNames(
      shared.resetButton,
      styles.toggle,
      active && styles.active
    )}
    onClick={onClick}
  >
    {children}
  </button>
);

const Card = ({ game, installed }: { game: StoreGame; installed: boolean }) => {
  const dispatch = useAppDispatch();
  const [busy, setBusy] = useState(false);

  const openPage = () => {
    dispatch(actions.navigate({ wind: ambientWind(), url: game.url }));
  };

  // launches it when it's installed, otherwise offers to install it
  const onMainAction = () => {
    setBusy(true);
    doAsync(async () => {
      try {
        const res = await rcall(messages.FetchGame, {
          gameId: game.id,
          fresh: true,
        });
        if (res.game) {
          dispatch(actions.queueGame({ game: res.game }));
        }
      } catch (e) {
        dispatch(actions.statusMessage({ message: formatError(asError(e)) }));
      } finally {
        setBusy(false);
      }
    });
  };

  const direct = installed || !game.price;

  return (
    <div className={styles.card}>
      <button
        type="button"
        className={classNames(shared.resetButton, styles.cover)}
        onClick={openPage}
        tabIndex={-1}
      >
        {game.coverUrl ? (
          <img src={game.coverUrl} alt="" loading="lazy" />
        ) : (
          <Icon icon="star" />
        )}
        {game.adult ? <span className={styles.adult}>18+</span> : null}
      </button>
      <div className={styles.info}>
        <button
          type="button"
          className={classNames(shared.resetButton, styles.title)}
          onClick={openPage}
          title={game.title}
        >
          {game.title}
        </button>
        <div className={styles.author}>{game.author}</div>
        <div className={styles.text}>{game.shortText || game.genre}</div>
        <div className={styles.footer}>
          <span className={styles.platforms}>
            {game.platforms.map((p) => (
              <Icon key={p} icon={platformIcons[p]} />
            ))}
          </span>
          <Button
            className="search-main-action"
            primary={direct}
            disabled={busy}
            icon={installed ? "play2" : direct ? "install" : undefined}
            onClick={direct ? onMainAction : openPage}
          >
            {busy ? (
              <LoadingCircle />
            ) : installed ? (
              T(["grid.item.launch"])
            ) : direct ? (
              T(["grid.item.install"])
            ) : (
              game.price
            )}
          </Button>
        </div>
      </div>
    </div>
  );
};

const SearchPage = (_props: MeatProps) => {
  const tab = useTab();
  const dispatch = useAppDispatch();
  const intl = useIntl();
  const profile = useProfile();
  const query = useAppSelector(
    (rs) => ambientTab(rs, { tab }).location?.query.q ?? ""
  );
  const caveIdsByGameId = useAppSelector((rs) => rs.commons.caveIdsByGameId);

  const [input, setInput] = useState(query);
  const [windowsOnly, toggleWindows] = useStoredToggle("windows", true);
  const [freeOnly, toggleFree] = useStoredToggle("free", false);
  const [adult, toggleAdult] = useStoredToggle("adult", false);
  const [games, setGames] = useState<StoreGame[]>();
  const [error, setError] = useState<Error>();
  const [loading, setLoading] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setInput(query);
    dispatchTabPageUpdate(
      { tab, dispatch },
      {
        label: query
          ? _("search_page.label", { query })
          : ["search.placeholder"],
      }
    );
    if (!query) {
      inputRef.current?.focus();
    }
  }, [query]);

  useEffect(() => {
    if (!query.trim()) {
      setGames(undefined);
      setError(undefined);
      setLoading(false);
      return undefined;
    }
    let outdated = false;
    setLoading(true);
    setError(undefined);
    doAsync(async () => {
      try {
        const found = await electron.searchGames({
          userId: profile.id,
          query,
          windowsOnly,
          adult,
        });
        if (!outdated) {
          setGames(found);
        }
      } catch (e) {
        if (!outdated) {
          setGames(undefined);
          setError(asError(e));
        }
      }
      if (!outdated) {
        setLoading(false);
      }
    });
    return () => {
      outdated = true;
    };
  }, [query, windowsOnly, adult, profile.id, attempt]);

  const onSubmit = (ev: React.FormEvent) => {
    ev.preventDefault();
    const page = parseGamePageUrl(input);
    if (page) {
      dispatch(actions.navigate({ wind: ambientWind(), url: page }));
      return;
    }
    dispatchTabEvolve(
      { tab, dispatch },
      { replace: false, url: urlForSearch(input.trim()) }
    );
  };

  const shown = games?.filter((g) => !freeOnly || !g.price);

  return (
    <Page className={styles.page}>
      <form className={styles.form} onSubmit={onSubmit}>
        <div className={styles.inputBox}>
          <Icon icon="search" />
          <input
            id="search-page-input"
            ref={inputRef}
            type="search"
            value={input}
            onChange={(ev) => setInput(ev.currentTarget.value)}
            placeholder={TString(intl, _("search_page.placeholder"))}
          />
          {loading ? <LoadingCircle /> : null}
        </div>
        <Button type="submit" primary icon="search">
          {T(["search.placeholder"])}
        </Button>
      </form>
      <div className={styles.filters}>
        <Toggle active={windowsOnly} onClick={toggleWindows}>
          {T(_("search_page.windows"))}
        </Toggle>
        <Toggle active={freeOnly} onClick={toggleFree}>
          {T(_("search_page.free"))}
        </Toggle>
        <Toggle active={adult} onClick={toggleAdult}>
          {T(_("search_page.adult"))}
        </Toggle>
        {shown && !loading ? (
          <span className={styles.count}>
            {T(_("search_page.count", { count: shown.length }))}
          </span>
        ) : null}
      </div>

      <div className={classNames(styles.results, loading && styles.loading)}>
        {error ? (
          <EmptyState
            icon="error"
            bigText={_("search_page.error")}
            smallText={formatError(error)}
            buttonIcon="repeat"
            buttonText={["game.install.try_again"]}
            buttonAction={() => setAttempt((n) => n + 1)}
          />
        ) : !query ? (
          <EmptyState
            icon="search"
            bigText={_("search_page.start")}
            smallText={_("search_page.start_hint")}
          />
        ) : shown && shown.length === 0 && !loading ? (
          <EmptyState
            icon="neutral"
            bigText={_("search_page.empty")}
            smallText={_("search_page.empty_hint")}
          />
        ) : (
          <>
            {!adult && shown ? (
              <div className={styles.notice}>
                <span>{T(_("search_page.adult_hidden"))}</span>
                <button
                  type="button"
                  className={classNames(shared.resetButton, styles.noticeLink)}
                  onClick={toggleAdult}
                >
                  {T(_("search_page.adult_show"))}
                </button>
              </div>
            ) : null}
            <div className={styles.grid}>
              {(shown ?? []).map((game) => (
                <Card
                  key={game.id}
                  game={game}
                  installed={(caveIdsByGameId[game.id] ?? []).length > 0}
                />
              ))}
            </div>
          </>
        )}
      </div>
    </Page>
  );
};

export default SearchPage;
