import type { AiProviderId } from '../types/app';
import { lsGet, lsSet, lsDel } from './storage';

export interface ProviderConfig {
  id: AiProviderId;
  name: string;
  keyLS: string;
  fast: string;
  deep: string;
  placeholder: string;
}

const GEMINI_DEFAULT_FAST_MODEL = 'gemini-3.1-flash-lite';
const GEMINI_DEFAULT_DEEP_MODEL = 'gemini-4-hydrogen';
const ALLOWED_GEMINI_MODELS = new Set<string>([
  'gemini-4-hydrogen',
  'gemini-3.1-flash-lite',
]);

export const AI_PROVIDERS: Record<AiProviderId, ProviderConfig> = {
  gemini: {
    id: 'gemini',
    name: 'Google Gemini',
    keyLS: '',
    fast: GEMINI_DEFAULT_FAST_MODEL,
    deep: GEMINI_DEFAULT_DEEP_MODEL,
    placeholder: '',
  },
  anthropic: {
    id: 'anthropic',
    name: 'Anthropic Claude',
    keyLS: 'oh_apikey',
    fast: 'claude-sonnet-4-5',
    deep: 'claude-opus-4-5',
    placeholder: 'sk-ant-…',
  },
  openai: {
    id: 'openai',
    name: 'OpenAI',
    keyLS: 'oh_key_openai',
    fast: 'gpt-4.1-mini',
    deep: 'gpt-4.1',
    placeholder: 'sk-…',
  },
};

let serverGeminiConfigured: boolean | null = null;

function sanitizeGeminiModel(name: string, fallback = GEMINI_DEFAULT_FAST_MODEL): string {
  const trimmed = name.trim();
  return ALLOWED_GEMINI_MODELS.has(trimmed) ? trimmed : fallback;
}

export function getActiveProvider(): AiProviderId {
  const p = lsGet('oh_provider') as AiProviderId | null;
  return p && AI_PROVIDERS[p] ? p : 'gemini';
}

export function setActiveProvider(p: AiProviderId): void {
  lsSet('oh_provider', p);
}

export function getProviderKey(p: AiProviderId): string {
  if (p === 'gemini') return '';
  return (lsGet(AI_PROVIDERS[p].keyLS) || '').trim();
}

export function setProviderKey(p: AiProviderId, key: string): void {
  if (p === 'gemini') {
    // Clean up any legacy browser-stored Gemini key if present
    lsDel('oh_key_gemini');
    return;
  }
  if (key.trim()) lsSet(AI_PROVIDERS[p].keyLS, key.trim());
  else lsDel(AI_PROVIDERS[p].keyLS);
}

export function getProviderModels(p: AiProviderId): { fast: string; deep: string } {
  const rawFast =
    (lsGet('oh_model_' + p) || (p === 'anthropic' ? lsGet('oh_model') : '') || '').trim() ||
    AI_PROVIDERS[p].fast;
  const rawDeep =
    (
      lsGet('oh_model_deep_' + p) ||
      (p === 'anthropic' ? lsGet('oh_model_deep') : '') ||
      ''
    ).trim() || AI_PROVIDERS[p].deep;

  if (p === 'gemini') {
    return {
      fast: sanitizeGeminiModel(rawFast, GEMINI_DEFAULT_FAST_MODEL),
      deep: sanitizeGeminiModel(rawDeep, GEMINI_DEFAULT_DEEP_MODEL),
    };
  }
  return { fast: rawFast, deep: rawDeep };
}

export function setProviderModels(p: AiProviderId, fast: string, deep: string): void {
  if (p === 'gemini') {
    const f = sanitizeGeminiModel(fast, GEMINI_DEFAULT_FAST_MODEL);
    const d = sanitizeGeminiModel(deep, GEMINI_DEFAULT_DEEP_MODEL);
    lsSet('oh_model_gemini', f);
    lsSet('oh_model_deep_gemini', d);
    return;
  }
  if (fast.trim()) lsSet('oh_model_' + p, fast.trim());
  else lsDel('oh_model_' + p);
  if (deep.trim()) lsSet('oh_model_deep_' + p, deep.trim());
  else lsDel('oh_model_deep_' + p);
}

const blobToBase64 = (blob: Blob): Promise<string> =>
  new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => res(String(fr.result).split(',')[1] || '');
    fr.onerror = () => rej(fr.error);
    fr.readAsDataURL(blob);
  });

function mapHttpError(status: number, body: unknown): string {
  const msg = JSON.stringify(body || {});
  if (status === 401 || status === 403) return 'bad_key';
  if (/API key not valid|API_KEY_INVALID/i.test(msg)) return 'bad_key';
  if (/insufficient_quota|credit balance|billing/i.test(msg)) return 'no_credit';
  if (status === 429) return 'rate_limited';
  if (status === 404 || (status === 400 && /model/i.test(msg))) return 'bad_model';
  return 'upstream_error';
}

interface ContentPart {
  type: 'image' | 'text';
  mime?: string;
  data?: string;
  text?: string;
}

function getHeaders(p: AiProviderId, key: string): Record<string, string> {
  if (p === 'anthropic') {
    return {
      'x-api-key': key,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    };
  }
  return { authorization: 'Bearer ' + key };
}

function getUrl(p: AiProviderId): string {
  if (p === 'anthropic') return 'https://api.anthropic.com/v1/messages';
  return 'https://api.openai.com/v1/responses';
}

function getBody(
  p: AiProviderId,
  model: string,
  parts: ContentPart[],
  max: number,
  json: boolean,
): unknown {
  if (p === 'anthropic') {
    return {
      model,
      max_tokens: max || 8000,
      messages: [
        {
          role: 'user',
          content: parts.map((pt) =>
            pt.type === 'image'
              ? {
                  type: 'image',
                  source: { type: 'base64', media_type: pt.mime, data: pt.data },
                }
              : { type: 'text', text: pt.text },
          ),
        },
      ],
    };
  }
  return {
    model,
    input: [
      {
        role: 'user',
        content: parts.map((pt) =>
          pt.type === 'image'
            ? { type: 'input_image', image_url: `data:${pt.mime};base64,${pt.data}` }
            : { type: 'input_text', text: pt.text },
        ),
      },
    ],
    ...(json ? { text: { format: { type: 'json_object' } } } : {}),
  };
}

function extractText(p: AiProviderId, body: any): string {
  if (p === 'anthropic') {
    return (body && Array.isArray(body.content) ? body.content : [])
      .filter((x: any) => x.type === 'text')
      .map((x: any) => x.text)
      .join('');
  }
  return ((body && body.output) || [])
    .filter((o: any) => o.type === 'message')
    .flatMap((o: any) => o.content || [])
    .filter((c: any) => c.type === 'output_text')
    .map((c: any) => c.text)
    .join('');
}

async function callDirectProvider(
  p: 'anthropic' | 'openai',
  model: string,
  parts: ContentPart[],
  signal?: AbortSignal,
  max = 8000,
  json = false,
): Promise<string> {
  const key = getProviderKey(p);
  if (!key) throw { code: 'no_key' };

  let res: Response;
  try {
    res = await fetch(getUrl(p), {
      method: 'POST',
      signal,
      headers: { 'content-type': 'application/json', ...getHeaders(p, key) },
      body: JSON.stringify(getBody(p, model, parts, max, json)),
    });
  } catch (e: any) {
    if (e && e.name === 'AbortError') throw { code: 'cancelled' };
    throw { code: 'network' };
  }

  let body: any = null;
  try {
    body = await res.json();
  } catch {
    // ignore
  }
  if (!res.ok) {
    throw {
      code: mapHttpError(res.status, body),
      message: String(body?.error?.message || body?.error || ''),
    };
  }
  return extractText(p, body);
}

async function fetchServerGeminiStatus(): Promise<boolean> {
  try {
    const res = await fetch('/api/gemini/status');
    if (!res.ok) {
      serverGeminiConfigured = false;
      return false;
    }
    const body = await res.json();
    serverGeminiConfigured = Boolean(body?.configured);
    return serverGeminiConfigured;
  } catch {
    serverGeminiConfigured = false;
    return false;
  }
}

export const aiSample = {
  hasKey(): boolean {
    const p = getActiveProvider();
    if (p === 'gemini') {
      return Boolean(serverGeminiConfigured);
    }
    return !!getProviderKey(p);
  },
  isServerGeminiConfigured(): boolean {
    return Boolean(serverGeminiConfigured);
  },
  async refreshServerStatus(): Promise<boolean> {
    // Clean up any legacy browser-stored Gemini key
    lsDel('oh_key_gemini');
    return fetchServerGeminiStatus();
  },
  async limits() {
    const p = getActiveProvider();
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      throw { code: 'offline', message: 'No internet connection.' };
    }
    if (p === 'gemini') {
      if (serverGeminiConfigured === null) {
        await fetchServerGeminiStatus();
      }
      if (!serverGeminiConfigured) throw { code: 'no_key' };
      return {
        images: {
          maxCount: 10,
          maxInputBytes: 5e6,
          mediaTypes: ['image/jpeg', 'image/png', 'image/webp'],
        },
      };
    }
    if (!this.hasKey()) throw { code: 'no_key' };
    return { images: { maxCount: 10, maxInputBytes: 5e6, mediaTypes: ['image/jpeg'] } };
  },
  async json(
    prompt: string,
    opts?: {
      images?: Blob | Blob[];
      signal?: AbortSignal;
      modelTier?: 'default' | 'complex';
      schemaKind?: 'receipt' | 'bank_scan';
    },
  ): Promise<any> {
    const p = getActiveProvider();
    const imgs = opts?.images
      ? Array.isArray(opts.images)
        ? opts.images
        : [opts.images]
      : [];

    if (p === 'gemini') {
      const encodedImages = await Promise.all(
        imgs.map(async (b) => ({
          mimeType: b.type || 'image/jpeg',
          data: await blobToBase64(b),
        })),
      );
      const m = getProviderModels('gemini');
      const model = opts?.modelTier === 'complex' ? m.deep : m.fast;

      const ac = new AbortController();
      let timedOut = false;
      const onExternalAbort = () => ac.abort();
      if (opts?.signal) {
        if (opts.signal.aborted) ac.abort();
        else opts.signal.addEventListener('abort', onExternalAbort, { once: true });
      }
      const timer = setTimeout(() => {
        timedOut = true;
        ac.abort();
      }, 115_000);

      let res: Response;
      try {
        res = await fetch('/api/gemini/json', {
          method: 'POST',
          signal: ac.signal,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            prompt,
            images: encodedImages,
            modelTier: opts?.modelTier || 'default',
            model,
            schemaKind: opts?.schemaKind,
          }),
        });
      } catch (e: any) {
        if (timedOut) throw { code: 'timeout' };
        if (e && e.name === 'AbortError') throw { code: 'cancelled' };
        throw { code: 'network' };
      } finally {
        clearTimeout(timer);
        opts?.signal?.removeEventListener('abort', onExternalAbort);
      }

      let body: any = null;
      try {
        body = await res.json();
      } catch {
        // ignore
      }
      if (!res.ok) {
        throw {
          code: String(body?.code || mapHttpError(res.status, body)),
          message: String(body?.message || `HTTP ${res.status}`),
        };
      }
      const data = body?.data;
      if (!data || typeof data !== 'object' || Array.isArray(data)) {
        throw { code: 'invalid_json' };
      }
      serverGeminiConfigured = true;
      return data;
    }

    const parts: ContentPart[] = [];
    for (const b of imgs) {
      parts.push({
        type: 'image',
        mime: b.type || 'image/jpeg',
        data: await blobToBase64(b),
      });
    }
    parts.push({
      type: 'text',
      text: prompt + '\n\nReply with one JSON object only, no other text.',
    });
    const m = getProviderModels(p);
    const txt = await callDirectProvider(
      p,
      opts?.modelTier === 'complex' ? m.deep : m.fast,
      parts,
      opts?.signal,
      8000,
      true,
    );
    const fenceMatch = txt.match(/```(?:json)?\s*([\s\S]*?)```/i);
    const s = (fenceMatch ? fenceMatch[1] : txt).replace(/^```(?:json)?\s*|\s*```$/gi, '').trim();
    const a = s.indexOf('{');
    const z = s.lastIndexOf('}');
    let v: any;
    try {
      v = JSON.parse(a >= 0 && z > a ? s.slice(a, z + 1) : s);
    } catch {
      throw { code: 'invalid_json' };
    }
    if (Array.isArray(v) && v.length > 0 && v[0] && typeof v[0] === 'object') {
      v = v[0];
    }
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw { code: 'invalid_json' };
    return v;
  },
  async test(p?: AiProviderId): Promise<string> {
    const prov = p || getActiveProvider();
    if (prov === 'gemini') {
      const ac = new AbortController();
      const timer = setTimeout(() => ac.abort('timeout'), 30_000);
      let res: Response;
      try {
        res = await fetch('/api/gemini/test', {
          method: 'POST',
          signal: ac.signal,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ model: getProviderModels('gemini').fast }),
        });
      } catch (err: any) {
        if (err?.name === 'AbortError' || ac.signal.aborted) {
          throw {
            code: 'timeout',
            message:
              'Connection test timed out after 30 seconds. Try switching Normal reading to gemini-3.1-flash-lite or check GEMINI_API_KEY in Settings > Secrets.',
          };
        }
        throw { code: 'network', message: 'Could not reach the application server.' };
      } finally {
        clearTimeout(timer);
      }
      let body: any = null;
      try {
        body = await res.json();
      } catch {
        // ignore
      }
      if (!res.ok) {
        if (body?.code === 'no_key') serverGeminiConfigured = false;
        throw {
          code: String(body?.code || mapHttpError(res.status, body)),
          message: String(body?.message || `Server returned HTTP ${res.status}.`),
        };
      }
      serverGeminiConfigured = true;
      return String(body?.reply || 'OK');
    }

    return callDirectProvider(
      prov,
      getProviderModels(prov).fast,
      [{ type: 'text', text: 'Reply with the single word OK.' }],
      undefined,
      30,
      false,
    );
  },
  async listModels(p?: AiProviderId): Promise<string[]> {
    const prov = p || getActiveProvider();
    if (prov === 'gemini') {
      let res: Response;
      try {
        res = await fetch('/api/gemini/models');
      } catch {
        throw { code: 'network' };
      }
      let body: any = null;
      try {
        body = await res.json();
      } catch {
        // ignore
      }
      if (!res.ok) throw { code: mapHttpError(res.status, body) };
      return Array.isArray(body?.models) ? body.models : [];
    }

    const key = getProviderKey(prov);
    if (!key) throw { code: 'no_key' };
    const url =
      prov === 'anthropic'
        ? 'https://api.anthropic.com/v1/models?limit=100'
        : 'https://api.openai.com/v1/models';
    let res: Response;
    try {
      res = await fetch(url, { headers: getHeaders(prov, key) });
    } catch {
      throw { code: 'network' };
    }
    let body: any = null;
    try {
      body = await res.json();
    } catch {
      // ignore
    }
    if (!res.ok) throw { code: mapHttpError(res.status, body) };
    return ((body && body.data) || []).map((m: any) => String(m.id)).sort();
  },
};


