import assert from "node:assert/strict";
import { test } from "node:test";
import { StoreGame } from "common/ipc";
import { parseSearchPage, rankGames } from "main/net/search-games";

const cell = `<div class="game_cell has_cover" data-game_id="12"><div class="game_thumb"><a href="https://a.itch.io/b" class="thumb_link game_link"><img data-lazy_src="https://img.itch.zone/x.png"/></a></div><div class="game_title"><a data-action="game_grid" class="title game_link" href="https://a.itch.io/b">Salt &amp; Sea&#039;s</a><div class="price_tag meta_tag"><div class="price_value">$2</div></div></div><div class="game_text" title="x">Short</div><div class="game_author"><a href="https://a.itch.io">Ana</a><span class="verified"><span>Verified Account</span></span></div><div class="game_platform"><span class="icon icon-windows8"></span></div></div>`;

test("reads the website's search results", () => {
  const free = cell
    .replace(/12/, "13")
    .replace(/<div class="price_tag.*?<\/div><\/div>/, "")
    .replace(/<img.*?>/, "")
    // attributes come in any order
    .replace(
      `class="title game_link" href="https://a.itch.io/b"`,
      `href="https://a.itch.io/c" class="title game_link"`
    );
  const foreign = cell.replace(/a\.itch\.io/g, "example.com");
  const games = parseSearchPage(`<p>${cell}${free}${foreign}`, true);
  assert.deepEqual(games[0], {
    id: 12,
    url: "https://a.itch.io/b",
    title: "Salt & Sea's",
    author: "Ana",
    shortText: "Short",
    genre: "",
    price: "$2",
    coverUrl: "https://img.itch.zone/x.png",
    platforms: ["windows"],
    adult: true,
  });
  assert.equal(games.length, 2);
  assert.equal(games[1].url, "https://a.itch.io/c");
  assert.equal(games[1].price, "");
  assert.equal(games[1].coverUrl, "");
});

test("puts the closest titles first and drops duplicates", () => {
  const game = (id: number, title: string, author = ""): StoreGame => ({
    ...parseSearchPage(cell, false)[0],
    id,
    title,
    author,
  });
  const ranked = rankGames("Pétalo rojo", [
    [game(1, "Otro"), game(2, "Rojo, el pétalo"), game(3, "El petalo rojo 2")],
    [game(4, "PETALO ROJO!"), game(2, "Rojo, el pétalo"), game(5, "Rojo")],
  ]);
  assert.deepEqual(
    ranked.map((g) => g.id),
    [4, 3, 2, 5, 1]
  );
});
