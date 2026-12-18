import 'dotenv/config';
import { execFile } from 'child_process';
import crypto from 'crypto';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { promisify } from 'util';
import { GoogleGenAI, ThinkingLevel, Type, type Schema } from '@google/genai';
import { extractDynamicSlug, isPrivateOrLocalHost } from './src/utils/shortUrlLogic.ts';

const execFileAsync = promisify(execFile);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ALLOWED_IMAGE_SIZES = new Set(['1K', '2K', '4K']);
const ALLOWED_ASPECT_RATIOS = new Set([
  '1:1',
  '2:3',
  '3:2',
  '3:4',
  '4:3',
  '4:5',
  '5:4',
  '9:16',
  '16:9',
  '21:9',
  '1:4',
  '1:8',
  '4:1',
  '8:1',
]);

interface AiEndpointConfig {
  id: string;
  label: string;
  provider: 'gemini' | 'openai' | 'huggingface' | 'custom';
  model: string;
  configured: boolean;
  supports4k: boolean;
  apiKey?: string;
  url?: string;
  authHeader?: string;
}

function cleanEnvKey(val: string | undefined): string | undefined {
  const trimmed = val?.trim();
  if (!trimmed || trimmed === 'MY_GEMINI_API_KEY') return undefined;
  return trimmed;
}

function getConfiguredEndpoints(): AiEndpointConfig[] {
  const geminiKey = cleanEnvKey(process.env.GEMINI_API_KEY);
  const openAiKey = cleanEnvKey(process.env.OPENAI_API_KEY);
  const openAiBase = process.env.OPENAI_BASE_URL?.trim();
  const hfToken = cleanEnvKey(process.env.HF_API_TOKEN);
  const customUrl = process.env.CUSTOM_AI_IMAGE_URL?.trim();
  const customKey = cleanEnvKey(process.env.CUSTOM_AI_API_KEY);

  const list: AiEndpointConfig[] = [
    {
      id: 'gemini-hq',
      label: 'Gemini Nano Banana 3',
      provider: 'gemini',
      model: 'gemini-nano-banana-3',
      configured: Boolean(geminiKey),
      supports4k: true,
      apiKey: geminiKey,
    },
    {
      id: 'gemini-lite',
      label: 'Gemini Flash Image',
      provider: 'gemini',
      model: 'gemini-3.1-flash-lite-image',
      configured: Boolean(geminiKey),
      supports4k: false,
      apiKey: geminiKey,
    },
    {
      id: 'openai',
      label: openAiBase ? 'OpenAI-Compatible Endpoint' : 'OpenAI Images',
      provider: 'openai',
      model: process.env.OPENAI_IMAGE_MODEL?.trim() || 'gpt-image-1',
      configured: Boolean(openAiKey || openAiBase),
      supports4k: false,
      apiKey: openAiKey,
      url: `${(openAiBase || 'https://api.openai.com/v1').replace(/\/+$/, '')}/images/generations`,
    },
    {
      id: 'huggingface',
      label: 'Hugging Face Inference',
      provider: 'huggingface',
      model: process.env.HF_IMAGE_MODEL?.trim() || 'black-forest-labs/FLUX.1-schnell',
      configured: Boolean(hfToken),
      supports4k: false,
      apiKey: hfToken,
    },
    {
      id: 'custom',
      label: 'Custom AI Endpoint',
      provider: 'custom',
      model: process.env.CUSTOM_AI_MODEL?.trim() || 'custom-image',
      configured: Boolean(customUrl),
      supports4k: false,
      apiKey: customKey,
      url: customUrl,
      authHeader: process.env.CUSTOM_AI_AUTH_HEADER?.trim() || 'Authorization',
    },
  ];

  const extraJson = process.env.AI_ENDPOINTS_JSON?.trim();
  if (extraJson) {
    try {
      const parsed = JSON.parse(extraJson);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (!item || typeof item !== 'object') continue;
          const id = typeof item.id === 'string' ? item.id.trim() : '';
          const label = typeof item.label === 'string' ? item.label.trim() : id;
          const provider =
            item.provider === 'gemini' ||
            item.provider === 'openai' ||
            item.provider === 'huggingface' ||
            item.provider === 'custom'
              ? item.provider
              : 'custom';
          const model = typeof item.model === 'string' ? item.model.trim() : 'custom-image';
          const url = typeof item.url === 'string' ? item.url.trim() : undefined;
          const keyFromEnv =
            typeof item.apiKeyEnv === 'string' ? cleanEnvKey(process.env[item.apiKeyEnv]) : undefined;
          const apiKey =
            cleanEnvKey(typeof item.apiKey === 'string' ? item.apiKey : undefined) || keyFromEnv;
          if (!id) continue;
          const hasConfig =
            provider === 'gemini' || provider === 'huggingface'
              ? Boolean(apiKey)
              : Boolean(url || apiKey);
          list.push({
            id,
            label: label || id,
            provider,
            model,
            configured: hasConfig,
            supports4k: Boolean(item.supports4k),
            apiKey,
            url,
            authHeader: typeof item.authHeader === 'string' ? item.authHeader : 'Authorization',
          });
        }
      }
    } catch {
      // Ignore malformed AI_ENDPOINTS_JSON
    }
  }

  return list;
}

function mapAspectRatioToOpenAiSize(aspectRatio: string): string {
  if (aspectRatio === '16:9' || aspectRatio === '4:3' || aspectRatio === '3:2' || aspectRatio === '21:9') {
    return '1536x1024';
  }
  if (aspectRatio === '9:16' || aspectRatio === '3:4' || aspectRatio === '2:3') {
    return '1024x1536';
  }
  return '1024x1024';
}

async function fetchUrlAsDataUrl(url: string): Promise<{ imageDataUrl: string; mimeType: string }> {
  const upstream = await fetch(url);
  if (!upstream.ok) {
    throw new Error(`Image URL fetch failed (${upstream.status})`);
  }
  const mimeType = upstream.headers.get('content-type')?.split(';')[0] || 'image/png';
  const buf = Buffer.from(await upstream.arrayBuffer());
  return {
    imageDataUrl: `data:${mimeType};base64,${buf.toString('base64')}`,
    mimeType,
  };
}

class EndpointHttpError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

interface ReferenceImageInput {
  base64: string;
  mimeType: string;
  role?: string;
}

async function invokeImageEndpoint(
  endpoint: AiEndpointConfig,
  params: {
    prompt: string;
    imageSize: string;
    aspectRatio: string;
    referenceImages?: ReferenceImageInput[];
    referenceImageBase64?: string;
    referenceImageMimeType?: string;
  }
): Promise<{ imageDataUrl: string; mimeType: string; note?: string }> {
  const refs: ReferenceImageInput[] =
    params.referenceImages && params.referenceImages.length > 0
      ? params.referenceImages
      : params.referenceImageBase64 && params.referenceImageMimeType?.startsWith('image/')
        ? [
            {
              base64: params.referenceImageBase64,
              mimeType: params.referenceImageMimeType,
              role: 'Reference',
            },
          ]
        : [];

  if (endpoint.provider === 'gemini') {
    if (!endpoint.apiKey) {
      throw new EndpointHttpError('Gemini API key is missing.', 401);
    }
    const ai = new GoogleGenAI({
      apiKey: endpoint.apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    const parts: Array<{ text: string } | { inlineData: { data: string; mimeType: string } }> = [];
    for (const ref of refs) {
      parts.push({
        inlineData: {
          data: ref.base64,
          mimeType: ref.mimeType,
        },
      });
    }

    const promptText =
      refs.length > 1 || (refs.length === 1 && refs[0].role && refs[0].role !== 'Reference')
        ? `[Reference images attached: ${refs
            .map((r, i) => `Image ${i + 1} (${r.role || 'Reference'})`)
            .join(', ')}]\n${params.prompt}`
        : params.prompt;
    parts.push({ text: promptText });

    const response = await ai.models.generateContent({
      model: endpoint.model,
      contents: { parts },
      config: {
        imageConfig: endpoint.supports4k
          ? { aspectRatio: params.aspectRatio, imageSize: params.imageSize }
          : { aspectRatio: params.aspectRatio },
      },
    });

    let imageDataUrl: string | null = null;
    let mimeType = 'image/png';
    const notes: string[] = [];

    for (const part of response.candidates?.[0]?.content?.parts ?? []) {
      if (part.thought) continue;
      if (part.inlineData?.data) {
        mimeType = part.inlineData.mimeType ?? 'image/png';
        imageDataUrl = `data:${mimeType};base64,${part.inlineData.data}`;
      } else if (part.text) {
        notes.push(part.text);
      }
    }

    if (!imageDataUrl) {
      throw new EndpointHttpError(
        notes.join(' ').trim() || 'Model finished without returning an image.',
        502
      );
    }

    return { imageDataUrl, mimeType, note: notes.join('\n').trim() || undefined };
  }

  if (endpoint.provider === 'openai') {
    if (!endpoint.url) {
      throw new EndpointHttpError('OpenAI endpoint URL is missing.', 400);
    }
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (endpoint.apiKey) headers.Authorization = `Bearer ${endpoint.apiKey}`;

    const upstream = await fetch(endpoint.url, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: endpoint.model,
        prompt: params.prompt,
        n: 1,
        size: mapAspectRatioToOpenAiSize(params.aspectRatio),
      }),
    });
    const data = (await upstream.json().catch(() => null)) as {
      data?: Array<{ b64_json?: string; url?: string }>;
      error?: { message?: string };
    } | null;

    if (!upstream.ok) {
      throw new EndpointHttpError(
        data?.error?.message || `OpenAI endpoint returned ${upstream.status}`,
        upstream.status
      );
    }
    const first = data?.data?.[0];
    if (first?.b64_json) {
      return {
        imageDataUrl: `data:image/png;base64,${first.b64_json}`,
        mimeType: 'image/png',
      };
    }
    if (first?.url) {
      return await fetchUrlAsDataUrl(first.url);
    }
    throw new EndpointHttpError('OpenAI endpoint returned no image data.', 502);
  }

  if (endpoint.provider === 'huggingface') {
    if (!endpoint.apiKey) {
      throw new EndpointHttpError('HF_API_TOKEN is missing.', 401);
    }
    const targetUrl =
      endpoint.url ||
      `https://router.huggingface.co/hf-inference/models/${encodeURIComponent(endpoint.model)}`;
    const upstream = await fetch(targetUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${endpoint.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ inputs: params.prompt }),
    });
    if (!upstream.ok) {
      const errText = await upstream.text().catch(() => '');
      throw new EndpointHttpError(
        errText || `Hugging Face returned ${upstream.status}`,
        upstream.status
      );
    }
    const contentType = upstream.headers.get('content-type')?.split(';')[0] || 'image/png';
    if (contentType.startsWith('image/')) {
      const buf = Buffer.from(await upstream.arrayBuffer());
      return {
        imageDataUrl: `data:${contentType};base64,${buf.toString('base64')}`,
        mimeType: contentType,
      };
    }
    throw new EndpointHttpError('Hugging Face did not return an image payload.', 502);
  }

  // Generic Custom AI HTTP Endpoint
  if (!endpoint.url) {
    throw new EndpointHttpError('CUSTOM_AI_IMAGE_URL is not configured.', 400);
  }
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (endpoint.apiKey) {
    const headerName = endpoint.authHeader || 'Authorization';
    headers[headerName] =
      headerName.toLowerCase() === 'authorization'
        ? `Bearer ${endpoint.apiKey}`
        : endpoint.apiKey;
  }

  const upstream = await fetch(endpoint.url, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: endpoint.model,
      prompt: params.prompt,
      imageSize: params.imageSize,
      aspectRatio: params.aspectRatio,
      referenceImages: refs,
      referenceImageBase64: refs[0]?.base64 ?? params.referenceImageBase64,
      referenceImageMimeType: refs[0]?.mimeType ?? params.referenceImageMimeType,
    }),
  });

  if (!upstream.ok) {
    const errText = await upstream.text().catch(() => '');
    throw new EndpointHttpError(
      errText || `Custom AI endpoint returned ${upstream.status}`,
      upstream.status
    );
  }

  const contentType = upstream.headers.get('content-type')?.split(';')[0] || '';
  if (contentType.startsWith('image/')) {
    const buf = Buffer.from(await upstream.arrayBuffer());
    return {
      imageDataUrl: `data:${contentType};base64,${buf.toString('base64')}`,
      mimeType: contentType,
    };
  }

  const json = (await upstream.json().catch(() => null)) as Record<string, unknown> | null;
  if (json) {
    const direct =
      (typeof json.imageDataUrl === 'string' && json.imageDataUrl) ||
      (typeof json.image === 'string' && json.image) ||
      '';
    if (direct.startsWith('data:image/')) {
      return { imageDataUrl: direct, mimeType: 'image/png' };
    }
    const b64 =
      (typeof json.b64_json === 'string' && json.b64_json) ||
      (Array.isArray(json.data) && typeof (json.data[0] as { b64_json?: string })?.b64_json === 'string'
        ? (json.data[0] as { b64_json: string }).b64_json
        : '');
    if (b64) {
      return { imageDataUrl: `data:image/png;base64,${b64}`, mimeType: 'image/png' };
    }
    const urlStr =
      (typeof json.url === 'string' && json.url) ||
      (Array.isArray(json.data) && typeof (json.data[0] as { url?: string })?.url === 'string'
        ? (json.data[0] as { url: string }).url
        : '');
    if (urlStr) {
      return await fetchUrlAsDataUrl(urlStr);
    }
  }
  throw new EndpointHttpError('Custom AI endpoint returned no recognizable image.', 502);
}

const GEMINI_DEFAULT_MODEL = 'gemini-4-hydrogen';
const GEMINI_FALLBACK_MODEL = 'gemini-3.1-flash-lite';
const ALLOWED_GEMINI_MODELS = new Set<string>([
  'gemini-4-hydrogen',
  'gemini-3.1-flash-lite',
]);

const RECEIPT_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    error: { type: Type.STRING, nullable: true },
    supplier: { type: Type.STRING, nullable: true },
    reg_no: { type: Type.STRING, nullable: true },
    branch: { type: Type.STRING, nullable: true },
    receipt_no: { type: Type.STRING, nullable: true },
    date: { type: Type.STRING, nullable: true },
    time: { type: Type.STRING, nullable: true },
    payment_method: { type: Type.STRING, nullable: true },
    items: {
      type: Type.ARRAY,
      nullable: true,
      items: {
        type: Type.OBJECT,
        properties: {
          code: { type: Type.STRING, nullable: true },
          name: { type: Type.STRING },
          brand: { type: Type.STRING, nullable: true },
          size: { type: Type.STRING, nullable: true },
          qty: { type: Type.NUMBER, nullable: true },
          unit_price: { type: Type.NUMBER, nullable: true },
          amount: { type: Type.NUMBER, nullable: true },
        },
        required: ['code', 'name', 'brand', 'size', 'qty', 'unit_price', 'amount'],
      },
    },
    total_qty: { type: Type.NUMBER, nullable: true },
    subtotal: { type: Type.NUMBER, nullable: true },
    discount: { type: Type.NUMBER, nullable: true },
    tax: { type: Type.NUMBER, nullable: true },
    rounding: { type: Type.NUMBER, nullable: true },
    total: { type: Type.NUMBER, nullable: true },
    cash_paid: { type: Type.NUMBER, nullable: true },
    change: { type: Type.NUMBER, nullable: true },
    notes: { type: Type.STRING, nullable: true },
  },
  required: [
    'error',
    'supplier',
    'reg_no',
    'branch',
    'receipt_no',
    'date',
    'time',
    'payment_method',
    'items',
    'total_qty',
    'subtotal',
    'discount',
    'tax',
    'rounding',
    'total',
    'cash_paid',
    'change',
    'notes',
  ],
};

const BANK_SCAN_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    error: { type: Type.STRING, nullable: true },
    bank: { type: Type.STRING, nullable: true },
    account_no: { type: Type.STRING, nullable: true },
    account_name: { type: Type.STRING, nullable: true },
    statement_date: { type: Type.STRING, nullable: true },
    opening_balance: { type: Type.NUMBER, nullable: true },
    ending_balance: { type: Type.NUMBER, nullable: true },
    total_debit: { type: Type.NUMBER, nullable: true },
    total_credit: { type: Type.NUMBER, nullable: true },
    debit_count: { type: Type.NUMBER, nullable: true },
    credit_count: { type: Type.NUMBER, nullable: true },
    rows: {
      type: Type.ARRAY,
      nullable: true,
      items: {
        type: Type.OBJECT,
        properties: {
          date: { type: Type.STRING },
          description: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          debit: { type: Type.NUMBER, nullable: true },
          credit: { type: Type.NUMBER, nullable: true },
          balance: { type: Type.NUMBER, nullable: true },
        },
        required: ['date', 'description', 'debit', 'credit', 'balance'],
      },
    },
  },
  required: [
    'error',
    'bank',
    'account_no',
    'account_name',
    'statement_date',
    'opening_balance',
    'ending_balance',
    'total_debit',
    'total_credit',
    'debit_count',
    'credit_count',
    'rows',
  ],
};

function resolveSchema(schemaKind: unknown): Schema | undefined {
  if (schemaKind === 'receipt') return RECEIPT_RESPONSE_SCHEMA;
  if (schemaKind === 'bank_scan') return BANK_SCAN_RESPONSE_SCHEMA;
  return undefined;
}

function sanitizeJsonStringControls(raw: string): string {
  let out = '';
  let inString = false;
  let escaped = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (inString) {
      if (escaped) {
        out += ch;
        escaped = false;
        continue;
      }
      if (ch === '\\') {
        out += ch;
        escaped = true;
        continue;
      }
      if (ch === '"') {
        inString = false;
        out += ch;
        continue;
      }
      if (ch === '\n') {
        out += '\\n';
        continue;
      }
      if (ch === '\r') {
        out += '\\r';
        continue;
      }
      if (ch === '\t') {
        out += '\\t';
        continue;
      }
      const code = ch.charCodeAt(0);
      if (code < 0x20) {
        continue;
      }
      out += ch;
    } else {
      if (ch === '"') inString = true;
      out += ch;
    }
  }
  return out;
}

function stripTrailingCommas(raw: string): string {
  let out = '';
  let inString = false;
  let escaped = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (inString) {
      out += ch;
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }
    if (ch === ',') {
      let j = i + 1;
      while (j < raw.length && /\s/.test(raw[j])) j++;
      if (j < raw.length && (raw[j] === '}' || raw[j] === ']')) {
        continue;
      }
    }
    out += ch;
  }
  return out;
}

function tryParseObject(raw: string): Record<string, unknown> | null {
  const attempts = [raw, stripTrailingCommas(sanitizeJsonStringControls(raw))];
  for (const text of attempts) {
    try {
      const val = JSON.parse(text);
      if (val && typeof val === 'object') {
        if (!Array.isArray(val)) return val as Record<string, unknown>;
        const firstObj = val.find(
          (item) => item && typeof item === 'object' && !Array.isArray(item),
        );
        if (firstObj) return firstObj as Record<string, unknown>;
      }
    } catch {
      // continue
    }
  }
  return null;
}

function extractBalancedJsonBlocks(raw: string): string[] {
  const blocks: string[] = [];
  let inString = false;
  let escaped = false;
  let depth = 0;
  let start = -1;
  let openChar = '';

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (depth === 0 && (ch === '{' || ch === '[')) {
      depth = 1;
      start = i;
      openChar = ch;
    } else if (depth > 0) {
      if ((openChar === '{' && ch === '{') || (openChar === '[' && ch === '[')) {
        depth++;
      } else if ((openChar === '{' && ch === '}') || (openChar === '[' && ch === ']')) {
        depth--;
        if (depth === 0 && start >= 0) {
          blocks.push(raw.slice(start, i + 1));
          start = -1;
        }
      }
    }
  }
  return blocks;
}

function repairTruncatedJsonObject(raw: string): Record<string, unknown> | null {
  const start = raw.indexOf('{');
  if (start < 0) return null;
  const sub = sanitizeJsonStringControls(raw.slice(start));

  const stack: string[] = [];
  let inString = false;
  let escaped = false;
  for (let i = 0; i < sub.length; i++) {
    const ch = sub[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{') stack.push('}');
    else if (ch === '[') stack.push(']');
    else if ((ch === '}' || ch === ']') && stack[stack.length - 1] === ch) stack.pop();
  }

  let repaired = sub;
  if (inString) {
    if (escaped) repaired = repaired.slice(0, -1);
    repaired += '"';
  }
  repaired = repaired.replace(/,\s*$/, '');
  repaired = repaired.replace(/,\s*"[^"]*"\s*:\s*$/, '');
  repaired = repaired.replace(/,\s*"[^"]*"\s*$/, '');
  repaired = stripTrailingCommas(repaired);

  const finalStack: string[] = [];
  inString = false;
  escaped = false;
  for (let i = 0; i < repaired.length; i++) {
    const ch = repaired[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{') finalStack.push('}');
    else if (ch === '[') finalStack.push(']');
    else if ((ch === '}' || ch === ']') && finalStack[finalStack.length - 1] === ch) {
      finalStack.pop();
    }
  }
  while (finalStack.length > 0) {
    repaired += finalStack.pop();
  }
  return tryParseObject(repaired);
}

function extractJsonObjectFromModelText(rawText: string): Record<string, unknown> | null {
  const txt = String(rawText || '').trim();
  if (!txt) return null;

  const candidates: string[] = [];
  const fenceRegex = /```(?:json)?\s*([\s\S]*?)```/gi;
  let m: RegExpExecArray | null;
  while ((m = fenceRegex.exec(txt)) !== null) {
    if (m[1]?.trim()) candidates.push(m[1].trim());
  }
  candidates.push(txt.replace(/^```(?:json)?\s*|\s*```$/gi, '').trim());

  for (const c of candidates) {
    const direct = tryParseObject(c);
    if (direct) return direct;
    const blocks = extractBalancedJsonBlocks(c);
    for (const blk of blocks) {
      const parsedBlk = tryParseObject(blk);
      if (parsedBlk) return parsedBlk;
    }
  }

  return repairTruncatedJsonObject(txt);
}

function getOperationsGeminiClient(timeoutMs = 60_000): GoogleGenAI | null {
  const apiKey = cleanEnvKey(process.env.GEMINI_API_KEY);
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      timeout: timeoutMs,
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      const err = new Error(`${label} timed out after ${Math.round(ms / 1000)}s`);
      (err as Error & { name: string }).name = 'TimeoutError';
      reject(err);
    }, ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

function resolveOperationsModel(requested: unknown): string {
  if (typeof requested === 'string' && ALLOWED_GEMINI_MODELS.has(requested.trim())) {
    return requested.trim();
  }
  return GEMINI_DEFAULT_MODEL;
}

function mapGeminiError(err: unknown): {
  httpStatus: number;
  code: string;
  message: string;
} {
  const anyErr = err as {
    name?: string;
    status?: number;
    code?: number | string;
    message?: string;
    cause?: { code?: string };
  };
  const status = typeof anyErr?.status === 'number' ? anyErr.status : 0;
  const errCode = String(anyErr?.code || anyErr?.cause?.code || '');
  const message = String(anyErr?.message || 'Gemini API request failed');

  if (
    status === 0 &&
    (/ENOTFOUND|EAI_AGAIN|ENETUNREACH|ECONNREFUSED|EHOSTUNREACH/i.test(errCode) ||
      /fetch failed|networkerror|enotfound|eai_again|enetunreach|getaddrinfo/i.test(message))
  ) {
    return {
      httpStatus: 503,
      code: 'offline',
      message:
        'Internet connection is unavailable. AI reading will resume once your PC is online; local database and file imports still work offline.',
    };
  }

  if (
    status === 504 ||
    anyErr?.name === 'TimeoutError' ||
    anyErr?.name === 'AbortError' ||
    /timed out|DEADLINE_EXCEEDED|ETIMEDOUT|ESOCKETTIMEDOUT/i.test(message)
  ) {
    return { httpStatus: 504, code: 'timeout', message };
  }
  if (
    status === 401 ||
    status === 403 ||
    /API key not valid|API_KEY_INVALID|PERMISSION_DENIED/i.test(message)
  ) {
    return { httpStatus: 401, code: 'bad_key', message };
  }
  if (/insufficient_quota|credit balance|billing/i.test(message)) {
    return { httpStatus: 402, code: 'no_credit', message };
  }
  if (status === 429 || /RESOURCE_EXHAUSTED|rate limit|quota/i.test(message)) {
    return { httpStatus: 429, code: 'rate_limited', message };
  }
  if (status === 404 || (status === 400 && /model/i.test(message))) {
    return { httpStatus: 400, code: 'bad_model', message };
  }
  if (status === 400 && /image|mime|inline/i.test(message)) {
    return { httpStatus: 400, code: 'image_rejected', message };
  }
  return { httpStatus: 502, code: 'upstream_error', message };
}

interface IncomingImage {
  mimeType: string;
  data: string;
}

function parseImagesInput(raw: unknown): IncomingImage[] {
  if (raw == null) return [];
  if (!Array.isArray(raw)) {
    throw { httpStatus: 400, code: 'image_rejected', message: 'images must be an array' };
  }
  if (raw.length > 10) {
    throw { httpStatus: 400, code: 'too_many_parts', message: 'Maximum 10 images per request' };
  }
  return raw.map((item) => {
    const img = item as Partial<IncomingImage>;
    const mimeType = typeof img?.mimeType === 'string' ? img.mimeType.trim() : 'image/jpeg';
    const data = typeof img?.data === 'string' ? img.data.trim() : '';
    if (!/^image\/(jpeg|jpg|png|webp)$/i.test(mimeType) || !data) {
      throw {
        httpStatus: 400,
        code: 'image_rejected',
        message: 'Invalid image payload or mime type',
      };
    }
    return {
      mimeType: mimeType === 'image/jpg' ? 'image/jpeg' : mimeType,
      data,
    };
  });
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '50mb' }));

  app.get('/api/health', (_req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    const endpoints = getConfiguredEndpoints();
    const hasGeminiKey = endpoints.some((e) => e.provider === 'gemini' && e.configured);
    const hasAnyEndpoint = endpoints.some((e) => e.configured);
    res.json({
      ok: true,
      hasApiKey: hasAnyEndpoint,
      hasGeminiKey,
      configuredEndpoints: endpoints.filter((e) => e.configured).length,
      environment: process.env.NODE_ENV === 'production' ? 'production' : 'development',
    });
  });

  app.get('/api/ai-endpoints', (_req, res) => {
    const endpoints = getConfiguredEndpoints().map((e) => ({
      id: e.id,
      label: e.label,
      provider: e.provider,
      model: e.model,
      configured: e.configured,
      supports4k: e.supports4k,
    }));
    res.json({ endpoints });
  });

  app.post('/api/generate-image', async (req, res) => {
    const allEndpoints = getConfiguredEndpoints();
    const configured = allEndpoints.filter((e) => e.configured);

    if (configured.length === 0) {
      res.status(401).json({
        error: 'API_KEY_MISSING',
        message:
          'No AI image endpoint is configured yet. Add GEMINI_API_KEY, OPENAI_API_KEY, HF_API_TOKEN, or CUSTOM_AI_IMAGE_URL in Settings > Secrets or your local .env file.',
      });
      return;
    }

    const {
      prompt,
      imageSize,
      aspectRatio,
      referenceImages,
      referenceImageBase64,
      referenceImageMimeType,
      endpointId,
      autoFailover = true,
    } = req.body ?? {};

    if (typeof prompt !== 'string' || !prompt.trim()) {
      res.status(400).json({
        error: 'INVALID_PROMPT',
        message: 'Please provide a text description for the image.',
      });
      return;
    }

    const parsedReferenceImages: ReferenceImageInput[] = Array.isArray(referenceImages)
      ? referenceImages
          .filter(
            (item): item is { base64: string; mimeType: string; role?: string } =>
              Boolean(item) &&
              typeof item.base64 === 'string' &&
              item.base64.length > 0 &&
              typeof item.mimeType === 'string' &&
              item.mimeType.startsWith('image/')
          )
          .slice(0, 6)
          .map((item) => ({
            base64: item.base64,
            mimeType: item.mimeType,
            role: typeof item.role === 'string' ? item.role.slice(0, 24) : 'Reference',
          }))
      : [];

    const resolvedSize =
      typeof imageSize === 'string' && ALLOWED_IMAGE_SIZES.has(imageSize) ? imageSize : '1K';
    const resolvedRatio =
      typeof aspectRatio === 'string' && ALLOWED_ASPECT_RATIOS.has(aspectRatio)
        ? aspectRatio
        : '1:1';

    let candidates: AiEndpointConfig[];
    if (typeof endpointId === 'string' && endpointId !== 'auto') {
      const chosen = configured.find((e) => e.id === endpointId);
      if (!chosen) {
        res.status(400).json({
          error: 'ENDPOINT_NOT_CONFIGURED',
          message: `Selected endpoint "${endpointId}" is not configured in .env / Secrets.`,
        });
        return;
      }
      candidates = autoFailover
        ? [chosen, ...configured.filter((e) => e.id !== chosen.id)]
        : [chosen];
    } else {
      candidates = configured;
    }

    const failures: Array<{ label: string; status: number; message: string }> = [];

    for (const ep of candidates) {
      try {
        const result = await invokeImageEndpoint(ep, {
          prompt: prompt.trim(),
          imageSize: resolvedSize,
          aspectRatio: resolvedRatio,
          referenceImages: parsedReferenceImages,
          referenceImageBase64:
            typeof referenceImageBase64 === 'string' ? referenceImageBase64 : undefined,
          referenceImageMimeType:
            typeof referenceImageMimeType === 'string' ? referenceImageMimeType : undefined,
        });

        res.json({
          imageDataUrl: result.imageDataUrl,
          mimeType: result.mimeType,
          imageSize: ep.supports4k ? resolvedSize : '1K',
          aspectRatio: resolvedRatio,
          model: ep.model,
          endpointId: ep.id,
          endpointLabel: ep.label,
          failedOverFrom: failures.length > 0 ? failures.map((f) => f.label) : undefined,
          note: result.note,
        });
        return;
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        const status =
          err instanceof EndpointHttpError
            ? err.status
            : typeof (err as { status?: number })?.status === 'number'
              ? (err as { status: number }).status
              : 500;
        failures.push({ label: ep.label, status, message });
      }
    }

    const last = failures[failures.length - 1];
    const hasQuota = failures.some(
      (f) => f.status === 429 || f.message.includes('RESOURCE_EXHAUSTED')
    );
    const hasAuth = failures.some(
      (f) => f.status === 401 || f.status === 403 || f.message.includes('API_KEY_INVALID')
    );

    if (hasQuota) {
      res.status(429).json({
        error: 'QUOTA_EXCEEDED',
        message:
          failures.length > 1
            ? `All ${failures.length} configured AI endpoints hit quota or errors (${failures.map((f) => f.label).join(' → ')}). Wait before retrying or add another endpoint in .env.`
            : 'Quota exceeded or billing-enabled key required. Wait before retrying or configure a fallback AI endpoint in .env / Secrets.',
        details: last?.message,
      });
      return;
    }

    if (hasAuth) {
      res.status(last?.status === 401 ? 401 : 403).json({
        error: 'API_KEY_OR_PERMISSION_ERROR',
        message:
          'AI endpoint rejected the credentials. Verify your API key in Settings > Secrets or your local .env file.',
        details: last?.message,
      });
      return;
    }

    res.status(last && last.status >= 400 && last.status < 600 ? last.status : 500).json({
      error: 'GENERATION_FAILED',
      message: last?.message || 'Image generation failed.',
    });
  });

  app.post('/api/shorten-url', async (req, res) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    const customSlug =
      typeof req.body?.customSlug === 'string' ? req.body.customSlug.trim() : '';

    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      res.status(400).json({
        error: 'INVALID_URL',
        message: 'Enter a valid URL starting with https:// or http:// before shortening.',
      });
      return;
    }

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      res.status(400).json({
        error: 'UNSUPPORTED_PROTOCOL',
        message: 'Only http:// and https:// URLs can be shortened.',
      });
      return;
    }

    if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') {
      res.status(400).json({
        error: 'LOCAL_URL',
        message:
          'Localhost URLs cannot be shortened by public link services. Use the Display Label under the QR instead.',
      });
      return;
    }

    if (customSlug && !/^[A-Za-z0-9_]{5,30}$/.test(customSlug)) {
      res.status(400).json({
        error: 'INVALID_SLUG',
        message:
          'Custom short URL text must be 5–30 characters using only letters, numbers, or underscores (_).',
      });
      return;
    }

    const isGdUrl = customSlug
      ? `https://is.gd/create.php?format=simple&url=${encodeURIComponent(parsed.toString())}&shorturl=${encodeURIComponent(customSlug)}`
      : `https://is.gd/create.php?format=simple&url=${encodeURIComponent(parsed.toString())}`;

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const upstream = await fetch(isGdUrl, { signal: controller.signal });
      clearTimeout(timer);

      const text = (await upstream.text()).trim();
      if (upstream.ok && (text.startsWith('http://') || text.startsWith('https://'))) {
        res.json({ shortUrl: text, originalUrl: parsed.toString() });
        return;
      }

      // If the user explicitly asked for a custom slug and is.gd rejected it (e.g. already taken), report that directly
      if (customSlug && text) {
        res.status(409).json({
          error: 'SLUG_UNAVAILABLE',
          message: text.replace(/^Error:\s*/i, ''),
        });
        return;
      }
    } catch {
      // Fall through to TinyURL fallback when no customSlug was requested
    }

    if (!customSlug) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 5000);
        const upstream = await fetch(
          `https://tinyurl.com/api-create.php?url=${encodeURIComponent(parsed.toString())}`,
          { signal: controller.signal }
        );
        clearTimeout(timer);

        if (upstream.ok) {
          const shortUrl = (await upstream.text()).trim();
          if (shortUrl.startsWith('http://') || shortUrl.startsWith('https://')) {
            res.json({ shortUrl, originalUrl: parsed.toString() });
            return;
          }
        }
      } catch {
        // Ignore
      }
    }

    res.status(503).json({
      error: 'SHORTENER_UNAVAILABLE',
      message:
        'Could not reach the public URL shortener (you may be offline). You can still customize the Destination Label under the QR code locally.',
    });
  });

  // ------------------------------------------------------------
  // Google Photos Shared Album Photo Extractor (WordPress & App Gallery)
  // ------------------------------------------------------------
  app.get('/api/google-photos-album', async (req, res) => {
    const rawUrl =
      typeof req.query.url === 'string' ? req.query.url.trim() : '';

    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      res.status(400).json({
        error: 'INVALID_URL',
        message: 'Provide a valid Google Photos shared album URL.',
      });
      return;
    }

    const allowedHosts = new Set(['photos.app.goo.gl', 'photos.google.com']);
    if (parsed.protocol !== 'https:' || !allowedHosts.has(parsed.hostname)) {
      res.status(400).json({
        error: 'UNSUPPORTED_ALBUM_HOST',
        message: 'Only https://photos.app.goo.gl/... or https://photos.google.com/... album links are supported.',
      });
      return;
    }

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10000);
      const upstream = await fetch(parsed.toString(), {
        redirect: 'follow',
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (compatible; KomasKromaStudio/1.0)',
        },
      });
      clearTimeout(timer);

      if (!upstream.ok) {
        res.status(502).json({
          error: 'ALBUM_FETCH_FAILED',
          message: `Google Photos returned status ${upstream.status}.`,
        });
        return;
      }

      const html = await upstream.text();
      const titleMatch = html.match(/<title>(.*?)<\/title>/i);
      const rawTitle = titleMatch ? titleMatch[1].replace(/\s*-\s*Google Photos$/i, '').trim() : 'Wedding Hall Gallery';
      const matches = html.match(/https:\/\/lh3\.googleusercontent\.com\/pw\/[A-Za-z0-9_-]+/g) || [];
      const photos = Array.from(new Set(matches));

      res.json({
        albumUrl: parsed.toString(),
        title: rawTitle || 'Wedding Hall Gallery',
        count: photos.length,
        photos,
      });
    } catch (err: unknown) {
      res.status(502).json({
        error: 'ALBUM_FETCH_ERROR',
        message:
          err instanceof Error ? err.message : 'Unable to fetch Google Photos album.',
      });
    }
  });

  // ------------------------------------------------------------
  // Self-Hosted Dynamic Short Links & Click/Unique-User Tracking
  // ------------------------------------------------------------
  interface StoredShortLinkActivity {
    timestamp: string;
    visitorHash: string;
    visitNumberForVisitor: number;
    device: string;
  }

  interface StoredDynamicShortLink {
    id: string;
    slug: string;
    targetUrl: string;
    active: boolean;
    createdAt: string;
    updatedAt: string;
    totalClicks: number;
    visitorCounts: Record<string, number>;
    recentActivity: StoredShortLinkActivity[];
  }

  const SHORT_LINKS_FILE = path.resolve(__dirname, 'data', 'short-links.json');

  function readShortLinks(): StoredDynamicShortLink[] {
    try {
      if (!fs.existsSync(SHORT_LINKS_FILE)) return [];
      const raw = fs.readFileSync(SHORT_LINKS_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as StoredDynamicShortLink[]) : [];
    } catch {
      return [];
    }
  }

  function writeShortLinks(links: StoredDynamicShortLink[]): void {
    const dir = path.dirname(SHORT_LINKS_FILE);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(SHORT_LINKS_FILE, JSON.stringify(links, null, 2), 'utf-8');
  }

  function serializeShortLink(link: StoredDynamicShortLink) {
    const counts = Object.values(link.visitorCounts || {});
    return {
      id: link.id,
      slug: link.slug,
      targetUrl: link.targetUrl,
      active: link.active,
      createdAt: link.createdAt,
      updatedAt: link.updatedAt,
      totalClicks: link.totalClicks || 0,
      uniqueUsers: counts.length,
      singleVisitUsers: counts.filter((c) => c === 1).length,
      repeatUsers: counts.filter((c) => c > 1).length,
      recentActivity: Array.isArray(link.recentActivity) ? link.recentActivity : [],
    };
  }

  function resolveShortlinkBaseUrl(req: express.Request): string {
    const envBase = process.env.PUBLIC_SHORTLINK_BASE_URL?.trim();
    if (envBase) return envBase.replace(/\/+$/, '');
    const proto = (req.headers['x-forwarded-proto'] as string)?.split(',')[0]?.trim() || req.protocol;
    const host = req.get('host') || `localhost:${Number(process.env.PORT) || 3000}`;
    return `${proto}://${host}`;
  }

  function detectDeviceSummary(ua: string): string {
    const isMobile = /Mobile|Android|iPhone|iPad/i.test(ua);
    const os = /Windows/i.test(ua)
      ? 'Windows'
      : /iPhone|iPad|iOS/i.test(ua)
        ? 'iOS'
        : /Android/i.test(ua)
          ? 'Android'
          : /Mac OS/i.test(ua)
            ? 'macOS'
            : 'Linux/Other';
    const browser = /Edg\//i.test(ua)
      ? 'Edge'
      : /Chrome/i.test(ua)
        ? 'Chrome'
        : /Safari/i.test(ua)
          ? 'Safari'
          : /Firefox/i.test(ua)
            ? 'Firefox'
            : 'Scanner';
    return `${isMobile ? 'Mobile' : 'Desktop'} · ${os} · ${browser}`;
  }

  app.get('/api/short-links', (req, res) => {
    const links = readShortLinks().map(serializeShortLink);
    res.json({
      publicBaseUrl: resolveShortlinkBaseUrl(req),
      links,
    });
  });

  app.post('/api/short-links', (req, res) => {
    const rawUrl = typeof req.body?.targetUrl === 'string' ? req.body.targetUrl.trim() : '';
    const requestedSlug =
      typeof req.body?.slug === 'string' ? req.body.slug.trim() : '';

    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      res.status(400).json({
        error: 'INVALID_URL',
        message: 'Enter a valid destination URL starting with https:// or http://.',
      });
      return;
    }

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      res.status(400).json({
        error: 'UNSUPPORTED_PROTOCOL',
        message: 'Only http:// and https:// URLs are supported.',
      });
      return;
    }

    const links = readShortLinks();
    let slug = requestedSlug;
    if (slug) {
      if (!/^[A-Za-z0-9_-]{2,40}$/.test(slug)) {
        res.status(400).json({
          error: 'INVALID_SLUG',
          message: 'Slug must be 2–40 characters using letters, numbers, hyphens (-), or underscores (_).',
        });
        return;
      }
      if (links.some((l) => l.slug.toLowerCase() === slug.toLowerCase())) {
        res.status(409).json({
          error: 'SLUG_TAKEN',
          message: `The slug "/r/${slug}" already exists. Choose another name or edit the existing one in Settings.`,
        });
        return;
      }
    } else {
      do {
        slug = crypto.randomBytes(4).toString('base64url').slice(0, 6);
      } while (links.some((l) => l.slug.toLowerCase() === slug.toLowerCase()));
    }

    const now = new Date().toISOString();
    const record: StoredDynamicShortLink = {
      id: `lnk-${Date.now()}`,
      slug,
      targetUrl: parsed.toString(),
      active: true,
      createdAt: now,
      updatedAt: now,
      totalClicks: 0,
      visitorCounts: {},
      recentActivity: [],
    };

    writeShortLinks([record, ...links]);
    const baseUrl = resolveShortlinkBaseUrl(req);
    res.status(201).json({
      publicBaseUrl: baseUrl,
      shortUrl: `${baseUrl}/r/${record.slug}`,
      link: serializeShortLink(record),
    });
  });

  app.patch('/api/short-links/:id', (req, res) => {
    const { id } = req.params;
    const links = readShortLinks();
    const idx = links.findIndex((l) => l.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'NOT_FOUND', message: 'Short link not found.' });
      return;
    }

    const current = { ...links[idx] };
    if (typeof req.body?.targetUrl === 'string') {
      const trimmed = req.body.targetUrl.trim();
      let parsed: URL;
      try {
        parsed = new URL(trimmed);
      } catch {
        res.status(400).json({
          error: 'INVALID_URL',
          message: 'Enter a valid URL starting with https:// or http://.',
        });
        return;
      }
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        res.status(400).json({ error: 'INVALID_URL', message: 'Only http:// and https:// URLs are allowed.' });
        return;
      }
      current.targetUrl = parsed.toString();
    }

    if (typeof req.body?.slug === 'string') {
      const nextSlug = req.body.slug.trim();
      if (!/^[A-Za-z0-9_-]{2,40}$/.test(nextSlug)) {
        res.status(400).json({
          error: 'INVALID_SLUG',
          message: 'Slug must be 2–40 characters (letters, numbers, -, _).',
        });
        return;
      }
      if (links.some((l) => l.id !== id && l.slug.toLowerCase() === nextSlug.toLowerCase())) {
        res.status(409).json({ error: 'SLUG_TAKEN', message: `Slug "/r/${nextSlug}" is already in use.` });
        return;
      }
      current.slug = nextSlug;
    }

    if (typeof req.body?.active === 'boolean') {
      current.active = req.body.active;
    }

    if (req.body?.resetStats === true) {
      current.totalClicks = 0;
      current.visitorCounts = {};
      current.recentActivity = [];
    }

    current.updatedAt = new Date().toISOString();
    links[idx] = current;
    writeShortLinks(links);
    res.json({ link: serializeShortLink(current) });
  });

  app.delete('/api/short-links/:id', (req, res) => {
    const { id } = req.params;
    const links = readShortLinks();
    const next = links.filter((l) => l.id !== id);
    if (next.length === links.length) {
      res.status(404).json({ error: 'NOT_FOUND', message: 'Short link not found.' });
      return;
    }
    writeShortLinks(next);
    res.json({ ok: true });
  });

  app.get('/r/:slug', (req, res) => {
    const { slug } = req.params;
    const links = readShortLinks();
    const idx = links.findIndex((l) => l.slug.toLowerCase() === slug.toLowerCase());

    if (idx === -1) {
      res.status(404).send('<h2>Short link not found</h2><p>This link was deleted or does not exist.</p>');
      return;
    }

    const link = links[idx];
    if (!link.active) {
      res.status(410).send('<h2>Short link paused</h2><p>This link is currently disabled by its owner.</p>');
      return;
    }

    const forwarded = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim();
    const ip = forwarded || req.ip || req.socket.remoteAddress || 'unknown';
    const ua = req.get('user-agent') || 'unknown';
    const visitorHash = crypto.createHash('sha256').update(`${ip}|${ua}`).digest('hex').slice(0, 12);

    const counts = { ...(link.visitorCounts || {}) };
    const visitNumber = (counts[visitorHash] || 0) + 1;
    counts[visitorHash] = visitNumber;

    const activity: StoredShortLinkActivity = {
      timestamp: new Date().toISOString(),
      visitorHash,
      visitNumberForVisitor: visitNumber,
      device: detectDeviceSummary(ua),
    };

    links[idx] = {
      ...link,
      totalClicks: (link.totalClicks || 0) + 1,
      visitorCounts: counts,
      recentActivity: [activity, ...(link.recentActivity || [])].slice(0, 30),
    };
    writeShortLinks(links);

    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.redirect(302, link.targetUrl);
  });

  app.get('/api/resolve-url', async (req: Request, res: Response) => {
    const rawUrl = typeof req.query?.url === 'string' ? req.query.url.trim() : '';
    if (!rawUrl || rawUrl.length > 2048) {
      res.status(400).json({ ok: false, error: 'INVALID_URL', message: 'Provide a valid http(s) URL.' });
      return;
    }

    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      res.status(400).json({ ok: false, error: 'INVALID_URL', message: 'Invalid URL format.' });
      return;
    }

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      res.status(400).json({ ok: false, error: 'UNSUPPORTED_PROTOCOL', message: 'Only http:// and https:// URLs are supported.' });
      return;
    }

    const dynamicSlug = extractDynamicSlug(parsed.toString());
    if (dynamicSlug) {
      const links = readShortLinks();
      const match = links.find((l) => l.slug.toLowerCase() === dynamicSlug.toLowerCase());
      if (match) {
        res.json({
          ok: true,
          shortUrl: parsed.toString(),
          destinationUrl: match.targetUrl,
          source: 'dynamic',
          slug: match.slug,
          active: match.active,
          totalClicks: match.totalClicks || 0,
        });
        return;
      }
      if (isPrivateOrLocalHost(parsed.hostname) || parsed.host === req.get('host')) {
        res.status(404).json({
          ok: false,
          error: 'NOT_FOUND',
          message: `Dynamic short link "/r/${dynamicSlug}" was not found on this server.`,
        });
        return;
      }
    }

    if (isPrivateOrLocalHost(parsed.hostname)) {
      res.status(400).json({
        ok: false,
        error: 'PRIVATE_HOST_BLOCKED',
        message: 'Cannot resolve external redirects to local or private network addresses.',
      });
      return;
    }

    let currentUrl = parsed.toString();
    let hops = 0;
    const maxHops = 6;

    try {
      while (hops < maxHops) {
        const currentParsed = new URL(currentUrl);
        if (
          (currentParsed.protocol !== 'http:' && currentParsed.protocol !== 'https:') ||
          isPrivateOrLocalHost(currentParsed.hostname)
        ) {
          res.status(400).json({
            ok: false,
            error: 'PRIVATE_HOST_BLOCKED',
            message: 'Redirect destination points to an unsupported or private address.',
          });
          return;
        }

        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 5000);
        let upstream: globalThis.Response;
        try {
          upstream = await fetch(currentUrl, {
            method: 'HEAD',
            redirect: 'manual',
            signal: ctrl.signal,
            headers: { 'User-Agent': 'KomasKromaStudio-LinkInspector/1.0' },
          });
          if (upstream.status === 405 || upstream.status === 403 || upstream.status === 501) {
            upstream = await fetch(currentUrl, {
              method: 'GET',
              redirect: 'manual',
              signal: ctrl.signal,
              headers: { 'User-Agent': 'KomasKromaStudio-LinkInspector/1.0' },
            });
          }
        } finally {
          clearTimeout(timer);
        }

        if (upstream.status >= 300 && upstream.status < 400) {
          const loc = upstream.headers.get('location');
          if (!loc) break;
          currentUrl = new URL(loc, currentUrl).toString();
          hops += 1;
          continue;
        }
        break;
      }

      res.json({
        ok: true,
        shortUrl: parsed.toString(),
        destinationUrl: currentUrl,
        source: hops > 0 ? 'redirect' : 'direct',
        hops,
      });
    } catch {
      res.status(502).json({
        ok: false,
        error: 'RESOLVE_FAILED',
        message: 'Could not reach the short link host to inspect its destination.',
      });
    }
  });

  // ------------------------------------------------------------
  // Local PC Git Update Status & Pull (Loopback-only)
  // ------------------------------------------------------------
  function isLocalLoopbackRequest(req: express.Request): boolean {
    if (
      req.headers['x-forwarded-for'] ||
      req.headers['x-forwarded-host'] ||
      req.headers['forwarded']
    ) {
      return false;
    }
    const addr = req.socket.remoteAddress || '';
    const isLoopbackIp =
      addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
    const host = (req.get('host') || '').toLowerCase();
    const isLocalHost =
      host.startsWith('localhost:') ||
      host === 'localhost' ||
      host.startsWith('127.0.0.1:') ||
      host === '127.0.0.1';
    return isLoopbackIp && isLocalHost;
  }

  app.get('/api/local-update/status', async (req, res) => {
    const isLocal = isLocalLoopbackRequest(req);
    const hasGitDir = fs.existsSync(path.resolve(__dirname, '.git'));

    if (!isLocal) {
      res.json({
        isLocal: false,
        isGitRepo: false,
        message: 'Running in hosted preview. Export/push updates from AI Studio, then update your local PC folder.',
      });
      return;
    }

    if (!hasGitDir) {
      res.json({
        isLocal: true,
        isGitRepo: false,
        message: 'Local folder does not contain .git (ZIP download). Extract new code files over your folder (keeping .env and data/).',
      });
      return;
    }

    try {
      const { stdout: branchOut } = await execFileAsync(
        'git',
        ['rev-parse', '--abbrev-ref', 'HEAD'],
        { cwd: __dirname, timeout: 8000 }
      );
      const { stdout: commitOut } = await execFileAsync(
        'git',
        ['log', '-1', '--format=%h · %s (%cr)'],
        { cwd: __dirname, timeout: 8000 }
      );
      await execFileAsync('git', ['fetch', '--quiet'], { cwd: __dirname, timeout: 15000 }).catch(
        () => null
      );
      const { stdout: behindOut } = await execFileAsync(
        'git',
        ['rev-list', '--count', 'HEAD..@{u}'],
        { cwd: __dirname, timeout: 8000 }
      ).catch(() => ({ stdout: '0' }));

      const behindCount = Number.parseInt(behindOut.trim(), 10) || 0;
      res.json({
        isLocal: true,
        isGitRepo: true,
        branch: branchOut.trim(),
        latestCommit: commitOut.trim(),
        behindCount,
        message:
          behindCount > 0
            ? `${behindCount} update(s) available on remote Git branch.`
            : 'Local Git repository matches remote upstream.',
      });
    } catch {
      res.json({
        isLocal: true,
        isGitRepo: true,
        behindCount: 0,
        message: 'Git detected locally. Use VS Code Source Control or "git pull --ff-only" to pull updates.',
      });
    }
  });

  app.post('/api/local-update/pull', async (req, res) => {
    if (!isLocalLoopbackRequest(req)) {
      res.status(403).json({
        error: 'LOCAL_ONLY',
        message: 'Git pull can only run when opened directly on your local PC (localhost).',
      });
      return;
    }

    const origin = req.get('origin') || '';
    if (origin && !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) {
      res.status(403).json({ error: 'INVALID_ORIGIN', message: 'Invalid local origin.' });
      return;
    }

    if (!fs.existsSync(path.resolve(__dirname, '.git'))) {
      res.status(400).json({
        error: 'NOT_GIT_REPO',
        message: 'This folder was downloaded as a ZIP without .git. Clone via Git/VS Code or extract the updated ZIP over your folder.',
      });
      return;
    }

    try {
      const { stdout: beforeSha } = await execFileAsync('git', ['rev-parse', 'HEAD'], {
        cwd: __dirname,
        timeout: 8000,
      });
      const { stdout: pullOut, stderr: pullErr } = await execFileAsync(
        'git',
        ['pull', '--ff-only'],
        { cwd: __dirname, timeout: 25000 }
      );
      const { stdout: afterSha } = await execFileAsync('git', ['rev-parse', 'HEAD'], {
        cwd: __dirname,
        timeout: 8000,
      });

      let needsInstall = false;
      if (beforeSha.trim() !== afterSha.trim()) {
        const { stdout: changedFiles } = await execFileAsync(
          'git',
          ['diff', '--name-only', beforeSha.trim(), afterSha.trim()],
          { cwd: __dirname, timeout: 8000 }
        ).catch(() => ({ stdout: '' }));
        needsInstall = changedFiles.split(/\r?\n/).some((f) => f.trim() === 'package.json');
      }

      res.json({
        ok: true,
        updated: beforeSha.trim() !== afterSha.trim(),
        needsInstall,
        output: (pullOut || pullErr || 'Already up to date.').trim(),
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Git pull failed.';
      res.status(409).json({
        error: 'GIT_PULL_FAILED',
        message: `Could not fast-forward pull automatically. Commit or stash local changes in VS Code first. (${msg})`,
      });
    }
  });

  // ------------------------------------------------------------
  // Operations & Finance Runtime, Local SQLite & Structured Gemini Endpoints
  // ------------------------------------------------------------
  let localDbHelpers: {
    isLocalInitialized: () => boolean;
    resolveLocalDbPath: () => string;
  } | null = null;
  let localRouterLoaded = false;

  try {
    const [{ isLocalInitialized, resolveLocalDbPath }, { createLocalApiRouter }] =
      await Promise.all([
        import('./src/server/localDb.ts'),
        import('./src/server/localRoutes.ts'),
      ]);
    localDbHelpers = { isLocalInitialized, resolveLocalDbPath };
    app.use('/api/local', createLocalApiRouter());
    localRouterLoaded = true;
  } catch (err) {
    console.warn(
      'Local SQLite mode unavailable in this Node runtime (cloud mode still active):',
      err instanceof Error ? err.message : String(err),
    );
    app.use('/api/local', (_req: Request, res: Response) => {
      res.status(503).json({
        error: 'LOCAL_SQLITE_UNAVAILABLE',
        message: 'Local SQLite mode requires Node 22.5+ with node:sqlite enabled.',
      });
    });
  }

  app.get('/api/runtime', (_req: Request, res: Response) => {
    const standalone =
      process.env.LOCAL_STANDALONE === 'true' || process.env.OFFLINE_MODE === 'true';
    let localInitialized = false;
    let localDbPath = '';
    if (localDbHelpers) {
      try {
        localInitialized = localDbHelpers.isLocalInitialized();
        localDbPath = localDbHelpers.resolveLocalDbPath();
      } catch {
        // ignore
      }
    }
    res.json({
      defaultMode: standalone && localRouterLoaded ? 'local' : 'firebase',
      standaloneForced: standalone && localRouterLoaded,
      localAvailable: localRouterLoaded,
      localInitialized,
      localDbPath,
      aiConfigured: Boolean(cleanEnvKey(process.env.GEMINI_API_KEY)),
    });
  });

  app.get('/api/gemini/status', (_req: Request, res: Response) => {
    const configured = Boolean(cleanEnvKey(process.env.GEMINI_API_KEY));
    res.json({
      configured,
      fastModel: GEMINI_FALLBACK_MODEL,
      deepModel: GEMINI_DEFAULT_MODEL,
      models: Array.from(ALLOWED_GEMINI_MODELS),
    });
  });

  app.get('/api/gemini/models', (_req: Request, res: Response) => {
    res.json({
      models: Array.from(ALLOWED_GEMINI_MODELS),
    });
  });

  app.post('/api/gemini/test', async (req: Request, res: Response) => {
    const ai = getOperationsGeminiClient(25_000);
    if (!ai) {
      res.status(503).json({
        code: 'no_key',
        message: 'GEMINI_API_KEY is not configured in Settings > Secrets.',
      });
      return;
    }

    const model = resolveOperationsModel(req.body?.model);
    try {
      const response = await withTimeout(
        ai.models.generateContent({
          model,
          contents: 'Reply with the single word OK.',
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        }),
        25_000,
        'Gemini connection test',
      );
      res.json({ reply: (response.text || 'OK').trim(), model });
    } catch (err) {
      const mapped = mapGeminiError(err);
      res.status(mapped.httpStatus).json({ code: mapped.code, message: mapped.message });
    }
  });

  app.post('/api/gemini/json', async (req: Request, res: Response) => {
    const ai = getOperationsGeminiClient(90_000);
    if (!ai) {
      res.status(503).json({
        code: 'no_key',
        message: 'GEMINI_API_KEY is not configured in Settings > Secrets.',
      });
      return;
    }

    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
    if (!prompt || prompt.length > 120_000) {
      res.status(400).json({
        code: 'bad_request',
        message: 'Prompt is required and must be under 120,000 characters.',
      });
      return;
    }

    let images: IncomingImage[] = [];
    try {
      images = parseImagesInput(req.body?.images);
    } catch (err) {
      const e = err as { httpStatus?: number; code?: string; message?: string };
      res.status(e.httpStatus || 400).json({
        code: e.code || 'image_rejected',
        message: e.message || 'Invalid images',
      });
      return;
    }

    const modelTier = req.body?.modelTier === 'complex' ? 'complex' : 'default';
    const requestedModel = resolveOperationsModel(req.body?.model);
    const responseSchema = resolveSchema(req.body?.schemaKind);

    const parts: Array<{ inlineData: { mimeType: string; data: string } } | { text: string }> = [
      ...images.map((img) => ({
        inlineData: {
          mimeType: img.mimeType,
          data: img.data,
        },
      })),
      {
        text: `${prompt}\n\nReply with one JSON object only, no other text.`,
      },
    ];

    const callModel = async (
      targetModel: string,
      level: ThinkingLevel,
      timeoutMs: number,
      useSchema: boolean,
    ) =>
      withTimeout(
        ai.models.generateContent({
          model: targetModel,
          contents: [{ role: 'user', parts }],
          config: {
            responseMimeType: 'application/json',
            ...(useSchema && responseSchema ? { responseSchema } : {}),
            thinkingConfig: { thinkingLevel: level },
          },
        }),
        timeoutMs,
        `Gemini document extraction (${targetModel})`,
      );

    const isRetryableError = (err: unknown): boolean => {
      const anyErr = err as { name?: string; status?: number; message?: string };
      const status = typeof anyErr?.status === 'number' ? anyErr.status : 0;
      const msg = String(anyErr?.message || '');
      return (
        status === 503 ||
        status === 504 ||
        status === 429 ||
        anyErr?.name === 'TimeoutError' ||
        /UNAVAILABLE|DEADLINE_EXCEEDED|RESOURCE_EXHAUSTED|high demand|temporarily unavailable|timed out/i.test(
          msg,
        )
      );
    };

    try {
      const primaryLevel = modelTier === 'complex' ? ThinkingLevel.MEDIUM : ThinkingLevel.LOW;
      const primaryTimeoutMs = requestedModel === GEMINI_DEFAULT_MODEL ? 25_000 : 45_000;
      let response;
      const started = Date.now();
      try {
        response = await callModel(requestedModel, primaryLevel, primaryTimeoutMs, true);
      } catch (firstErr) {
        if (!isRetryableError(firstErr) || Date.now() - started > 45_000) {
          throw firstErr;
        }
        const nextModel =
          requestedModel === GEMINI_DEFAULT_MODEL ? GEMINI_FALLBACK_MODEL : requestedModel;
        await new Promise((r) => setTimeout(r, 500));
        response = await callModel(nextModel, ThinkingLevel.LOW, 35_000, true);
      }

      const isComplete = (obj: Record<string, unknown> | null): boolean => {
        if (!obj) return false;
        if (req.body?.schemaKind === 'receipt') {
          return obj.error != null || 'items' in obj || 'total' in obj;
        }
        if (req.body?.schemaKind === 'bank_scan') {
          return obj.error != null || 'rows' in obj;
        }
        return true;
      };

      let parsed = extractJsonObjectFromModelText(String(response.text || ''));
      if (!isComplete(parsed)) {
        const retryModel =
          requestedModel === GEMINI_DEFAULT_MODEL ? GEMINI_FALLBACK_MODEL : requestedModel;
        try {
          const retryRes = await callModel(retryModel, ThinkingLevel.LOW, 35_000, true);
          const retryParsed = extractJsonObjectFromModelText(String(retryRes.text || ''));
          if (isComplete(retryParsed)) {
            parsed = retryParsed;
            response = retryRes;
          }
        } catch {
          // Keep original failure handling below
        }
      }

      if (!parsed) {
        const finishReason = response.candidates?.[0]?.finishReason || 'UNKNOWN';
        console.warn(
          `[gemini/json] Could not parse JSON (model=${requestedModel}, finishReason=${finishReason}, len=${String(response.text || '').length})`,
        );
        res.status(502).json({
          code: 'invalid_json',
          message: `Model output could not be parsed as JSON (${finishReason}).`,
        });
        return;
      }

      res.json({ data: parsed });
    } catch (err) {
      const mapped = mapGeminiError(err);
      res.status(mapped.httpStatus).json({ code: mapped.code, message: mapped.message });
    }
  });

  // ------------------------------------------------------------
  // Main Directory CMS & Central Plugin Store (Local SQLite / JSON)
  // ------------------------------------------------------------
  const {
    deleteLocalPluginRecord,
    getLocalPluginStoreInfo,
    listLocalDirectoryCards,
    listLocalPluginRecords,
    replaceLocalDirectoryCards,
    upsertLocalPluginRecord,
  } = await import('./src/server/pluginStore.ts');

  app.get('/api/directory-cards', async (_req: Request, res: Response) => {
    try {
      const [info, cards] = await Promise.all([
        getLocalPluginStoreInfo(),
        listLocalDirectoryCards(),
      ]);
      res.json({ ...info, cards });
    } catch (err) {
      res.status(500).json({
        error: 'DIRECTORY_LOAD_FAILED',
        message: err instanceof Error ? err.message : 'Failed to load directory cards.',
      });
    }
  });

  app.put('/api/directory-cards', async (req: Request, res: Response) => {
    if (!isLocalLoopbackRequest(req) && process.env.NODE_ENV === 'production') {
      res.status(403).json({
        error: 'CLOUD_FIRESTORE_REQUIRED',
        message: 'In cloud production mode, save Directory CMS changes via Firebase Admin sign-in.',
      });
      return;
    }
    const rawCards = req.body?.cards;
    if (!Array.isArray(rawCards)) {
      res.status(400).json({ error: 'INVALID_CARDS', message: 'cards must be an array.' });
      return;
    }
    try {
      const cards = await replaceLocalDirectoryCards(rawCards);
      res.json({ ok: true, cards });
    } catch (err) {
      res.status(400).json({
        error: 'DIRECTORY_SAVE_FAILED',
        message: err instanceof Error ? err.message : 'Failed to save directory cards.',
      });
    }
  });

  app.get('/api/plugin-records/:pluginId', async (req: Request, res: Response) => {
    try {
      const records = await listLocalPluginRecords(String(req.params.pluginId || ''));
      res.json({ records });
    } catch (err) {
      res.status(400).json({
        error: 'PLUGIN_RECORDS_LOAD_FAILED',
        message: err instanceof Error ? err.message : 'Failed to load plugin records.',
      });
    }
  });

  app.put('/api/plugin-records/:pluginId', async (req: Request, res: Response) => {
    if (!isLocalLoopbackRequest(req) && process.env.NODE_ENV === 'production') {
      res.status(403).json({
        error: 'CLOUD_FIRESTORE_REQUIRED',
        message: 'In cloud production mode, plugin writes use Central Firestore.',
      });
      return;
    }
    try {
      const record = await upsertLocalPluginRecord({
        id: String(req.body?.id || ''),
        pluginId: String(req.params.pluginId || ''),
        recordKey: String(req.body?.recordKey || ''),
        title: String(req.body?.title || ''),
        payload:
          req.body?.payload && typeof req.body.payload === 'object' ? req.body.payload : {},
        visibility: req.body?.visibility,
        ownerEmail: typeof req.body?.ownerEmail === 'string' ? req.body.ownerEmail : 'local-pc',
      });
      res.json({ ok: true, record });
    } catch (err) {
      res.status(400).json({
        error: 'PLUGIN_RECORD_SAVE_FAILED',
        message: err instanceof Error ? err.message : 'Failed to save plugin record.',
      });
    }
  });

  app.delete('/api/plugin-records/:pluginId/:recordId', async (req: Request, res: Response) => {
    if (!isLocalLoopbackRequest(req) && process.env.NODE_ENV === 'production') {
      res.status(403).json({
        error: 'CLOUD_FIRESTORE_REQUIRED',
        message: 'In cloud production mode, plugin deletes use Central Firestore.',
      });
      return;
    }
    try {
      const deleted = await deleteLocalPluginRecord(
        String(req.params.pluginId || ''),
        String(req.params.recordId || ''),
      );
      res.json({ ok: true, deleted });
    } catch (err) {
      res.status(400).json({
        error: 'PLUGIN_RECORD_DELETE_FAILED',
        message: err instanceof Error ? err.message : 'Failed to delete plugin record.',
      });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Kroma Studio running locally at http://localhost:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
