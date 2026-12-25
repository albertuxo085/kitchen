import { ExternalInstallError } from "main/external/errors";

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

const ENTITIES: { [name: string]: string } = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
};

function decodeEntities(s: string): string {
  return s.replace(/&(#x?[\da-f]+|\w+);/gi, (all, name: string) => {
    if (name.startsWith("#")) {
      const hex = /^#x/i.test(name);
      return String.fromCodePoint(
        parseInt(name.slice(hex ? 2 : 1), hex ? 16 : 10)
      );
    }
    return ENTITIES[name] ?? all;
  });
}

export function parseCsrfToken(html: string): string | null {
  const tag = html.match(/<(?:meta|input)[^>]*name="csrf_token"[^>]*>/)?.[0];
  const value = tag?.match(/(?:value|content)="([^"]*)"/)?.[1];
  return value ? decodeEntities(value) : null;
}

/** `https://user.itch.io/game`, or null for anything else */
export function parseGameUrl(
  url: string
): { base: string; slug: string } | null {
  if (!URL.canParse(url)) {
    return null;
  }
  const u = new URL(url);
  const slug = u.pathname.match(/^\/([\w-]+)\/?$/)?.[1];
  if (u.protocol !== "https:" || !u.hostname.endsWith(".itch.io") || !slug) {
    return null;
  }
  return { base: `${u.origin}/${slug}`, slug };
}

/**
 * Asks the game page where an external upload lives, just like its
 * download button does.
 */
export async function resolveExternalLink(
  fetch: Fetch,
  base: string,
  uploadId: number
): Promise<URL> {
  const fail = () => new ExternalInstallError("external_install.no_link");

  const page = await fetch(base, { credentials: "include" });
  const token = page.ok ? parseCsrfToken(await page.text()) : null;
  if (!token) {
    throw fail();
  }
  const res = await fetch(
    `${base}/file/${uploadId}?source=view_game&as_props=1`,
    {
      method: "POST",
      credentials: "include",
      body: new URLSearchParams({ csrf_token: token }),
    }
  );
  if (!res.ok) {
    throw fail();
  }
  const data = (await res.json()) as { external?: boolean; url?: string };
  if (!data.external || !data.url || !URL.canParse(data.url)) {
    throw fail();
  }
  const url = new URL(data.url);
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw fail();
  }
  return url;
}
