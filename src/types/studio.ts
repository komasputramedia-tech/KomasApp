export type StudioPage =
  | 'home'
  | 'hall-gallery'
  | 'hall-calculator'
  | 'image-studio'
  | 'qr-generator'
  | 'qr-reader'
  | 'library'
  | 'settings'
  | 'operations'
  | 'plugin';

export type ImageSize = '1K' | '2K' | '4K';

export type AspectRatio = '1:1' | '4:3' | '16:9' | '3:4' | '9:16' | '3:2' | '2:3' | '21:9';

export interface GeneratedImageRecord {
  id: string;
  prompt: string;
  imageDataUrl: string;
  imageSize: ImageSize;
  aspectRatio: AspectRatio;
  createdAt: string;
  isShowcase?: boolean;
  title?: string;
}

export type QrPayloadType = 'url' | 'text' | 'wifi' | 'vcard' | 'email' | 'phone' | 'geo';

export type QrModuleShape = 'square' | 'rounded' | 'dots' | 'diamond';

export type QrEyeShape = 'square' | 'rounded' | 'circle';

export type QrErrorCorrection = 'L' | 'M' | 'Q' | 'H';

export interface QrPayloadFields {
  url: string;
  text: string;
  wifiSsid: string;
  wifiPassword: string;
  wifiEncryption: 'WPA' | 'WEP' | 'nopass';
  wifiHidden: boolean;
  vcardFirstName: string;
  vcardLastName: string;
  vcardOrg: string;
  vcardPhone: string;
  vcardEmail: string;
  vcardUrl: string;
  emailTo: string;
  emailSubject: string;
  emailBody: string;
  phoneNumber: string;
  geoLat: string;
  geoLng: string;
}

export interface QrDesignConfig {
  errorCorrection: QrErrorCorrection;
  sizePx: number;
  marginModules: number;
  moduleShape: QrModuleShape;
  eyeShape: QrEyeShape;
  fgColor: string;
  useGradient: boolean;
  fgGradientColor: string;
  gradientAngle: number;
  eyeColor: string;
  bgColor: string;
  transparentBg: boolean;
  logoDataUrl: string | null;
  logoSizePct: number;
  logoPaddingPx: number;
  showCaption?: boolean;
  captionFormat?: 'clean-url' | 'full-payload' | 'custom';
  captionText?: string;
  captionSize?: 'sm' | 'md' | 'lg';
}

export interface SavedQrRecord {
  id: string;
  label: string;
  payloadType: QrPayloadType;
  payload: string;
  previewDataUrl: string;
  design: QrDesignConfig;
  createdAt: string;
}

export interface DecodedQrRecord {
  id: string;
  payload: string;
  kind: 'url' | 'wifi' | 'vcard' | 'email' | 'phone' | 'geo' | 'json' | 'text';
  source: 'camera' | 'file' | 'clipboard';
  createdAt: string;
}

export interface QrGeneratorPreset {
  id?: string;
  payload?: string;
  payloadType?: QrPayloadType;
  design?: QrDesignConfig;
  clearUrlForReuse?: boolean;
}

export interface ImageStudioPreset {
  prompt: string;
  imageSize: ImageSize;
  aspectRatio: AspectRatio;
  referenceImageDataUrl?: string;
  title?: string;
}

export interface StudioBranding {
  appName: string;
  logoDataUrl: string | null;
  faviconDataUrl: string | null;
}

export interface AiEndpointInfo {
  id: string;
  label: string;
  provider: 'gemini' | 'openai' | 'huggingface' | 'custom';
  model: string;
  configured: boolean;
  supports4k: boolean;
}

export interface ShortLinkActivity {
  timestamp: string;
  visitorHash: string;
  visitNumberForVisitor: number;
  device: string;
}

export interface DynamicShortLinkRecord {
  id: string;
  slug: string;
  targetUrl: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
  totalClicks: number;
  uniqueUsers: number;
  singleVisitUsers: number;
  repeatUsers: number;
  recentActivity: ShortLinkActivity[];
}

export interface PublicShortLinkRecord {
  id: string;
  shortUrl: string;
  originalUrl: string;
  createdAt: string;
}

export interface HallPackageTier {
  pax: number;
  rate: number;
  big: boolean;
}

export interface HallPricingConfig {
  venue: string;
  waNumber: string;
  hall8: number;
  hall4: number;
  pelamin: number;
  pa: number;
  extraHour: number;
  maxExtra: number;
  emcee: number;
  photo: number;
  packages: HallPackageTier[];
}

export type WeddingGalleryCategory =
  | '1-Dewan'
  | '2-Pelamin'
  | '3-Pintu-Gerbang'
  | '4-Katering'
  | '5-Majlis';

export interface WeddingGalleryPhoto {
  url: string;
  folder: WeddingGalleryCategory;
  caption: string;
  width: number;
  height: number;
}
