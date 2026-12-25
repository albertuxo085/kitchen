import { session } from "electron";
import urls from "common/constants/urls";
import { SearchGamesQuery, StoreGame } from "common/ipc";
import { partitionForUser } from "common/util/partition-for-user";

// The API only searches the library, so this reads the website's results.

const ENTITIES: { [name: string]: string } = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  nbsp: " ",
};

function text(html: string): string {
  return html
    .replace(/<[^>]*>/g, "")
    .replace(/&(#x?[\da-f]+|\w+);/gi, (all, name: string) => {
      if (name.startsWith("#")) {
        const hex = /^#x/i.test(name);
        const code = parseInt(name.slice(hex ? 2 : 1), hex ? 16 : 10);
        return code <= 0x10ffff ? String.fromCodePoint(code) : all;
      }
      return ENTITIES[name] ?? all;
    })
    .trim();
}

/** contents of the first element with that class, up to its first closing tag */
function find(html: string, tag: string, className: string) {
  // the website shuffles the order of attributes
  const match = html.match(
    new RegExp(
      `<${tag}\\b([^>]*\\bclass="(?:[^"]* )?${className}(?: [^"]*)?"[^>]*)>([\\s\\S]*?)</${tag}>`
    )
  );
  return match ? { attributes: match[1], inner: match[2] } : null;
}

const PLATFORMS: [string, StoreGame["platforms"][number]][] = [
  ["icon-windows8", "windows"],
  ["icon-tux", "linux"],
  ["icon-apple", "osx"],
  ["icon-android", "android"],
  ["web_flag", "web"],
];

export function parseSearchPage(html: string, adult: boolean): StoreGame[] {
  const games: StoreGame[] = [];
  for (const cell of html.split(/(?=<div\b[^>]*\bdata-game_id=)/).slice(1)) {
    const id = Number(cell.match(/data-game_id="(\d+)"/)?.[1]);
    const title = find(cell, "a", "title");
    const url = text(title?.attributes.match(/href="([^"]*)"/)?.[1] ?? "");
    if (!id || !title || !/^https:\/\/[\w-]+\.itch\.io\//.test(url)) {
      continue;
    }
    const cover = text(cell.match(/data-lazy_src="([^"]*)"/)?.[1] ?? "");
    games.push({
      id,
      url,
      title: text(title.inner),
      // only the link: verified accounts have a badge with text next to it
      author: text(
        find(cell, "div", "game_author")?.inner.match(
          /<a\b[^>]*>([\s\S]*?)<\/a>/
        )?.[1] ?? ""
      ),
      shortText: text(find(cell, "div", "game_text")?.inner ?? ""),
      genre: text(find(cell, "div", "game_genre")?.inner ?? ""),
      price: text(find(cell, "div", "price_value")?.inner ?? ""),
      coverUrl: cover.startsWith("https://") ? cover : "",
      platforms: PLATFORMS.filter(([icon]) => cell.includes(icon)).map(
        ([, platform]) => platform
      ),
      adult,
    });
  }
  return games;
}

const simplify = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** Best title matches first. Within a tier, the website's order is kept. */
export function rankGames(query: string, lists: StoreGame[][]): StoreGame[] {
  const q = simplify(query);
  const words = q.split(" ");
  const tier = (game: StoreGame) => {
    const title = simplify(game.title);
    if (title === q) {
      return 0;
    }
    if (` ${title} `.includes(` ${q} `)) {
      return 1;
    }
    const haystack = `${title} ${simplify(game.author)}`;
    const found = words.filter((w) => haystack.includes(w)).length;
    return found === words.length ? 2 : found > 0 ? 3 : 4;
  };

  const seen = new Set<number>();
  return lists
    .flatMap((games) => games.map((game, index) => ({ game, index })))
    .filter(({ game }) => !seen.has(game.id) && seen.add(game.id))
    .map((entry) => ({ ...entry, tier: tier(entry.game) }))
    .sort((a, b) => a.tier - b.tier || a.index - b.index)
    .map(({ game }) => game);
}

export async function searchGames(
  search: SearchGamesQuery
): Promise<StoreGame[]> {
  const query = search.query.trim().slice(0, 200);
  if (!query) {
    return [];
  }
  const ses = session.fromPartition(partitionForUser(String(search.userId)));

  const fetchPage = async (adult: boolean) => {
    const params = new URLSearchParams({ q: query });
    if (search.windowsOnly) {
      params.set("facets", "p.windows");
    }
    if (adult) {
      // left out by default, even for an exact title
      params.set("nsfw", "true");
    }
    const res = await ses.fetch(`${urls.itchio}/search?${params}`, {
      credentials: "include",
    });
    if (!res.ok) {
      throw new Error(`itch.io search: HTTP ${res.status}`);
    }
    return parseSearchPage(await res.text(), adult);
  };

  // adult results first, so that games in both lists keep their label
  const pages = search.adult ? [fetchPage(true)] : [];
  return rankGames(query, await Promise.all([...pages, fetchPage(false)]));
}
