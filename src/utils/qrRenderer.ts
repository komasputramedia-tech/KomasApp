import QRCode from 'qrcode';
import type {
  DecodedQrRecord,
  QrDesignConfig,
  QrPayloadFields,
  QrPayloadType,
} from '../types/studio';

export function buildQrPayload(type: QrPayloadType, fields: QrPayloadFields): string {
  switch (type) {
    case 'url':
      return fields.url.trim();
    case 'text':
      return fields.text;
    case 'wifi': {
      const escapeWifi = (v: string) => v.replace(/([\\;,:"])/g, '\\$1');
      const ssid = escapeWifi(fields.wifiSsid.trim());
      const pass =
        fields.wifiEncryption === 'nopass' ? '' : escapeWifi(fields.wifiPassword);
      const hidden = fields.wifiHidden ? 'true' : 'false';
      return `WIFI:T:${fields.wifiEncryption};S:${ssid};P:${pass};H:${hidden};;`;
    }
    case 'vcard': {
      const lines = [
        'BEGIN:VCARD',
        'VERSION:3.0',
        `N:${fields.vcardLastName.trim()};${fields.vcardFirstName.trim()};;;`,
        `FN:${`${fields.vcardFirstName.trim()} ${fields.vcardLastName.trim()}`.trim()}`,
      ];
      if (fields.vcardOrg.trim()) lines.push(`ORG:${fields.vcardOrg.trim()}`);
      if (fields.vcardPhone.trim()) lines.push(`TEL;TYPE=CELL:${fields.vcardPhone.trim()}`);
      if (fields.vcardEmail.trim()) lines.push(`EMAIL:${fields.vcardEmail.trim()}`);
      if (fields.vcardUrl.trim()) lines.push(`URL:${fields.vcardUrl.trim()}`);
      lines.push('END:VCARD');
      return lines.join('\n');
    }
    case 'email': {
      const params = new URLSearchParams();
      if (fields.emailSubject.trim()) params.set('subject', fields.emailSubject.trim());
      if (fields.emailBody.trim()) params.set('body', fields.emailBody.trim());
      const query = params.toString();
      return `mailto:${fields.emailTo.trim()}${query ? `?${query}` : ''}`;
    }
    case 'phone':
      return `tel:${fields.phoneNumber.trim()}`;
    case 'geo':
      return `geo:${fields.geoLat.trim() || '0'},${fields.geoLng.trim() || '0'}`;
    default:
      return '';
  }
}

export interface ParsedQrPayload {
  kind: DecodedQrRecord['kind'];
  label: string;
  summary: string;
  details: Array<{ key: string; value: string }>;
}

export function parseDecodedPayload(raw: string): ParsedQrPayload {
  const trimmed = raw.trim();

  if (/^https?:\/\//i.test(trimmed)) {
    let host = trimmed;
    try {
      host = new URL(trimmed).hostname;
    } catch {
      // Keep raw
    }
    return {
      kind: 'url',
      label: 'Website URL',
      summary: host,
      details: [
        { key: 'Destination', value: trimmed },
        { key: 'Domain', value: host },
      ],
    };
  }

  if (trimmed.toUpperCase().startsWith('WIFI:')) {
    const body = trimmed.slice(5);
    const getTag = (tag: string) => {
      const match = body.match(new RegExp(`${tag}:((?:\\\\.|[^;])*)`));
      return match ? match[1].replace(/\\([\\;,:"])/g, '$1') : '';
    };
    const ssid = getTag('S') || '(Unnamed Network)';
    const encryption = getTag('T') || 'Open';
    const password = getTag('P');
    const hidden = getTag('H') === 'true' ? 'Yes' : 'No';
    return {
      kind: 'wifi',
      label: 'Wi-Fi Network',
      summary: ssid,
      details: [
        { key: 'Network (SSID)', value: ssid },
        { key: 'Security', value: encryption === 'nopass' ? 'Open (No Password)' : encryption },
        { key: 'Password', value: password || '(None)' },
        { key: 'Hidden SSID', value: hidden },
      ],
    };
  }

  if (trimmed.toUpperCase().includes('BEGIN:VCARD')) {
    const getLine = (prefix: string) => {
      const regex = new RegExp(`^${prefix}(?:;[^:]*)?:(.*)$`, 'im');
      const match = trimmed.match(regex);
      return match ? match[1].trim() : '';
    };
    const fn = getLine('FN') || getLine('N').replace(/;/g, ' ').trim() || 'Contact Card';
    const org = getLine('ORG');
    const tel = getLine('TEL');
    const email = getLine('EMAIL');
    const url = getLine('URL');
    const details: Array<{ key: string; value: string }> = [{ key: 'Name', value: fn }];
    if (org) details.push({ key: 'Organization', value: org });
    if (tel) details.push({ key: 'Phone', value: tel });
    if (email) details.push({ key: 'Email', value: email });
    if (url) details.push({ key: 'Website', value: url });
    return {
      kind: 'vcard',
      label: 'Contact vCard',
      summary: fn,
      details,
    };
  }

  if (/^mailto:/i.test(trimmed)) {
    const withoutScheme = trimmed.slice(7);
    const [to, query = ''] = withoutScheme.split('?');
    const params = new URLSearchParams(query);
    const details: Array<{ key: string; value: string }> = [{ key: 'Recipient', value: to }];
    if (params.get('subject')) details.push({ key: 'Subject', value: params.get('subject')! });
    if (params.get('body')) details.push({ key: 'Message', value: params.get('body')! });
    return {
      kind: 'email',
      label: 'Email Draft',
      summary: to,
      details,
    };
  }

  if (/^tel:/i.test(trimmed)) {
    const num = trimmed.slice(4);
    return {
      kind: 'phone',
      label: 'Phone Number',
      summary: num,
      details: [{ key: 'Telephone', value: num }],
    };
  }

  if (/^geo:/i.test(trimmed)) {
    const coords = trimmed.slice(4).split('?')[0];
    return {
      kind: 'geo',
      label: 'Geographic Coordinates',
      summary: coords,
      details: [{ key: 'Latitude, Longitude', value: coords }],
    };
  }

  if (
    (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
    (trimmed.startsWith('[') && trimmed.endsWith(']'))
  ) {
    try {
      const parsed = JSON.parse(trimmed);
      return {
        kind: 'json',
        label: 'JSON Payload',
        summary: `${Object.keys(parsed).length} top-level entries`,
        details: [{ key: 'Formatted JSON', value: JSON.stringify(parsed, null, 2) }],
      };
    } catch {
      // Fall through to text
    }
  }

  return {
    kind: 'text',
    label: 'Plain Text',
    summary: trimmed.slice(0, 64),
    details: [{ key: 'Content', value: trimmed }],
  };
}

function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return { r, g, b };
  }
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return { r, g, b };
  }
  return null;
}

function relativeLuminance({ r, g, b }: { r: number; g: number; b: number }): number {
  const channel = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function getContrastRatio(fgHex: string, bgHex: string): number {
  const fg = hexToRgb(fgHex);
  const bg = hexToRgb(bgHex);
  if (!fg || !bg) return 1;
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

export function ensureContrastHex(fgHex: string, bgHex: string, targetRatio = 6.5): string {
  const fg = hexToRgb(fgHex);
  const bg = hexToRgb(bgHex);
  if (!fg || !bg) return '#0F172A';
  if (getContrastRatio(fgHex, bgHex) >= targetRatio) return fgHex;

  const bgLum = relativeLuminance(bg);
  const darken = bgLum > 0.4;
  const toHex = (r: number, g: number, b: number) =>
    `#${[r, g, b].map((n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0')).join('')}`.toUpperCase();

  for (let step = 1; step <= 40; step += 1) {
    const t = step / 40;
    const r = darken ? fg.r * (1 - t) : fg.r + (255 - fg.r) * t;
    const g = darken ? fg.g * (1 - t) : fg.g + (255 - fg.g) * t;
    const b = darken ? fg.b * (1 - t) : fg.b + (255 - fg.b) * t;
    const candidate = toHex(r, g, b);
    if (getContrastRatio(candidate, bgHex) >= targetRatio) {
      return candidate;
    }
  }
  return darken ? '#0F172A' : '#F8FAFC';
}

function isInFinderZone(row: number, col: number, count: number): boolean {
  const topLeft = row < 7 && col < 7;
  const topRight = row < 7 && col >= count - 7;
  const bottomLeft = row >= count - 7 && col < 7;
  return topLeft || topRight || bottomLeft;
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawFinderEyeCanvas(
  ctx: CanvasRenderingContext2D,
  startX: number,
  startY: number,
  cellSize: number,
  eyeShape: QrDesignConfig['eyeShape'],
  eyeFill: string | CanvasGradient,
  bgColor: string,
  transparentBg: boolean
) {
  const outerSize = 7 * cellSize;
  const innerCutout = 5 * cellSize;
  const centerDot = 3 * cellSize;

  const outerR =
    eyeShape === 'circle' ? outerSize / 2 : eyeShape === 'rounded' ? cellSize * 1.6 : 0;
  const innerR =
    eyeShape === 'circle' ? innerCutout / 2 : eyeShape === 'rounded' ? cellSize * 1.0 : 0;
  const dotR =
    eyeShape === 'circle' ? centerDot / 2 : eyeShape === 'rounded' ? cellSize * 0.75 : 0;

  // Outer 7x7 ring
  ctx.save();
  ctx.fillStyle = eyeFill;
  drawRoundedRectPath(ctx, startX, startY, outerSize, outerSize, outerR);
  ctx.fill();

  // Middle 5x5 cutout
  if (transparentBg) {
    ctx.globalCompositeOperation = 'destination-out';
    drawRoundedRectPath(
      ctx,
      startX + cellSize,
      startY + cellSize,
      innerCutout,
      innerCutout,
      innerR
    );
    ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
  } else {
    ctx.fillStyle = bgColor;
    drawRoundedRectPath(
      ctx,
      startX + cellSize,
      startY + cellSize,
      innerCutout,
      innerCutout,
      innerR
    );
    ctx.fill();
  }

  // Center 3x3 solid core
  ctx.fillStyle = eyeFill;
  drawRoundedRectPath(
    ctx,
    startX + 2 * cellSize,
    startY + 2 * cellSize,
    centerDot,
    centerDot,
    dotR
  );
  ctx.fill();
  ctx.restore();
}

export function resolveQrCaptionText(
  payload: string,
  config: QrDesignConfig
): string {
  const format = config.captionFormat ?? 'clean-url';
  if (format === 'custom') {
    return (config.captionText ?? '').trim();
  }

  const trimmed = payload.trim();
  if (!trimmed) return '';

  if (format === 'full-payload') {
    return trimmed.replace(/\s+/g, ' ');
  }

  // 'clean-url' format: concise human-readable destination
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const u = new URL(trimmed);
      const host = u.hostname.replace(/^www\./i, '');
      const port = u.port ? `:${u.port}` : '';
      const path = u.pathname === '/' ? '' : u.pathname;
      const query = u.search && u.search.length <= 16 ? u.search : '';
      const clean = `${host}${port}${path}${query}`;
      return clean.length > 46 ? `${clean.slice(0, 45)}…` : clean;
    } catch {
      const stripped = trimmed.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '');
      return stripped.length > 46 ? `${stripped.slice(0, 45)}…` : stripped;
    }
  }

  if (trimmed.toUpperCase().startsWith('WIFI:')) {
    const match = trimmed.match(/S:((?:\\.|[^;])*)/);
    const ssid = match ? match[1].replace(/\\([\\;,:"])/g, '$1') : 'Wi-Fi';
    return `Wi-Fi: ${ssid}`;
  }

  if (trimmed.toUpperCase().includes('BEGIN:VCARD')) {
    const fnMatch = trimmed.match(/^FN:(.*)$/im);
    return fnMatch ? fnMatch[1].trim() : 'Contact Card';
  }

  if (/^mailto:/i.test(trimmed)) {
    return trimmed.slice(7).split('?')[0];
  }

  if (/^tel:/i.test(trimmed)) {
    return trimmed.slice(4);
  }

  const oneLine = trimmed.replace(/\s+/g, ' ');
  return oneLine.length > 46 ? `${oneLine.slice(0, 45)}…` : oneLine;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export interface RenderedQrResult {
  moduleCount: number;
  version: number;
  svgMarkup: string;
}

export async function renderQrToCanvasAndSvg(
  canvas: HTMLCanvasElement,
  payload: string,
  config: QrDesignConfig
): Promise<RenderedQrResult> {
  const effectiveEcc = config.logoDataUrl ? 'H' : config.errorCorrection;
  const qr = QRCode.create(payload || ' ', {
    errorCorrectionLevel: effectiveEcc,
  });

  const count = qr.modules.size;
  const data = qr.modules.data;
  const totalModules = count + config.marginModules * 2;
  const size = config.sizePx;
  const cellSize = size / totalModules;
  const offset = config.marginModules * cellSize;

  const captionText = config.showCaption ? resolveQrCaptionText(payload, config) : '';
  const sizeMult =
    config.captionSize === 'lg' ? 0.135 : config.captionSize === 'sm' ? 0.085 : 0.11;
  const captionHeightPx = captionText ? Math.round(size * sizeMult) : 0;
  const totalHeightPx = size + captionHeightPx;

  canvas.width = size;
  canvas.height = totalHeightPx;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize 2D canvas context.');
  }

  ctx.clearRect(0, 0, size, totalHeightPx);

  if (!config.transparentBg) {
    ctx.fillStyle = config.bgColor;
    ctx.fillRect(0, 0, size, totalHeightPx);
  }

  let fgFill: string | CanvasGradient = config.fgColor;
  if (config.useGradient) {
    const rad = (config.gradientAngle * Math.PI) / 180;
    const cx = size / 2;
    const cy = size / 2;
    const dx = Math.cos(rad) * (size / 2);
    const dy = Math.sin(rad) * (size / 2);
    const grad = ctx.createLinearGradient(cx - dx, cy - dy, cx + dx, cy + dy);
    grad.addColorStop(0, config.fgColor);
    grad.addColorStop(1, config.fgGradientColor);
    fgFill = grad;
  }

  // Compute center logo exclusion box in module coordinates if logo exists
  const logoRatio = config.logoDataUrl ? config.logoSizePct / 100 : 0;
  const logoSizePx = size * logoRatio;
  const logoTotalPx = logoSizePx + config.logoPaddingPx * 2;
  const logoMin = size / 2 - logoTotalPx / 2;
  const logoMax = size / 2 + logoTotalPx / 2;

  ctx.fillStyle = fgFill;

  for (let r = 0; r < count; r += 1) {
    for (let c = 0; c < count; c += 1) {
      if (!data[r * count + c]) continue;
      if (isInFinderZone(r, c, count)) continue;

      const x = offset + c * cellSize;
      const y = offset + r * cellSize;

      // Skip modules completely obscured behind center logo halo
      if (
        config.logoDataUrl &&
        x + cellSize > logoMin &&
        x < logoMax &&
        y + cellSize > logoMin &&
        y < logoMax
      ) {
        continue;
      }

      if (config.moduleShape === 'dots') {
        ctx.beginPath();
        ctx.arc(x + cellSize / 2, y + cellSize / 2, cellSize * 0.5, 0, Math.PI * 2);
        ctx.fill();
      } else if (config.moduleShape === 'rounded') {
        const pad = cellSize * 0.06;
        drawRoundedRectPath(
          ctx,
          x + pad,
          y + pad,
          cellSize - pad * 2,
          cellSize - pad * 2,
          cellSize * 0.28
        );
        ctx.fill();
      } else if (config.moduleShape === 'diamond') {
        const cx = x + cellSize / 2;
        const cy = y + cellSize / 2;
        const half = cellSize * 0.46;
        ctx.beginPath();
        ctx.moveTo(cx, cy - half);
        ctx.lineTo(cx + half, cy);
        ctx.lineTo(cx, cy + half);
        ctx.lineTo(cx - half, cy);
        ctx.closePath();
        ctx.fill();
      } else {
        // Slight +0.25px overlap prevents subpixel hairlines in browser scaling
        ctx.fillRect(x, y, cellSize + 0.35, cellSize + 0.35);
      }
    }
  }

  const eyeFill = config.eyeColor || fgFill;
  drawFinderEyeCanvas(
    ctx,
    offset,
    offset,
    cellSize,
    config.eyeShape,
    eyeFill,
    config.bgColor,
    config.transparentBg
  );
  drawFinderEyeCanvas(
    ctx,
    offset + (count - 7) * cellSize,
    offset,
    cellSize,
    config.eyeShape,
    eyeFill,
    config.bgColor,
    config.transparentBg
  );
  drawFinderEyeCanvas(
    ctx,
    offset,
    offset + (count - 7) * cellSize,
    cellSize,
    config.eyeShape,
    eyeFill,
    config.bgColor,
    config.transparentBg
  );

  // Draw optional center logo onto canvas
  if (config.logoDataUrl) {
    await new Promise<void>((resolve) => {
      const img = new Image();
      img.onload = () => {
        const lx = (size - logoSizePx) / 2;
        const ly = (size - logoSizePx) / 2;
        const pad = config.logoPaddingPx;
        if (!config.transparentBg) {
          ctx.fillStyle = config.bgColor;
          drawRoundedRectPath(
            ctx,
            lx - pad,
            ly - pad,
            logoSizePx + pad * 2,
            logoSizePx + pad * 2,
            Math.max(6, pad * 1.1)
          );
          ctx.fill();
        }
        ctx.save();
        drawRoundedRectPath(ctx, lx, ly, logoSizePx, logoSizePx, 8);
        ctx.clip();
        ctx.drawImage(img, lx, ly, logoSizePx, logoSizePx);
        ctx.restore();
        resolve();
      };
      img.onerror = () => resolve();
      img.src = config.logoDataUrl!;
    });
  }

  // Draw optional destination URL / caption beneath the QR matrix
  if (captionText && captionHeightPx > 0) {
    const baseFontRatio =
      config.captionSize === 'lg' ? 0.048 : config.captionSize === 'sm' ? 0.03 : 0.038;
    let fontPx = Math.max(12, Math.round(size * baseFontRatio));
    const maxWidth = size * 0.88;

    ctx.save();
    ctx.font = `600 ${fontPx}px "Plus Jakarta Sans", "DM Sans", ui-sans-serif, system-ui, sans-serif`;
    while (ctx.measureText(captionText).width > maxWidth && fontPx > 10) {
      fontPx -= 1;
      ctx.font = `600 ${fontPx}px "Plus Jakarta Sans", "DM Sans", ui-sans-serif, system-ui, sans-serif`;
    }

    ctx.fillStyle = config.fgColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const textY = size + captionHeightPx * 0.42;
    ctx.fillText(captionText, size / 2, textY, maxWidth);
    ctx.restore();
  }

  // Build crisp matching vector SVG markup
  const svgMarkup = buildSvgMarkup(count, data, config, captionText, captionHeightPx);

  return {
    moduleCount: count,
    version: qr.version,
    svgMarkup,
  };
}

function buildSvgMarkup(
  count: number,
  data: Uint8Array,
  config: QrDesignConfig,
  captionText: string,
  captionHeightPx: number
): string {
  const total = count + config.marginModules * 2;
  const off = config.marginModules;
  const captionSvgUnits =
    captionHeightPx > 0 ? (captionHeightPx / config.sizePx) * total : 0;
  const totalSvgHeight = total + captionSvgUnits;
  const totalHeightPx = config.sizePx + captionHeightPx;
  const fgRef = config.useGradient ? 'url(#kromaQrGrad)' : config.fgColor;
  const eyeRef = config.eyeColor || fgRef;

  const rad = (config.gradientAngle * Math.PI) / 180;
  const x1 = (50 - Math.cos(rad) * 50).toFixed(1);
  const y1 = (50 - Math.sin(rad) * 50).toFixed(1);
  const x2 = (50 + Math.cos(rad) * 50).toFixed(1);
  const y2 = (50 + Math.sin(rad) * 50).toFixed(1);

  const logoModules = config.logoDataUrl ? (total * config.logoSizePct) / 100 : 0;
  const padModules = config.logoDataUrl
    ? (config.logoPaddingPx / config.sizePx) * total
    : 0;
  const halfExcl = logoModules / 2 + padModules;
  const center = total / 2;

  const shapes: string[] = [];

  for (let r = 0; r < count; r += 1) {
    for (let c = 0; c < count; c += 1) {
      if (!data[r * count + c]) continue;
      if (isInFinderZone(r, c, count)) continue;

      const x = off + c;
      const y = off + r;

      if (
        config.logoDataUrl &&
        x + 1 > center - halfExcl &&
        x < center + halfExcl &&
        y + 1 > center - halfExcl &&
        y < center + halfExcl
      ) {
        continue;
      }

      if (config.moduleShape === 'dots') {
        shapes.push(
          `<circle cx="${(x + 0.5).toFixed(2)}" cy="${(y + 0.5).toFixed(2)}" r="0.50" />`
        );
      } else if (config.moduleShape === 'rounded') {
        shapes.push(
          `<rect x="${(x + 0.06).toFixed(2)}" y="${(y + 0.06).toFixed(2)}" width="0.88" height="0.88" rx="0.28" />`
        );
      } else if (config.moduleShape === 'diamond') {
        const cx = x + 0.5;
        const cy = y + 0.5;
        shapes.push(
          `<polygon points="${cx},${(cy - 0.46).toFixed(2)} ${(cx + 0.46).toFixed(2)},${cy} ${cx},${(cy + 0.46).toFixed(2)} ${(cx - 0.46).toFixed(2)},${cy}" />`
        );
      } else {
        shapes.push(`<rect x="${x}" y="${y}" width="1.02" height="1.02" />`);
      }
    }
  }

  const eyeSvg = (ex: number, ey: number) => {
    const outerRx = config.eyeShape === 'circle' ? 3.5 : config.eyeShape === 'rounded' ? 1.6 : 0;
    const innerRx = config.eyeShape === 'circle' ? 2.5 : config.eyeShape === 'rounded' ? 1.0 : 0;
    const dotRx = config.eyeShape === 'circle' ? 1.5 : config.eyeShape === 'rounded' ? 0.75 : 0;
    const innerBg = config.transparentBg ? 'none' : config.bgColor;
    // Use evenodd path or layered rects when bg isn't transparent
    if (config.transparentBg) {
      return `
        <g fill="${eyeRef}">
          <rect x="${ex}" y="${ey}" width="7" height="7" rx="${outerRx}" />
          <rect x="${ex + 2}" y="${ey + 2}" width="3" height="3" rx="${dotRx}" />
        </g>
      `;
    }
    return `
      <g>
        <rect x="${ex}" y="${ey}" width="7" height="7" rx="${outerRx}" fill="${eyeRef}" />
        <rect x="${ex + 1}" y="${ey + 1}" width="5" height="5" rx="${innerRx}" fill="${innerBg}" />
        <rect x="${ex + 2}" y="${ey + 2}" width="3" height="3" rx="${dotRx}" fill="${eyeRef}" />
      </g>
    `;
  };

  const logoSvg = config.logoDataUrl
    ? `
      ${
        !config.transparentBg
          ? `<rect x="${(center - halfExcl).toFixed(2)}" y="${(center - halfExcl).toFixed(2)}" width="${(halfExcl * 2).toFixed(2)}" height="${(halfExcl * 2).toFixed(2)}" rx="0.8" fill="${config.bgColor}" />`
          : ''
      }
      <image href="${config.logoDataUrl}" x="${(center - logoModules / 2).toFixed(2)}" y="${(center - logoModules / 2).toFixed(2)}" width="${logoModules.toFixed(2)}" height="${logoModules.toFixed(2)}" preserveAspectRatio="xMidYMid slice" />
    `
    : '';

  const captionSvg =
    captionText && captionSvgUnits > 0
      ? `<text x="${(total / 2).toFixed(2)}" y="${(total + captionSvgUnits * 0.42).toFixed(2)}" text-anchor="middle" dominant-baseline="central" fill="${config.fgColor}" font-family="'Plus Jakarta Sans', 'DM Sans', sans-serif" font-weight="600" font-size="${(
          (config.captionSize === 'lg' ? 0.048 : config.captionSize === 'sm' ? 0.03 : 0.038) *
          total
        ).toFixed(2)}">${escapeXml(captionText)}</text>`
      : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${totalSvgHeight.toFixed(2)}" width="${config.sizePx}" height="${totalHeightPx}" shape-rendering="geometricPrecision">
  ${
    config.useGradient
      ? `<defs><linearGradient id="kromaQrGrad" x1="${x1}%" y1="${y1}%" x2="${x2}%" y2="${y2}%"><stop offset="0%" stop-color="${config.fgColor}" /><stop offset="100%" stop-color="${config.fgGradientColor}" /></linearGradient></defs>`
      : ''
  }
  ${!config.transparentBg ? `<rect width="${total}" height="${totalSvgHeight.toFixed(2)}" fill="${config.bgColor}" />` : ''}
  <g fill="${fgRef}">
    ${shapes.join('\n    ')}
  </g>
  ${eyeSvg(off, off)}
  ${eyeSvg(off + count - 7, off)}
  ${eyeSvg(off, off + count - 7)}
  ${logoSvg}
  ${captionSvg}
</svg>`;
}
