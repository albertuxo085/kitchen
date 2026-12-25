import {
  Cipheriv,
  createCipheriv,
  createDecipheriv,
  timingSafeEqual,
} from "crypto";
import { open } from "fs/promises";
import { ExternalInstallError } from "main/external/errors";

// Single files shared on Mega, through its public API. Folders aren't handled
// here: they go through the download window like any other host.

export interface MegaLink {
  id: string;
  aes: Buffer;
  nonce: Buffer;
  mac: Buffer;
}

export function parseMegaLink(url: URL): MegaLink | null {
  if (!/^(www\.)?mega(\.co)?\.(nz|io)$/.test(url.hostname)) {
    return null;
  }
  const match =
    url.href.match(/\/file\/([\w-]+)#([\w-]+)/) ??
    url.href.match(/#!([\w-]+)!([\w-]+)/);
  if (!match) {
    return null;
  }
  const key = Buffer.from(match[2], "base64url");
  if (key.length !== 32) {
    return null;
  }
  const aes = Buffer.alloc(16);
  for (let i = 0; i < 16; i++) {
    aes[i] = key[i] ^ key[i + 16];
  }
  return {
    id: match[1],
    aes,
    nonce: key.subarray(16, 24),
    mac: key.subarray(24, 32),
  };
}

export interface MegaFile {
  name: string;
  size: number;
  url: string;
}

export async function fetchMegaFile(
  link: MegaLink,
  signal: AbortSignal
): Promise<MegaFile> {
  const res = await fetch("https://g.api.mega.co.nz/cs?id=1", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify([{ a: "g", g: 1, ssl: 2, p: link.id }]),
    signal,
  });
  const json = res.ok ? await res.json() : -1;
  const info = Array.isArray(json) ? json[0] : json;
  if (typeof info === "number") {
    throw new ExternalInstallError(
      info === -17 ? "external_install.quota" : "external_install.unavailable",
      { host: "mega.nz" }
    );
  }
  const decipher = createDecipheriv(
    "aes-128-cbc",
    link.aes,
    Buffer.alloc(16)
  ).setAutoPadding(false);
  const attributes = Buffer.concat([
    decipher.update(Buffer.from(info.at, "base64url")),
    decipher.final(),
  ])
    .toString("utf8")
    .replace(/\0+$/, "");
  if (!attributes.startsWith("MEGA{")) {
    throw new ExternalInstallError("external_install.unavailable", {
      host: "mega.nz",
    });
  }
  return { name: JSON.parse(attributes.slice(4)).n, size: info.s, url: info.g };
}

/** Mega's integrity check: a CBC-MAC over chunks of 128 KiB up to 1 MiB */
export class MegaMac {
  private total: Buffer = Buffer.alloc(16);
  private chunkNumber = 1;
  private remaining = 0;
  private partial = 0;
  private last: Buffer | null = null;
  private cipher!: Cipheriv;

  constructor(private link: Pick<MegaLink, "aes" | "nonce">) {
    this.startChunk();
  }

  private startChunk() {
    const iv = Buffer.concat([this.link.nonce, this.link.nonce]);
    this.cipher = createCipheriv("aes-128-cbc", this.link.aes, iv);
    this.cipher.setAutoPadding(false);
    this.remaining = Math.min(this.chunkNumber, 8) * 128 * 1024;
    this.partial = 0;
    this.last = null;
  }

  private encrypt(data: Buffer) {
    const out = this.cipher.update(data);
    if (out.length > 0) {
      this.last = Buffer.from(out.subarray(-16));
    }
    this.partial = (this.partial + data.length) % 16;
  }

  private endChunk() {
    if (this.partial > 0) {
      this.encrypt(Buffer.alloc(16 - this.partial));
    }
    if (!this.last) {
      return;
    }
    for (let i = 0; i < 16; i++) {
      this.total[i] ^= this.last[i];
    }
    this.total = createCipheriv("aes-128-ecb", this.link.aes, null)
      .setAutoPadding(false)
      .update(this.total);
    this.chunkNumber++;
    this.startChunk();
  }

  update(data: Buffer) {
    while (data.length > 0) {
      const part = data.subarray(0, this.remaining);
      this.encrypt(part);
      this.remaining -= part.length;
      data = data.subarray(part.length);
      if (this.remaining === 0) {
        this.endChunk();
      }
    }
  }

  digest(): Buffer {
    this.endChunk();
    const mac = Buffer.alloc(8);
    for (let i = 0; i < 4; i++) {
      mac[i] = this.total[i] ^ this.total[i + 4];
      mac[i + 4] = this.total[i + 8] ^ this.total[i + 12];
    }
    return mac;
  }
}

export async function downloadMegaFile(opts: {
  link: MegaLink;
  file: MegaFile;
  dest: string;
  signal: AbortSignal;
  onProgress: (received: number, total: number) => void;
}): Promise<void> {
  const { link, file, dest, signal, onProgress } = opts;
  const res = await fetch(file.url, { signal });
  if (!res.ok || !res.body) {
    throw new ExternalInstallError(
      res.status === 509
        ? "external_install.quota"
        : "external_install.unavailable",
      { host: "mega.nz" }
    );
  }
  const decipher = createDecipheriv(
    "aes-128-ctr",
    link.aes,
    Buffer.concat([link.nonce, Buffer.alloc(8)])
  );
  const mac = new MegaMac(link);
  const out = await open(dest, "wx");
  let received = 0;
  try {
    for await (const chunk of res.body) {
      const plain = decipher.update(chunk);
      mac.update(plain);
      await out.writeFile(plain);
      received += plain.length;
      onProgress(received, file.size);
    }
  } finally {
    await out.close();
  }
  if (received !== file.size || !timingSafeEqual(mac.digest(), link.mac)) {
    throw new ExternalInstallError("external_install.damaged");
  }
}
