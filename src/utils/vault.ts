import { useEffect, useState } from 'react';

const MASTER_KEY = 0x9e3779b9;
const resolvedUrls = new Map<string, string>();
const pendingUrls = new Map<string, Promise<string>>();

/**
 * Unscrambles a salt-prefixed vault binary payload in place (O(n) SplitMix32 keystream).
 */
export function decodeVaultBytes(buffer: ArrayBuffer): Uint8Array<ArrayBuffer> {
  const src = new Uint8Array(buffer);
  if (src.length < 4) return new Uint8Array(0);
  const salt = (src[0] | (src[1] << 8) | (src[2] << 16) | (src[3] << 24)) >>> 0;
  let state = (MASTER_KEY ^ salt) >>> 0;
  const out = new Uint8Array(src.length - 4);
  for (let i = 0; i < out.length; i++) {
    state = (state + 0x9e3779b9) >>> 0;
    let z = state;
    z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0;
    z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0;
    const keyByte = ((z ^ (z >>> 16)) >>> 0) & 0xff;
    out[i] = src[i + 4] ^ keyByte;
  }
  return out;
}

export async function resolveVaultBuffer(rawUrl: string, signal?: AbortSignal): Promise<ArrayBuffer> {
  if (rawUrl.startsWith('data:')) {
    const comma = rawUrl.indexOf(',');
    if (comma < 0) throw new Error('Vault asset unavailable');
    const binary = atob(rawUrl.slice(comma + 1));
    const raw = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      raw[i] = binary.charCodeAt(i);
    }
    const bytes = decodeVaultBytes(raw.buffer);
    return bytes.buffer;
  }
  const response = await fetch(rawUrl, signal ? { signal } : undefined);
  if (!response.ok) throw new Error('Vault asset unavailable');
  const bytes = decodeVaultBytes(await response.arrayBuffer());
  return bytes.buffer;
}

export function resolveVaultUrl(rawUrl: string, mime = 'image/webp'): Promise<string> {
  const cached = resolvedUrls.get(rawUrl);
  if (cached) return Promise.resolve(cached);
  const inFlight = pendingUrls.get(rawUrl);
  if (inFlight) return inFlight;

  const task = resolveVaultBuffer(rawUrl)
    .then((buf) => {
      const url = URL.createObjectURL(new Blob([buf], { type: mime }));
      resolvedUrls.set(rawUrl, url);
      pendingUrls.delete(rawUrl);
      return url;
    })
    .catch((err) => {
      pendingUrls.delete(rawUrl);
      throw err;
    });
  pendingUrls.set(rawUrl, task);
  return task;
}

export function useVaultUrl(rawUrl: string | null | undefined, mime = 'image/webp'): string | null {
  const [url, setUrl] = useState<string | null>(() => (rawUrl ? resolvedUrls.get(rawUrl) ?? null : null));

  useEffect(() => {
    if (!rawUrl) {
      setUrl(null);
      return;
    }
    const cached = resolvedUrls.get(rawUrl);
    if (cached) {
      setUrl(cached);
      return;
    }
    let alive = true;
    void resolveVaultUrl(rawUrl, mime)
      .then((resolved) => {
        if (alive) setUrl(resolved);
      })
      .catch(() => {
        if (alive) setUrl(null);
      });
    return () => {
      alive = false;
    };
  }, [rawUrl, mime]);

  return url;
}
