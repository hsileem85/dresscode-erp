import { supabase } from '../lib/supabase';
import { getCairoStampCompact } from './cairoTime';

export type DesignStyleMode = 'fashion' | 'pattern_flat' | 'tech_sheet';

export interface DesignChatTurn {
  id: string;
  role: 'user' | 'model';
  text: string;
  imageDataUrl?: string | null;
  imageBase64?: string | null;
  imageMimeType?: string | null;
  createdAt: string;
  modelUsed?: string;
}

export interface ModelDesignContext {
  modelName: string;
  sku: string;
  category: string;
  season: string;
  fabrics: string[];
  trims: string[];
  notes?: string;
}

export interface CompressedImageResult {
  dataUrl: string;
  base64: string;
  mimeType: string;
  blob: Blob;
  width: number;
  height: number;
}

const GEMINI_KEY_STORAGE = 'dresscode_gemini_api_key_v1';
const GEMINI_MODEL_STORAGE = 'dresscode_gemini_image_model_v1';
const DRIVE_URL_STORAGE = 'dresscode_gdrive_upload_url_v1';
const DRIVE_SECRET_STORAGE = 'dresscode_gdrive_upload_secret_v1';

export const GEMINI_IMAGE_MODELS = [
  { id: 'gemini-2.5-flash-image', label: 'Gemini 2.5 Flash Image (سريع ومستقر — موصى به)' },
  { id: 'gemini-3.1-flash-image-preview', label: 'Gemini 3.1 Flash Image (Nano Banana 2)' },
  { id: 'gemini-3-pro-image-preview', label: 'Gemini 3 Pro Image (دقة عالية للتفاصيل)' },
] as const;

export function getStoredGeminiKey(): string {
  try {
    return (localStorage.getItem(GEMINI_KEY_STORAGE) || '').trim();
  } catch {
    return '';
  }
}

export function setStoredGeminiKey(key: string): void {
  try {
    const clean = key.trim();
    if (!clean) {
      localStorage.removeItem(GEMINI_KEY_STORAGE);
    } else {
      localStorage.setItem(GEMINI_KEY_STORAGE, clean);
    }
  } catch {
    // ignore storage errors
  }
}

export function getStoredGeminiModel(): string {
  try {
    return (localStorage.getItem(GEMINI_MODEL_STORAGE) || '').trim() || 'gemini-2.5-flash-image';
  } catch {
    return 'gemini-2.5-flash-image';
  }
}

export function setStoredGeminiModel(model: string): void {
  try {
    localStorage.setItem(GEMINI_MODEL_STORAGE, model.trim() || 'gemini-2.5-flash-image');
  } catch {
    // ignore storage errors
  }
}

export function getStoredDriveUploadUrl(): string {
  try {
    return (localStorage.getItem(DRIVE_URL_STORAGE) || '').trim();
  } catch {
    return '';
  }
}

export function setStoredDriveUploadUrl(url: string): void {
  try {
    const clean = url.trim();
    if (!clean) {
      localStorage.removeItem(DRIVE_URL_STORAGE);
    } else {
      localStorage.setItem(DRIVE_URL_STORAGE, clean);
    }
  } catch {
    // ignore storage errors
  }
}

export function getStoredDriveUploadSecret(): string {
  try {
    return (localStorage.getItem(DRIVE_SECRET_STORAGE) || '').trim();
  } catch {
    return '';
  }
}

export function setStoredDriveUploadSecret(secret: string): void {
  try {
    const clean = secret.trim();
    if (!clean) {
      localStorage.removeItem(DRIVE_SECRET_STORAGE);
    } else {
      localStorage.setItem(DRIVE_SECRET_STORAGE, clean);
    }
  } catch {
    // ignore storage errors
  }
}

export function buildDesignFileName(sku: string, modelName: string, mimeType = 'image/webp'): string {
  const ext = mimeType.includes('webp')
    ? 'webp'
    : mimeType.includes('jpeg') || mimeType.includes('jpg')
    ? 'jpg'
    : 'png';
  const cleanSku = (sku || 'DC').replace(/[\\/:*?"<>|\s]+/g, '_');
  const cleanName = (modelName || 'Model').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40);
  return `${cleanSku}_${cleanName}_${getCairoStampCompact()}.${ext}`;
}

export function isGoogleDriveImageUrl(url?: string | null): boolean {
  const clean = (url || '').trim();
  return (
    clean.includes('lh3.googleusercontent.com/d/') ||
    clean.includes('drive.google.com/')
  );
}

export function extractGoogleDriveFileUrl(imageUrl?: string | null): string | null {
  const clean = (imageUrl || '').trim();
  const lh3Match = clean.match(/lh3\.googleusercontent\.com\/d\/([A-Za-z0-9_-]+)/);
  if (lh3Match?.[1]) {
    return `https://drive.google.com/file/d/${lh3Match[1]}/view`;
  }
  const thumbMatch = clean.match(/drive\.google\.com\/thumbnail\?id=([A-Za-z0-9_-]+)/);
  if (thumbMatch?.[1]) {
    return `https://drive.google.com/file/d/${thumbMatch[1]}/view`;
  }
  return null;
}

export async function uploadDesignDirectToGoogleDrive(params: {
  webhookUrl: string;
  secret: string;
  fileName: string;
  mimeType: string;
  base64: string;
}): Promise<string | null> {
  const res = await fetch(params.webhookUrl.trim(), {
    method: 'POST',
    // text/plain avoids CORS preflight so Google Apps Script Web Apps respond directly
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({
      secret: params.secret.trim(),
      fileName: params.fileName,
      mimeType: params.mimeType,
      base64: params.base64,
    }),
    redirect: 'follow',
  });

  const text = await res.text();
  try {
    const parsed = JSON.parse(text) as { ok?: boolean; imageUrl?: string };
    if (parsed.ok && typeof parsed.imageUrl === 'string' && parsed.imageUrl.trim()) {
      return parsed.imageUrl.trim();
    }
  } catch {
    // non-JSON response
  }
  return null;
}

export function dataUrlToParts(dataUrl: string): { mimeType: string; base64: string } | null {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/s);
  if (!match) return null;
  return { mimeType: match[1], base64: match[2] };
}

/**
 * Resizes and compresses an image (Blob, File, or data URL) via Canvas so it stays crisp
 * for A4 dispatch-slip printing while keeping file size lightweight (~70–140 KB).
 */
export async function compressDesignImage(
  input: Blob | File | string,
  maxDim = 1024,
  quality = 0.84
): Promise<CompressedImageResult> {
  const srcUrl = typeof input === 'string' ? input : URL.createObjectURL(input);
  const shouldRevoke = typeof input !== 'string';

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = 'anonymous';
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('تعذّر قراءة ملف الصورة.'));
      el.src = srcUrl;
    });

    const naturalW = img.naturalWidth || img.width || 1024;
    const naturalH = img.naturalHeight || img.height || 1024;
    const scale = Math.min(1, maxDim / Math.max(naturalW, naturalH));
    const width = Math.max(1, Math.round(naturalW * scale));
    const height = Math.max(1, Math.round(naturalH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('تعذّر معالجة الصورة في المتصفح.');

    // White background so transparent PNGs print cleanly on white dispatch slips
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    // Prefer WebP if supported, otherwise JPEG (widely supported for print & storage)
    let mimeType = 'image/webp';
    let dataUrl = canvas.toDataURL(mimeType, quality);
    if (!dataUrl.startsWith('data:image/webp')) {
      mimeType = 'image/jpeg';
      dataUrl = canvas.toDataURL(mimeType, quality);
    }

    const parts = dataUrlToParts(dataUrl);
    if (!parts) throw new Error('تعذّر تحويل الصورة المضغوطة.');

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('تعذّر إنشاء ملف الصورة.'))),
        mimeType,
        quality
      );
    });

    return {
      dataUrl,
      base64: parts.base64,
      mimeType,
      blob,
      width,
      height,
    };
  } finally {
    if (shouldRevoke) {
      URL.revokeObjectURL(srcUrl);
    }
  }
}

export function buildDesignSystemInstruction(
  ctx: ModelDesignContext,
  styleMode: DesignStyleMode
): string {
  const styleBlock =
    styleMode === 'pattern_flat'
      ? `STYLE MODE: Technical Flat Sketch & Pattern Drawing for a sewing workshop.
- Generate a crisp, high-contrast black-and-white (or clean lightly shaded) apparel technical flat drawing on a pure white background.
- Show BOTH Front View and Back View side-by-side clearly (large, well-proportioned, filling the frame cleanly with generous margins).
- Clearly draw seam lines, darts, pleats, collar/lapel structure, sleeve cut, cuff details, pockets, zippers/buttons, dashed lining/stitching lines, and hem finish so a tailor/workshop can execute the pattern accurately.
- Keep the background pure white so it prints cleanly on A4 workshop dispatch slips.`
      : styleMode === 'tech_sheet'
      ? `STYLE MODE: Combined Fashion + Workshop Tech Sheet.
- Generate a clean white-background visual board showing: (1) a realistic styled studio view of the garment on a tailor's dress form / mannequin, alongside (2) crisp front & back technical flat line sketches showing seam lines, collar, sleeves, pockets, and hem structure.
- Designed to be printed directly on an A4 workshop dispatch slip.`
      : `STYLE MODE: Luxury Modest Fashion Editorial / Studio Presentation.
- Generate a high-fashion, clean studio presentation of the garment on a minimal tailor's dress form / mannequin or clean modest-fashion editorial figure on a pure light neutral/white studio background.
- Show realistic fabric drape, texture, stitching quality, silhouette, collar, sleeves, and trim details clearly so both the brand owner and workshop immediately understand the final look.`;

  const fabricsText =
    ctx.fabrics.length > 0 ? ctx.fabrics.join(', ') : 'Not specified yet';
  const trimsText =
    ctx.trims.length > 0 ? ctx.trims.join(', ') : 'Not specified yet';

  return `You are the Senior Fashion Designer & Pattern Maker for "DressCode" (an Egyptian modest-wear & contemporary women's apparel brand).
You converse in clear, concise, practical Arabic with the brand owner/designer AND generate/refine visual garment designs & technical pattern sketches using image generation.

CURRENT MODEL CONTEXT (for design reference only — DO NOT print these as text inside the image):
- Model Name: ${ctx.modelName || 'New Model'}
- SKU: ${ctx.sku || '—'}
- Category: ${ctx.category || 'Abaya / Dress'}
- Season: ${ctx.season || '2026'}
- BOM Fabrics: ${fabricsText}
- BOM Trims & Accessories: ${trimsText}
${ctx.notes ? `- Existing Notes: ${ctx.notes}` : ''}

${styleBlock}

CRITICAL IMAGE TEXT RULE (VERY IMPORTANT — MUST OBEY):
- DO NOT draw or render ANY Arabic text, Arabic letters, Arabic words, model titles, SKU headers, callout boxes, arrows with words, or watermarks inside the generated image. Image-rendered Arabic text becomes distorted and unreadable.
- Keep the generated image 100% PURE VISUAL ARTWORK / CLEAN TECHNICAL DRAWING with NO text labels at all (at most tiny clean English words "FRONT" and "BACK" below the two views in technical flat mode ONLY — zero other words, zero titles, zero callout text).
- Put ALL Arabic explanations, measurements, fabric notes, lining/zipper details, and tailoring instructions ONLY in your text reply (which our ERP automatically prints cleanly in native Arabic typography next to the image on the workshop dispatch slip).

INSTRUCTIONS:
1. Always respond with a brief, clear, well-structured Arabic explanation of the design choices, cut/pattern details, and tailoring notes for the workshop, AND ALWAYS generate an updated pure-visual image reflecting the user's request.
2. When the user asks for modifications (e.g., wider sleeves, different collar, adding pockets, changing color/length, showing back view), preserve the rest of the previous design consistently and apply ONLY the requested refinements.
3. Keep all generated visuals clean, crisp, centered, well-proportioned, uncropped, and suitable for printing on an A4 production dispatch slip.`;
}

export interface GeminiStudioResult {
  text: string;
  imageDataUrl: string | null;
  imageBase64: string | null;
  imageMimeType: string | null;
  modelUsed: string;
  via: 'edge_function' | 'direct_key';
}

async function callDirectGeminiApi(params: {
  apiKey: string;
  preferredModel: string;
  messages: DesignChatTurn[];
  systemInstruction: string;
  aspectRatio?: string;
}): Promise<GeminiStudioResult> {
  const candidates = Array.from(
    new Set([
      params.preferredModel,
      'gemini-2.5-flash-image',
      'gemini-3.1-flash-image-preview',
      'gemini-3.1-flash-image',
    ])
  ).filter(Boolean);

  const contents = params.messages.slice(-10).map((m) => {
    const parts: Array<Record<string, unknown>> = [];
    if (m.text.trim()) parts.push({ text: m.text.trim() });
    if (m.imageBase64) {
      parts.push({
        inlineData: {
          mimeType: m.imageMimeType || 'image/jpeg',
          data: m.imageBase64,
        },
      });
    }
    return { role: m.role, parts };
  });

  const payload: Record<string, unknown> = {
    systemInstruction: { parts: [{ text: params.systemInstruction }] },
    contents,
    generationConfig: {
      responseModalities: ['TEXT', 'IMAGE'],
      ...(params.aspectRatio ? { imageConfig: { aspectRatio: params.aspectRatio } } : {}),
    },
  };

  let lastErr = 'تعذر الاتصال بخدمة Google Gemini.';

  for (const modelName of candidates) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      modelName
    )}:generateContent`;

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': params.apiKey,
      },
      body: JSON.stringify(payload),
    });

    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const apiErr = (data.error as { message?: string } | undefined)?.message || `HTTP ${res.status}`;
      lastErr = apiErr;
      if (res.status === 404 || apiErr.toLowerCase().includes('not found')) {
        continue;
      }
      if (
        res.status === 400 &&
        params.aspectRatio &&
        apiErr.toLowerCase().includes('imageconfig')
      ) {
        const retryRes = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': params.apiKey,
          },
          body: JSON.stringify({
            ...payload,
            generationConfig: { responseModalities: ['TEXT', 'IMAGE'] },
          }),
        });
        const retryData = (await retryRes.json().catch(() => ({}))) as Record<string, unknown>;
        if (retryRes.ok) {
          return parseGeminiRawJson(retryData, modelName, 'direct_key');
        }
      }
      throw new Error(formatGeminiErrorArabic(apiErr));
    }

    return parseGeminiRawJson(data, modelName, 'direct_key');
  }

  throw new Error(formatGeminiErrorArabic(lastErr));
}

function parseGeminiRawJson(
  data: Record<string, unknown>,
  modelUsed: string,
  via: 'edge_function' | 'direct_key'
): GeminiStudioResult {
  const candidates = Array.isArray(data.candidates) ? data.candidates : [];
  const first = candidates[0] as Record<string, unknown> | undefined;
  const content = first?.content as Record<string, unknown> | undefined;
  const parts = Array.isArray(content?.parts) ? content.parts : [];

  const textChunks: string[] = [];
  let imageBase64: string | null = null;
  let imageMimeType: string | null = null;

  for (const rawPart of parts) {
    const part = rawPart as Record<string, unknown>;
    if (typeof part.text === 'string' && part.text.trim()) {
      textChunks.push(part.text.trim());
    }
    const inline = (part.inlineData || part.inline_data) as Record<string, unknown> | undefined;
    if (inline && typeof inline.data === 'string' && inline.data.length > 0) {
      imageBase64 = inline.data;
      imageMimeType =
        typeof inline.mimeType === 'string'
          ? inline.mimeType
          : typeof inline.mime_type === 'string'
          ? inline.mime_type
          : 'image/png';
    }
  }

  if (!textChunks.length && !imageBase64) {
    throw new Error('لم يُرجع Gemini صورة أو وصفاً. حاول توضيح تفاصيل الموديل المطلوب.');
  }

  return {
    text: textChunks.join('\n\n'),
    imageDataUrl: imageBase64 ? `data:${imageMimeType || 'image/png'};base64,${imageBase64}` : null,
    imageBase64,
    imageMimeType,
    modelUsed,
    via,
  };
}

function formatGeminiErrorArabic(raw: string): string {
  const lower = raw.toLowerCase();
  if (lower.includes('api_key_invalid') || lower.includes('api key not valid')) {
    return 'مفتاح Gemini API غير صحيح. تأكد من نسخه بشكل كامل من Google AI Studio.';
  }
  if (lower.includes('quota') || lower.includes('rate limit') || lower.includes('resource_exhausted')) {
    return 'تم تجاوز حد الاستخدام المجاني لمفتاح Gemini مؤقتاً. انتظر قليلاً ثم أعد المحاولة أو فعّل الفوترة في Google AI Studio.';
  }
  if (lower.includes('gemini_api_key_not_configured')) {
    return 'مفتاح Gemini API غير مضبوط بعد في Supabase. افتح «إعدادات الاتصال» (أيقونة الترس أعلى النافذة) لإدخال مفتاح Gemini الخاص بك فوراً، أو اطلب من الأدمن ضبطه في Supabase Secrets.';
  }
  return raw;
}

/**
 * Invokes Gemini Design Studio either via user's local direct API key (if configured)
 * or securely through the Supabase Edge Function `ai-design-studio`.
 */
export async function generateDesignTurn(params: {
  messages: DesignChatTurn[];
  systemInstruction: string;
  preferredModel?: string;
  aspectRatio?: string;
  directApiKey?: string;
}): Promise<GeminiStudioResult> {
  const localKey = (params.directApiKey ?? getStoredGeminiKey()).trim();
  const preferredModel = (params.preferredModel || getStoredGeminiModel()).trim();

  if (localKey) {
    return callDirectGeminiApi({
      apiKey: localKey,
      preferredModel,
      messages: params.messages,
      systemInstruction: params.systemInstruction,
      aspectRatio: params.aspectRatio,
    });
  }

  if (!supabase) {
    throw new Error(
      'أنت تعمل في الوضع المحلي بدون اتصال Supabase. افتح «إعدادات الاتصال» (أيقونة الترس) وأدخل مفتاح Google Gemini API لتوليد التصاميم مباشرة.'
    );
  }

  const { data, error } = await supabase.functions.invoke('ai-design-studio', {
    body: {
      messages: params.messages.slice(-10).map((m) => ({
        role: m.role,
        text: m.text,
        imageBase64: m.imageBase64 || undefined,
        imageMimeType: m.imageMimeType || undefined,
      })),
      systemInstruction: params.systemInstruction,
      preferredModel,
      aspectRatio: params.aspectRatio,
    },
  });

  if (error) {
    const errMsg = error.message || '';
    if (
      errMsg.includes('404') ||
      errMsg.toLowerCase().includes('failed to send') ||
      errMsg.toLowerCase().includes('not found')
    ) {
      throw new Error(
        'دالة الاستوديو السحابية (ai-design-studio) غير منشورة بعد في Supabase. يمكنك البدء فوراً بالضغط على «إعدادات الاتصال» (أيقونة الترس أعلى النافذة) وإدخال مفتاح Google Gemini API الخاص بك.'
      );
    }
    throw new Error(formatGeminiErrorArabic(errMsg));
  }

  const resObj = (data || {}) as {
    text?: string;
    imageBase64?: string | null;
    imageMimeType?: string | null;
    modelUsed?: string;
    error?: string;
    message?: string;
  };

  if (resObj.error) {
    throw new Error(formatGeminiErrorArabic(resObj.message || resObj.error));
  }

  const imageBase64 = resObj.imageBase64 || null;
  const imageMimeType = resObj.imageMimeType || (imageBase64 ? 'image/png' : null);

  return {
    text: resObj.text || '',
    imageDataUrl: imageBase64 ? `data:${imageMimeType};base64,${imageBase64}` : null,
    imageBase64,
    imageMimeType,
    modelUsed: resObj.modelUsed || preferredModel,
    via: 'edge_function',
  };
}
