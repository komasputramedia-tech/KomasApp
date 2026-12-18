import type { PublicShortLinkRecord } from '../types/studio';

const KNOWN_SHORTENER_HOSTS = new Set([
  'is.gd',
  'www.is.gd',
  'v.gd',
  'www.v.gd',
  'bit.ly',
  'bitly.com',
  'tinyurl.com',
  'www.tinyurl.com',
  't.co',
  'goo.gl',
  'ow.ly',
  'rb.gy',
  'cutt.ly',
  'shorturl.at',
  'rebrand.ly',
  's.id',
  'tiny.cc',
  'buff.ly',
  'lnkd.in',
  'youtu.be',
  'short.io',
]);

export function extractDynamicSlug(rawUrl: string): string | null {
  try {
    const parsed = new URL(String(rawUrl || '').trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    const match = parsed.pathname.match(/^\/r\/([A-Za-z0-9_-]{2,40})\/?$/);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

export function isLikelyShortUrl(rawUrl: string): boolean {
  if (extractDynamicSlug(rawUrl)) return true;
  try {
    const parsed = new URL(String(rawUrl || '').trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    return KNOWN_SHORTENER_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

export function findSavedPublicOriginalUrl(
  rawUrl: string,
  publicLinks: PublicShortLinkRecord[],
): string | null {
  const target = String(rawUrl || '').trim().replace(/\/+$/, '').toLowerCase();
  if (!target || !Array.isArray(publicLinks)) return null;
  const hit = publicLinks.find(
    (item) =>
      String(item.shortUrl || '').trim().replace(/\/+$/, '').toLowerCase() === target,
  );
  return hit?.originalUrl || null;
}

export function isPrivateOrLocalHost(hostname: string): boolean {
  const host = String(hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host === 'localhost.localdomain' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '::' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost')
  ) {
    return true;
  }

  // IPv4 literals
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }

  // IPv6 local/private prefixes (ULA fc00::/7, link-local fe80::/10, v4-mapped)
  if (
    host.startsWith('fe80:') ||
    host.startsWith('fc') ||
    host.startsWith('fd') ||
    host.startsWith('::ffff:127.') ||
    host.startsWith('::ffff:10.') ||
    host.startsWith('::ffff:192.168.')
  ) {
    return true;
  }

  return false;
}
