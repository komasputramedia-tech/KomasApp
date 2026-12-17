import type {
  DecodedQrRecord,
  GeneratedImageRecord,
  HallPricingConfig,
  PublicShortLinkRecord,
  SavedQrRecord,
  StudioBranding,
  WeddingGalleryPhoto,
} from '../types/studio';

const KEYS = {
  theme: 'kroma_studio_theme_v1',
  images: 'kroma_studio_images_v1',
  qrSaved: 'kroma_studio_qr_saved_v1',
  qrScans: 'kroma_studio_qr_scans_v1',
  branding: 'kroma_studio_branding_v1',
  publicLinks: 'kroma_studio_public_links_v1',
  hallPricing: 'kroma_studio_hall_pricing_v1',
} as const;

export const DEFAULT_BRAND_LOGO_URL = '/assets/aistudio/KomasPutra-300_db39d4ae.png';

export const DEFAULT_BRANDING: StudioBranding = {
  appName: 'Komas Kroma Studio',
  logoDataUrl: DEFAULT_BRAND_LOGO_URL,
  faviconDataUrl: DEFAULT_BRAND_LOGO_URL,
};

export function loadTheme(): 'dark' | 'light' {
  try {
    const val = localStorage.getItem(KEYS.theme);
    return val === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

export function saveTheme(theme: 'dark' | 'light'): void {
  try {
    localStorage.setItem(KEYS.theme, theme);
  } catch {
    // Ignore storage unavailability
  }
}

function safeReadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWriteJson<T>(key: string, value: T): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function loadSavedImages(): GeneratedImageRecord[] {
  return safeReadJson<GeneratedImageRecord[]>(KEYS.images, []);
}

export function saveGeneratedImage(record: GeneratedImageRecord): GeneratedImageRecord[] {
  const existing = loadSavedImages().filter((item) => item.id !== record.id);
  const next = [record, ...existing].slice(0, 12);
  // If a 4K image exceeds localStorage quota, keep trimming older entries until it fits
  for (let limit = next.length; limit >= 1; limit -= 1) {
    const slice = next.slice(0, limit);
    if (safeWriteJson(KEYS.images, slice)) {
      return slice;
    }
  }
  return next;
}

export function deleteSavedImage(id: string): GeneratedImageRecord[] {
  const next = loadSavedImages().filter((item) => item.id !== id);
  safeWriteJson(KEYS.images, next);
  return next;
}

export function loadSavedQrCodes(): SavedQrRecord[] {
  return safeReadJson<SavedQrRecord[]>(KEYS.qrSaved, []);
}

export function saveQrRecord(record: SavedQrRecord): SavedQrRecord[] {
  const existing = loadSavedQrCodes().filter((item) => item.id !== record.id);
  const next = [record, ...existing].slice(0, 40);
  safeWriteJson(KEYS.qrSaved, next);
  return next;
}

export function deleteQrRecord(id: string): SavedQrRecord[] {
  const next = loadSavedQrCodes().filter((item) => item.id !== id);
  safeWriteJson(KEYS.qrSaved, next);
  return next;
}

export function loadScanHistory(): DecodedQrRecord[] {
  return safeReadJson<DecodedQrRecord[]>(KEYS.qrScans, []);
}

export function saveScanRecord(record: DecodedQrRecord): DecodedQrRecord[] {
  const existing = loadScanHistory().filter((item) => item.payload !== record.payload);
  const next = [record, ...existing].slice(0, 50);
  safeWriteJson(KEYS.qrScans, next);
  return next;
}

export function deleteScanRecord(id: string): DecodedQrRecord[] {
  const next = loadScanHistory().filter((item) => item.id !== id);
  safeWriteJson(KEYS.qrScans, next);
  return next;
}

export function clearAllLocalData(): void {
  try {
    localStorage.removeItem(KEYS.images);
    localStorage.removeItem(KEYS.qrSaved);
    localStorage.removeItem(KEYS.qrScans);
  } catch {
    // Ignore
  }
}

export function loadBranding(): StudioBranding {
  const stored = safeReadJson<Partial<StudioBranding>>(KEYS.branding, DEFAULT_BRANDING);
  const rawName = stored.appName?.trim();
  const upgradedName =
    !rawName || rawName === 'Kroma Studio' ? DEFAULT_BRANDING.appName : rawName;
  return {
    appName: upgradedName,
    logoDataUrl: stored.logoDataUrl || DEFAULT_BRANDING.logoDataUrl,
    faviconDataUrl: stored.faviconDataUrl || DEFAULT_BRANDING.faviconDataUrl,
  };
}

export function saveBranding(branding: StudioBranding): StudioBranding {
  const normalized: StudioBranding = {
    appName: branding.appName.trim() || DEFAULT_BRANDING.appName,
    logoDataUrl: branding.logoDataUrl ?? null,
    faviconDataUrl: branding.faviconDataUrl ?? null,
  };
  safeWriteJson(KEYS.branding, normalized);
  return normalized;
}

export function resetBranding(): StudioBranding {
  try {
    localStorage.removeItem(KEYS.branding);
  } catch {
    // Ignore
  }
  return DEFAULT_BRANDING;
}

export function loadPublicShortLinks(): PublicShortLinkRecord[] {
  return safeReadJson<PublicShortLinkRecord[]>(KEYS.publicLinks, []);
}

export function savePublicShortLink(record: PublicShortLinkRecord): PublicShortLinkRecord[] {
  const existing = loadPublicShortLinks().filter((item) => item.shortUrl !== record.shortUrl);
  const next = [record, ...existing].slice(0, 50);
  safeWriteJson(KEYS.publicLinks, next);
  return next;
}

export function deletePublicShortLink(id: string): PublicShortLinkRecord[] {
  const next = loadPublicShortLinks().filter((item) => item.id !== id);
  safeWriteJson(KEYS.publicLinks, next);
  return next;
}

export interface ImportedBackupResult {
  branding?: StudioBranding;
  savedImages?: GeneratedImageRecord[];
  savedQrCodes?: SavedQrRecord[];
  scanHistory?: DecodedQrRecord[];
  publicShortLinks?: PublicShortLinkRecord[];
}

export function importLocalBackup(raw: unknown): ImportedBackupResult {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Invalid backup JSON file.');
  }
  const obj = raw as Record<string, unknown>;
  const result: ImportedBackupResult = {};

  if (obj.branding && typeof obj.branding === 'object') {
    const b = obj.branding as Partial<StudioBranding>;
    result.branding = saveBranding({
      appName: typeof b.appName === 'string' ? b.appName : DEFAULT_BRANDING.appName,
      logoDataUrl: typeof b.logoDataUrl === 'string' ? b.logoDataUrl : null,
      faviconDataUrl: typeof b.faviconDataUrl === 'string' ? b.faviconDataUrl : null,
    });
  }
  if (Array.isArray(obj.savedImages)) {
    const imgs = obj.savedImages.slice(0, 12) as GeneratedImageRecord[];
    safeWriteJson(KEYS.images, imgs);
    result.savedImages = imgs;
  }
  if (Array.isArray(obj.savedQrCodes)) {
    const qrs = obj.savedQrCodes.slice(0, 40) as SavedQrRecord[];
    safeWriteJson(KEYS.qrSaved, qrs);
    result.savedQrCodes = qrs;
  }
  if (Array.isArray(obj.scanHistory)) {
    const scans = obj.scanHistory.slice(0, 50) as DecodedQrRecord[];
    safeWriteJson(KEYS.qrScans, scans);
    result.scanHistory = scans;
  }
  if (Array.isArray(obj.publicShortLinks)) {
    const links = obj.publicShortLinks.slice(0, 50) as PublicShortLinkRecord[];
    safeWriteJson(KEYS.publicLinks, links);
    result.publicShortLinks = links;
  }

  return result;
}

export const DEFAULT_WEDDING_ALBUM_URL = 'https://photos.app.goo.gl/3ErkiRkZWjmzrqkz8';

export const DEFAULT_WEDDING_GALLERY_ITEMS: WeddingGalleryPhoto[] = [
  {
    url: 'https://lh3.googleusercontent.com/pw/AP1GczPvdLChXZzgZaqyXtOEKIzNq_zEvcg_n4wSHh2P0FIAPOX3oKgjyCy464XV80QoOxWIJ73xrIqHb3hym8uu8a7n3ADpzb4GlBwk-yo1djdfvQeS6cQ',
    folder: '2-Pelamin',
    caption: 'Pelamin bertema biru dan merah jambu',
    width: 1476,
    height: 1066,
  },
  {
    url: 'https://lh3.googleusercontent.com/pw/AP1GczOpsqCds-TU5ikBsqP6Vw4hwCmlGD4zAdmct1xZ_a7IGUHNop-OGKiUcBSQpQSH747jzomrpVrz2jte_6rm_dMRuDE2Wa-qayCoVeHeyOmN4RxmZZM',
    folder: '1-Dewan',
    caption: 'Dewan dengan karpet laluan ke pelamin',
    width: 1448,
    height: 1086,
  },
  {
    url: 'https://lh3.googleusercontent.com/pw/AP1GczPOVv5FR5YJcj8dTgY6zy4upZwoS-tRUbIKY7lBDgwWCGGOSWnY8xCrTCh1U9i4trDrhC9W9DkBuC1Dy3eMQtCd1UFWpmNDzmXXANDGhrnUEeiOZvk',
    folder: '3-Pintu-Gerbang',
    caption: 'Pintu gerbang berhias bunga',
    width: 810,
    height: 1080,
  },
  {
    url: 'https://lh3.googleusercontent.com/pw/AP1GczM-VuzILZnVi9eFuI3RG7Gxzar2fAeqEr8dMJxbqqcBD3tHr7hCnM__9djF7v9xD23dQc72jv74TXZlW5G3kY-PLvWN-RZi9ZooCmRyBWqL7V3xQek',
    folder: '1-Dewan',
    caption: 'Hiasan meja makan berhampiran pelamin',
    width: 810,
    height: 1080,
  },
  {
    url: 'https://lh3.googleusercontent.com/pw/AP1GczOujd8PxxsYBYDr13OkqGVY9Yb-C4AuII4wq-673URmB2510FjK61TFZOIXQXhIeBn8M0OxSU6hq85Hom7IjxdknZbVwAOJ5puksGfhYDA4SUwI734',
    folder: '1-Dewan',
    caption: 'Susunan meja bulat menghadap pelamin',
    width: 1600,
    height: 1200,
  },
  {
    url: 'https://lh3.googleusercontent.com/pw/AP1GczMc688bfs7Pb4yQW7Fgn6_swkbDFyx1jx5lQtT0zYrnk9BTRpaDKOxZ4V-pX39ldfI9zvkkZyD0cyMb2xBDH33umDrIazRjt32_ukKaBjR4uhRXrWA',
    folder: '4-Katering',
    caption: 'Hidangan bufet dan buah-buahan',
    width: 1200,
    height: 1600,
  },
  {
    url: 'https://lh3.googleusercontent.com/pw/AP1GczPiF-gZcUJzrbgODM-0alg-N0ux11UDcIRt0XiIE-UM_HY5oO-0jAkjoNr-WQSB0XDk_MrPHBkNJBi_m2fXmAj7vaDaYD6OlmIJVacDYFLaX01D6RQ',
    folder: '4-Katering',
    caption: 'Kek pengantin',
    width: 1200,
    height: 1600,
  },
  {
    url: 'https://lh3.googleusercontent.com/pw/AP1GczP9tmD7sGtrmSgYDCiBj8yYGvkPLSz4ON-7KRZQ4OSYKdHzMwH3vCk98yai4oRrDxqhSxjzk5r4x2J9w5MQUMVoTIuPwmWiHxvVP4yKzdW4eE-jF4w',
    folder: '2-Pelamin',
    caption: 'Susunan hantaran di pelamin',
    width: 1600,
    height: 1200,
  },
  {
    url: 'https://lh3.googleusercontent.com/pw/AP1GczOlOB8YLl8PqNVh3AAvC2t8mLFvJQ56b_PPbHqNwzyUzP85YqNUAJFB9hSIo6KrbYZEaB4_ueBjMNRDp3MOB_rKkmtAojDe7xnjkrcwV5fEFiXJyQc',
    folder: '3-Pintu-Gerbang',
    caption: 'Pintu gerbang dan laluan pengantin',
    width: 1448,
    height: 1086,
  },
  {
    url: 'https://lh3.googleusercontent.com/pw/AP1GczPGorpjE4i5GaXJzcsQ5XGgG19-nMqkUl4VsmgN8a8T-DeOV7RjSPul55YReC8fRkZGPr90Ds4_ZE3bM_9Lqn7I_bo_VrDFBiONIghaIpce7gwdHqA',
    folder: '4-Katering',
    caption: 'Bufet menu utama',
    width: 810,
    height: 1080,
  },
  {
    url: 'https://lh3.googleusercontent.com/pw/AP1GczMXDigxYh8LT7USahNnePs0BSlS_v7vabYOUrc_qEfxN2e3y8LtV9JM_mniGhzmkdAVKSrJIFIzU7QdiIcg2aYqmfxEMHXF4KqNvQSYwZeVRhIic0A',
    folder: '1-Dewan',
    caption: 'Ruang dewan yang luas untuk tetamu',
    width: 1280,
    height: 960,
  },
  {
    url: 'https://lh3.googleusercontent.com/pw/AP1GczP1QzcpOELmz454treaJDKHbXhRyI2YLlqNx5JP94AnyHELF0H1fuFL0KMQvrZYwrcme6AKHL9-B9OzvFWg1PEZVXtzasls1tPSqhdw6JlUf2sxU10',
    folder: '1-Dewan',
    caption: 'Susunan meja dan kerusi bertema kelabu',
    width: 1600,
    height: 1200,
  },
  {
    url: 'https://lh3.googleusercontent.com/pw/AP1GczO3ujTJfVeEGDdhzAOF18ILfxuUWFMl8tZJJ8q0_h3n60vdlBezhGo2QrsBPtYKGK8zxqfJC4Ywr8HHwdr4BeunHHGYjmiRUziLsrkv_Nze21hnweU',
    folder: '1-Dewan',
    caption: 'Susunan meja bertema kuning keemasan',
    width: 1280,
    height: 960,
  },
  {
    url: 'https://lh3.googleusercontent.com/pw/AP1GczNOYjmtAtiSr6_eHDhxYzjDvpPyhZMWScmc--AnlME-hymrFkYxYWwargFW1kVG4RhR9OtM5VUCpWwTn_d5RHsO8pExccAqFN82x4CsvwLxf-tSJdQ',
    folder: '1-Dewan',
    caption: 'Dewan bertema kuning keemasan',
    width: 1600,
    height: 1200,
  },
  {
    url: 'https://lh3.googleusercontent.com/pw/AP1GczOLxlNK8E7Gk8k8QZdXiDEOy_88doIZWF1sTBKJuF02KFTtEF340vVYMyIWuIT7YGsdsPFjVZoNIXI5Qtbx-OFIaUvPDjYSNaNe437_ASOrR6Qh-7I',
    folder: '1-Dewan',
    caption: 'Laluan pengantin dan meja hidangan',
    width: 1600,
    height: 901,
  },
  {
    url: 'https://lh3.googleusercontent.com/pw/AP1GczPhoUGldk8W3_gjQ8xMmeP06feYl1A7tzO0Xq6tp8BigyMCtYONymLxI3C_sESXgwh4EiWAwijjQw-bC2UCiyAUschiNnujCaRfaW_BM-fm11WEJ6c',
    folder: '1-Dewan',
    caption: 'Pandangan dewan ke arah pintu masuk',
    width: 1600,
    height: 1200,
  },
  {
    url: 'https://lh3.googleusercontent.com/pw/AP1GczOnIQVZ3Mii_iq852a2gOr-J8994o-gCrAjiRrIhNi5X8qDNGDLlAtXtDT40PltXPeyhkicDYIQK57GmEB6lXNmg0--U4tbkd3fhjOP9e_JjzxLxhM',
    folder: '1-Dewan',
    caption: 'Siling berlampu dan ruang dewan',
    width: 1600,
    height: 1200,
  },
  {
    url: 'https://lh3.googleusercontent.com/pw/AP1GczMS3wMR47uCkDZBl2DAez_0-FZw3eK81sVJ4gOCqk0x1luXTqx16HaW5K_jioNK1UnNC-8GUMGwt6b3nJSIQUh8Kq4X-Xk_gnZrcm1NncD4ufWiui0',
    folder: '2-Pelamin',
    caption: 'Pelamin dengan hiasan bunga dan rama-rama',
    width: 1448,
    height: 1086,
  },
  {
    url: 'https://lh3.googleusercontent.com/pw/AP1GczNvPvn8ZqjQrynebHT8Tu9VOr7GhrB7TPgMDYo2u-QrTPyLnBZ35qeyTGmp8GKUskhwVzutZ6TNEIi63JsKJ1YJZixw8ziN33e-9qp7przyp-e5Z8E',
    folder: '2-Pelamin',
    caption: 'Hiasan bunga dan hantaran di pelamin',
    width: 810,
    height: 1080,
  },
  {
    url: 'https://lh3.googleusercontent.com/pw/AP1GczN1EGB-vtBNqORJf__weH_jE6Wi8-jRIaCAX2G1fu4CAlMXJIKNyoJaHmbnVfOtFwLVz3rxsuWJ4kmptT0wqRV-5EjM5MDgsKYTHVWJJywn99Ozihc',
    folder: '2-Pelamin',
    caption: 'Hantaran pengantin',
    width: 1600,
    height: 1200,
  },
  {
    url: 'https://lh3.googleusercontent.com/pw/AP1GczM0aHAbqeLLiUj0t9hEybntPb7uiiqcrlPix2-9KTzvMdlp_EPBBhu5qiou2CDGBKJXSGQv-p1Af6-YBUoT_AiV_UkBUrcAHcVU5R4qPYN32c_NPyk',
    folder: '2-Pelamin',
    caption: 'Gubahan hantaran di hadapan pelamin',
    width: 1080,
    height: 810,
  },
  {
    url: 'https://lh3.googleusercontent.com/pw/AP1GczMfF9xUz-kUgSSfjZxhFxdZICW40cj55Fn1JVWlcubI6KnsHQGbVBCnPssMuOZKw0cg5PU-1U_10I10zANzZYnD4LkYclNvedoFh2f4fIPq0IJpFMc',
    folder: '2-Pelamin',
    caption: 'Hantaran di sisi pelamin',
    width: 1080,
    height: 810,
  },
  {
    url: 'https://lh3.googleusercontent.com/pw/AP1GczMH9edQrdMvAHKfJR2gPzVniR1js8xnOcQNMyHcBFjdDgqx5B3luQKgu77iNGDAoW6No0SP85h_iV1ee8nhh3p_rqciG14uBn_nJAgoqy6w28TIWA8',
    folder: '4-Katering',
    caption: 'Kaunter hidangan dan minuman',
    width: 1200,
    height: 1600,
  },
  {
    url: 'https://lh3.googleusercontent.com/pw/AP1GczMVdjIsEOaDwfovokJqdkunbMvVswsprUu9HhSDtk9_QyhvMRP26njwWxKkhspF7TR3s7-InDAqwwAsHrkwTQJ_oxkNlZpzbWpqL0V1s8oW7zgRRDs',
    folder: '5-Majlis',
    caption: 'Pengantin memotong kek',
    width: 1200,
    height: 1600,
  },
  {
    url: 'https://lh3.googleusercontent.com/pw/AP1GczM27dpB1kB9kezORuF5ExKDv3JUmuLvKNuEnIcj_Ueu4A92slsIf39i53oQ9XqvZ1Zok6Tz68k-WglY6SaHPhiKH8WdhmAvs0WmRDuoowgGlyxC1w8',
    folder: '5-Majlis',
    caption: 'Pengantin di pintu gerbang',
    width: 1600,
    height: 1200,
  },
  {
    url: 'https://lh3.googleusercontent.com/pw/AP1GczPFEPnEOfLwOc736UEDumqS_Og1d_cUxB4UHmV04H-8tJFyIYqz6AZ8whbcpjRhCXKE9O60fzpLf5U8v-dazAZN-n18aDAJcK7aWWb7NVLKDJspdMk',
    folder: '5-Majlis',
    caption: 'Makan beradab pengantin',
    width: 1600,
    height: 1200,
  },
  {
    url: 'https://lh3.googleusercontent.com/pw/AP1GczPrkiIcG85xvgtaIKQzYNd6gMVa823p9bWp3R0hz_eEYrZ9x78KKFK9XX44xR1T6ZcKk99xxZIcfdjPYkvmrYkbzG2EQRrO71i8e5PHyZWcF6dMpNU',
    folder: '5-Majlis',
    caption: 'Majlis akad nikah',
    width: 810,
    height: 1080,
  },
  {
    url: 'https://lh3.googleusercontent.com/pw/AP1GczMmf0q1XswCaj8LyWq_n17brHJFBUq7KxkBnerRRM67P1byMQEmXprXPvoD28aOrYfAWsAew9e_3uJEN9yxf_itNegWUPrsp9WSrwXmoqjI6ETvuKU',
    folder: '5-Majlis',
    caption: 'Upacara akad nikah',
    width: 810,
    height: 1080,
  },
  {
    url: 'https://lh3.googleusercontent.com/pw/AP1GczMjOuq0Wivdn7knoEUSfEI4Uj9VMPz-tf9mEoN2VWAiPHumHDyW0gQ2G70QJ8-Azu_XRdvVNR5pTyS1veNZkTHSG34qWarEFE-7nMqLeR3ZIjbBzdk',
    folder: '5-Majlis',
    caption: 'Paluan kompang mengiringi majlis',
    width: 1600,
    height: 1200,
  },
  {
    url: 'https://lh3.googleusercontent.com/pw/AP1GczNWwga3U2cYR6vBVBMMnx4-ejnewkbIyDiLUG5p_WUB7k0XzkEarta-9Izdzm0plQF9anIy2YwlcgM4bKDFul2ee8nFeL94EaSxBOuwyfGvzL5bsvY',
    folder: '5-Majlis',
    caption: 'Persembahan paluan kompang',
    width: 1600,
    height: 1200,
  },
  {
    url: 'https://lh3.googleusercontent.com/pw/AP1GczOJ1w3faToW4uHUV7BD_uoziXOhDEbh_-agf7yoHwroL8xsbaZrnCZHiH0m7TjbVwI6HJ0x_oJWA2YroQH2oKfGFi7_iU67bFtRBp6uOfq4_Ew4KKQ',
    folder: '5-Majlis',
    caption: 'Sesi bergambar di pelamin',
    width: 1200,
    height: 1600,
  },
  {
    url: 'https://lh3.googleusercontent.com/pw/AP1GczNlrFmS4rQ_IRBUa0S1ZXbMWarMWZjhwZJ3TWkOBqwOrSNfeAV3U0C2TrYvYoHADmNoTfrs-ohpDbD4nIGtVDkt0ZKkUOmKmrU1jyn_jvOSXJeJyT4',
    folder: '5-Majlis',
    caption: 'Persiapan hantaran',
    width: 810,
    height: 1080,
  },
  {
    url: 'https://lh3.googleusercontent.com/pw/AP1GczNz7N5nWx13vKv7aJ-QsGyi096TkdyH4DeDs4g7LMenTCQZWGNE2AfgPsZ9Qz6Sg0WQ5BPUwhS6fMrJge-dVo6YVOUEE1G1RFmXPTNv2vHCPTkdrh8',
    folder: '5-Majlis',
    caption: 'Tetamu menikmati jamuan',
    width: 1600,
    height: 1200,
  },
  {
    url: 'https://lh3.googleusercontent.com/pw/AP1GczMED2R0ykuEnTcH_gyXPOhu-tiYv_WdxYwfFgVP1Q_1esGAqdAeoVtVEPsctg5Bf3k2dOFZXSybW9waMrqEtk4motxRZmzxVPJGwa40WHiRpFi1pqM',
    folder: '5-Majlis',
    caption: 'Suasana majlis yang meriah',
    width: 1600,
    height: 1200,
  },
  {
    url: 'https://lh3.googleusercontent.com/pw/AP1GczNYZATuj0UM2--Z4xrnhhG4LjtFYdXRS5ppN1KjTAPLuTSpYzg1Qgu9mQO2opC3qIKaqlgZa22r1pJEZo1Q2h2Ki20_G9k_ngpGy59PL20Gq1QD_Q4',
    folder: '5-Majlis',
    caption: 'Tetamu meraikan majlis',
    width: 1600,
    height: 1200,
  },
  {
    url: 'https://lh3.googleusercontent.com/pw/AP1GczOWckYP9gG9AJYT9hhOguWc8KvIC0dXXG2EMMSTE9vBsQ14S8mbg1G9U7vK_dZHf8hjOcPsPEnM_ReX2BnzoKharJGfOpt1W1XauX9aO-_5J8GLJqY',
    folder: '5-Majlis',
    caption: 'Kehadiran tetamu di dewan',
    width: 1600,
    height: 1200,
  },
  {
    url: 'https://lh3.googleusercontent.com/pw/AP1GczPzMgJ5Ptl4OCSWLZaFzMzkMowDrwwrzSYXfoYLNargJmmDVcagqSKkJf_YyWCbL_HjcGr5IzlO7SLJrmOa_7ZVu8ShtfOt8L2kPmLD2Q2YUG1fCIk',
    folder: '5-Majlis',
    caption: 'Suasana majlis di dewan',
    width: 1600,
    height: 1200,
  },
  {
    url: 'https://lh3.googleusercontent.com/pw/AP1GczNN7Z6rGK1_ZefrTk7yyGKOVm9b81OtvCa3QdYolWp4fPCOt9G0rSYN294VbRnVv874ZTP8PtJ9VlUaLqYgtSE4tTdQ4prwstFwYhoXWu9y8sqS4ZQ',
    folder: '1-Dewan',
    caption: '',
    width: 941,
    height: 1672,
  },
];

export const DEFAULT_WEDDING_PHOTOS: string[] = DEFAULT_WEDDING_GALLERY_ITEMS.map(
  (item) => item.url
);

export const DEFAULT_HALL_PRICING: HallPricingConfig = {
  venue: 'Dewan Besar Masjid Putra Nilai',
  waNumber: '60193033770',
  hall8: 4800,
  hall4: 3600,
  pelamin: 1700,
  pa: 100,
  extraHour: 600,
  maxExtra: 2,
  emcee: 600,
  photo: 950,
  packages: [
    { pax: 200, rate: 22, big: false },
    { pax: 300, rate: 22, big: false },
    { pax: 400, rate: 19, big: false },
    { pax: 500, rate: 17, big: false },
    { pax: 600, rate: 17, big: true },
    { pax: 800, rate: 17, big: true },
    { pax: 1000, rate: 17, big: true },
  ],
};

export function loadHallPricingConfig(): HallPricingConfig {
  const stored = safeReadJson<Partial<HallPricingConfig>>(KEYS.hallPricing, DEFAULT_HALL_PRICING);
  const storedWa = stored.waNumber?.trim();
  const resolvedWa =
    !storedWa || storedWa === '60123456789' ? DEFAULT_HALL_PRICING.waNumber : storedWa;
  return {
    venue: stored.venue?.trim() || DEFAULT_HALL_PRICING.venue,
    waNumber: resolvedWa,
    hall8: typeof stored.hall8 === 'number' && stored.hall8 >= 0 ? stored.hall8 : DEFAULT_HALL_PRICING.hall8,
    hall4: typeof stored.hall4 === 'number' && stored.hall4 >= 0 ? stored.hall4 : DEFAULT_HALL_PRICING.hall4,
    pelamin: typeof stored.pelamin === 'number' && stored.pelamin >= 0 ? stored.pelamin : DEFAULT_HALL_PRICING.pelamin,
    pa: typeof stored.pa === 'number' && stored.pa >= 0 ? stored.pa : DEFAULT_HALL_PRICING.pa,
    extraHour: typeof stored.extraHour === 'number' && stored.extraHour >= 0 ? stored.extraHour : DEFAULT_HALL_PRICING.extraHour,
    maxExtra: typeof stored.maxExtra === 'number' && stored.maxExtra >= 0 ? stored.maxExtra : DEFAULT_HALL_PRICING.maxExtra,
    emcee: typeof stored.emcee === 'number' && stored.emcee >= 0 ? stored.emcee : DEFAULT_HALL_PRICING.emcee,
    photo: typeof stored.photo === 'number' && stored.photo >= 0 ? stored.photo : DEFAULT_HALL_PRICING.photo,
    packages:
      Array.isArray(stored.packages) && stored.packages.length > 0
        ? stored.packages.map((p, idx) => ({
            pax: typeof p.pax === 'number' && p.pax > 0 ? p.pax : (DEFAULT_HALL_PRICING.packages[idx]?.pax ?? 500),
            rate: typeof p.rate === 'number' && p.rate >= 0 ? p.rate : (DEFAULT_HALL_PRICING.packages[idx]?.rate ?? 17),
            big: typeof p.big === 'boolean' ? p.big : (DEFAULT_HALL_PRICING.packages[idx]?.big ?? false),
          }))
        : DEFAULT_HALL_PRICING.packages,
  };
}

export function saveHallPricingConfig(config: HallPricingConfig): HallPricingConfig {
  safeWriteJson(KEYS.hallPricing, config);
  return config;
}

export function resetHallPricingConfig(): HallPricingConfig {
  try {
    localStorage.removeItem(KEYS.hallPricing);
  } catch {
    // Ignore
  }
  return DEFAULT_HALL_PRICING;
}

