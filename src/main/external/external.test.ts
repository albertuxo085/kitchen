import assert from "node:assert/strict";
import { createCipheriv } from "node:crypto";
import { test } from "node:test";
import {
  hasSupportedExtension,
  safeFileName,
  sniffKind,
} from "main/external/archive";
import {
  parseCsrfToken,
  parseGameUrl,
  resolveExternalLink,
} from "main/external/link";
import { MegaMac, parseMegaLink } from "main/external/mega";

test("reads single file Mega links, and leaves folders alone", () => {
  const key = Buffer.from([...Array(32).keys()]).toString("base64url");
  for (const href of [
    `https://mega.nz/file/abc#${key}`,
    `https://mega.co.nz/#!abc!${key}`,
  ]) {
    const link = parseMegaLink(new URL(href));
    assert.equal(link?.id, "abc");
    assert.deepEqual([...link!.aes], Array(16).fill(16));
  }
  for (const href of [
    `https://mega.nz/folder/abc#${key}`,
    `https://mega.nz.example.com/file/abc#${key}`,
    "https://mega.nz/file/abc#short",
  ]) {
    assert.equal(parseMegaLink(new URL(href)), null);
  }
});

test("Mega's mac matches a straightforward computation", () => {
  const aes = Buffer.alloc(16, 7);
  const nonce = Buffer.alloc(8, 9);
  // crosses two chunk boundaries and ends in a partial block
  const data = Buffer.alloc(128 * 1024 * 3 + 21, 5);

  let total: Buffer = Buffer.alloc(16);
  const iv = Buffer.concat([nonce, nonce]);
  for (let pos = 0, n = 1; pos < data.length; n++) {
    const chunk = data.subarray(pos, pos + n * 128 * 1024);
    pos += chunk.length;
    const padded = Buffer.alloc(Math.ceil(chunk.length / 16) * 16);
    chunk.copy(padded);
    const last = createCipheriv("aes-128-cbc", aes, iv)
      .update(padded)
      .subarray(-16);
    total = createCipheriv("aes-128-ecb", aes, null).update(
      total.map((b, i) => b ^ last[i])
    );
  }
  const expected = [0, 1, 2, 3, 8, 9, 10, 11].map(
    (i) => total[i] ^ total[i + 4]
  );

  // however the network slices it
  for (const size of [data.length, 1000, 65536]) {
    const mac = new MegaMac({ aes, nonce });
    for (let i = 0; i < data.length; i += size) {
      mac.update(data.subarray(i, i + size));
    }
    assert.deepEqual([...mac.digest()], expected);
  }
});

test("only accepts itch.io game pages", () => {
  assert.deepEqual(parseGameUrl("https://a.itch.io/b-c"), {
    base: "https://a.itch.io/b-c",
    slug: "b-c",
  });
  for (const url of [
    "http://a.itch.io/b",
    "https://a.itch.io.example.com/b",
    "https://a.itch.io/",
    "https://a.itch.io/b/c",
    "nope",
  ]) {
    assert.equal(parseGameUrl(url), null);
  }
});

test("asks the game page for the external link", async () => {
  const html = `<meta name="csrf_token" value="a&#43;b&amp;c"/>`;
  assert.equal(parseCsrfToken(html), "a+b&c");

  const answer = (data: {}) => async (_url: string, init?: RequestInit) =>
    new Response(init?.method === "POST" ? JSON.stringify(data) : html);

  const url = await resolveExternalLink(
    answer({ external: true, url: "https://example.com/x" }),
    "https://a.itch.io/b",
    1
  );
  assert.equal(url.href, "https://example.com/x");
  for (const data of [
    { external: true, url: "file:///C:/x.exe" },
    { url: "https://example.com/x" },
    { errors: ["nope"] },
  ]) {
    await assert.rejects(
      resolveExternalLink(answer(data), "https://a.itch.io/b", 1)
    );
  }
});

test("recognizes files by their contents", () => {
  const head = (s: string) =>
    Buffer.concat([Buffer.from(s, "latin1"), Buffer.alloc(512)]);
  assert.equal(sniffKind(head("PK\x03\x04")), "archive");
  assert.equal(sniffKind(head("MZ")), "exe");
  assert.equal(sniffKind(head("<!DOCTYPE html>")), null);
  assert.ok(hasSupportedExtension("Game-1.0-pc.ZIP"));
  assert.ok(!hasSupportedExtension("game.apk"));
});

test("file names can't leave their folder", () => {
  assert.equal(safeFileName("..\\..\\evil.exe"), "evil.exe");
  assert.equal(safeFileName("a/b:c?.zip"), "b_c_.zip");
  assert.equal(safeFileName(".."), "download");
});
