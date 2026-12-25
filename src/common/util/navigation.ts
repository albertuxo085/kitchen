import {
  ExtendedWindow,
  NavigationState,
  RootState,
  TabInstance,
  TabPage,
  WindSpec,
  WindState,
} from "common/types";
import urls from "common/constants/urls";

export function currentPage(tabInstance: TabInstance): TabPage | null {
  if (!tabInstance) {
    return null;
  }

  if (!Array.isArray(tabInstance.history)) {
    return null;
  }

  return tabInstance.history[tabInstance.currentIndex];
}

export function windSpec(): WindSpec {
  return (globalThis as unknown as ExtendedWindow).windSpec;
}

export function ambientWind(): string {
  return windSpec().wind;
}

export function ambientWindState(rs: RootState): WindState {
  return rs.winds[ambientWind()];
}

export function ambientNavigation(rs: RootState): NavigationState {
  return ambientWindState(rs).navigation;
}

interface AmbientTabProps {
  tab: string;
}

export function ambientTab(rs: RootState, props: AmbientTabProps): TabInstance {
  return rs.winds[ambientWind()].tabInstances[props.tab];
}

export function ambientPage(rs: RootState, props: AmbientTabProps): TabPage {
  const ti = ambientTab(rs, props);
  return ti.history[ti.currentIndex];
}

// build URLs

export function urlForGame(gameId: number) {
  return `itch://games/${gameId}`;
}

export function urlForCollection(collectionId: number) {
  return `itch://collections/${collectionId}`;
}

export function urlForBundle(bundleId: number) {
  return `itch://library/bundles/${bundleId}`;
}

export function urlForInstallLocation(installLocationId: string) {
  return `itch://locations/${installLocationId}`;
}

export function urlForSearch(query: string) {
  return `itch://search?q=${encodeURIComponent(query)}`;
}

/** the page of a game, if that's what was typed or pasted */
export function parseGamePageUrl(input: string): string | null {
  const match = input
    .trim()
    .match(/^(?:https?:\/\/)?([\w-]+)\.itch\.io\/([\w-]+)\/?(?:[?#].*)?$/i);
  return match ? `https://${match[1].toLowerCase()}.itch.io/${match[2]}` : null;
}
