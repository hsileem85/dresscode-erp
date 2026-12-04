// ============================================================================
// DressCode ERP — Supabase Edge Function: ai-design-studio
// Secure server-side proxy for Gemini conversational fashion & pattern design
// with native image generation (`responseModalities: ["TEXT", "IMAGE"]`).
//
// Security:
//   - Requires valid Supabase Bearer JWT from an approved DressCode ERP user.
//   - Keeps `GEMINI_API_KEY` safely inside Supabase Secrets (never exposed to browser).
//   - Supports automatic fallback across Gemini image-capable models.
// ============================================================================

import { createClient } from 'npm:@supabase/supabase-js@2';

const INTERNAL_DOMAIN = 'erp.dresscode-clothing.com';
const DEFAULT_MODEL_CANDIDATES = [
  'gemini-2.5-flash-image',
  'gemini-3.1-flash-image-preview',
  'gemini-3.1-flash-image',
];

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8' },
  });
}

interface IncomingMessage {
  role: 'user' | 'model';
  text?: string;
  imageBase64?: string;
  imageMimeType?: string;
}

interface DesignRequestBody {
  messages?: IncomingMessage[];
  systemInstruction?: string;
  preferredModel?: string;
  aspectRatio?: string;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  const geminiApiKey = (Deno.env.get('GEMINI_API_KEY') || '').trim();

  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ error: 'Supabase service configuration missing' }, 500);
  }

  if (!geminiApiKey) {
    return jsonResponse(
      {
        error: 'GEMINI_API_KEY_NOT_CONFIGURED',
        message:
          'مفتاح Gemini API غير مضبوط بعد في Supabase Secrets. يمكن للأدمن ضبطه عبر supabase secrets set GEMINI_API_KEY=... أو إدخال مفتاح مؤقت في إعدادات الاستوديو.',
      },
      503
    );
  }

  // 1) Authenticate & verify the caller is an approved DressCode ERP user
  const authHeader = req.headers.get('Authorization') || '';
  const token = authHeader.replace(/^Bearer\s+/i, '').trim();
  if (!token) {
    return jsonResponse({ error: 'يجب تسجيل الدخول لاستخدام استوديو التصميم الذكي.' }, 401);
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data: userData, error: authErr } = await supabaseAdmin.auth.getUser(token);
  const callerEmail = (userData?.user?.email || '').trim().toLowerCase();
  if (authErr || !callerEmail) {
    return jsonResponse({ error: 'جلسة الدخول غير صالحة أو منتهية.' }, 401);
  }

  const isBuiltInAdmin = callerEmail === `admin@${INTERNAL_DOMAIN}`;
  if (!isBuiltInAdmin) {
    const { data: roleRow } = await supabaseAdmin
      .from('user_roles')
      .select('approval_status')
      .ilike('email', callerEmail)
      .limit(1)
      .maybeSingle();

    if (roleRow && 'approval_status' in roleRow && roleRow.approval_status !== 'approved') {
      return jsonResponse({ error: 'حسابك غير مفعّل بعد لاستخدام استوديو التصميم.' }, 403);
    }
  }

  // 2) Parse & sanitize conversational turns
  let body: DesignRequestBody = {};
  try {
    body = (await req.json()) as DesignRequestBody;
  } catch {
    return jsonResponse({ error: 'بيانات الطلب غير صالحة.' }, 400);
  }

  const rawMessages = Array.isArray(body.messages) ? body.messages : [];
  if (rawMessages.length === 0) {
    return jsonResponse({ error: 'يرجى كتابة وصف للتصميم المطلوب.' }, 400);
  }

  // Keep recent turns to stay well within payload limits while preserving visual context
  const trimmedMessages = rawMessages.slice(-10);
  const contents = trimmedMessages
    .map((m) => {
      const parts: Array<Record<string, unknown>> = [];
      if (m.text && m.text.trim()) {
        parts.push({ text: m.text.trim() });
      }
      if (m.imageBase64 && m.imageBase64.trim()) {
        parts.push({
          inlineData: {
            mimeType: m.imageMimeType || 'image/jpeg',
            data: m.imageBase64.trim(),
          },
        });
      }
      if (parts.length === 0) return null;
      return {
        role: m.role === 'model' ? 'model' : 'user',
        parts,
      };
    })
    .filter((entry): entry is { role: 'user' | 'model'; parts: Array<Record<string, unknown>> } =>
      Boolean(entry)
    );

  if (contents.length === 0 || contents[contents.length - 1].role !== 'user') {
    return jsonResponse({ error: 'يجب أن تنتهي المحادثة برسالة من المصمم.' }, 400);
  }

  // Build ordered candidate list of Gemini image models
  const envModel = (Deno.env.get('GEMINI_IMAGE_MODEL') || '').trim();
  const requestedModel = (body.preferredModel || '').trim();
  const candidates = Array.from(
    new Set(
      [requestedModel, envModel, ...DEFAULT_MODEL_CANDIDATES].filter(
        (m): m is string => Boolean(m) && /^[a-z0-9._-]+$/i.test(m)
      )
    )
  );

  const requestPayload: Record<string, unknown> = {
    contents,
    generationConfig: {
      responseModalities: ['TEXT', 'IMAGE'],
      ...(body.aspectRatio ? { imageConfig: { aspectRatio: body.aspectRatio } } : {}),
    },
  };

  if (body.systemInstruction && body.systemInstruction.trim()) {
    requestPayload.systemInstruction = {
      parts: [{ text: body.systemInstruction.trim() }],
    };
  }

  let lastError = 'تعذر الاتصال بخدمة Gemini لتوليد التصميم.';
  let lastStatus = 502;

  for (const modelName of candidates) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      modelName
    )}:generateContent`;

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': geminiApiKey,
      },
      body: JSON.stringify(requestPayload),
    });

    const data = await res.json().catch(() => ({}));

    if (!res.ok) {
      const apiMsg =
        typeof data?.error?.message === 'string'
          ? data.error.message
          : `Gemini HTTP ${res.status}`;
      lastError = apiMsg;
      lastStatus = res.status;

      // Retry next candidate only on model-not-found / unsupported modality errors
      if (res.status === 404 || apiMsg.toLowerCase().includes('not found')) {
        continue;
      }
      // If aspectRatio inside imageConfig was rejected by an older model, retry once without imageConfig
      if (
        res.status === 400 &&
        body.aspectRatio &&
        apiMsg.toLowerCase().includes('imageconfig')
      ) {
        const retryPayload = {
          ...requestPayload,
          generationConfig: { responseModalities: ['TEXT', 'IMAGE'] },
        };
        const retryRes = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': geminiApiKey,
          },
          body: JSON.stringify(retryPayload),
        });
        const retryData = await retryRes.json().catch(() => ({}));
        if (retryRes.ok) {
          return extractGeminiResponse(retryData, modelName);
        }
      }
      break;
    }

    return extractGeminiResponse(data, modelName);
  }

  return jsonResponse({ error: lastError }, lastStatus >= 400 && lastStatus < 600 ? lastStatus : 502);
});

function extractGeminiResponse(data: Record<string, unknown>, modelUsed: string): Response {
  const candidates = Array.isArray(data?.candidates) ? data.candidates : [];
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
    const blockReason = (data?.promptFeedback as Record<string, unknown> | undefined)?.blockReason;
    return jsonResponse(
      {
        error: blockReason
          ? `تم حظر الطلب من سياسة الأمان في Gemini (${String(blockReason)}). جرّب صياغة وصف التصميم بشكل مختلف.`
          : 'لم يُرجع Gemini نصاً أو صورة. حاول توضيح وصف الموديل أكثر.',
      },
      422
    );
  }

  return jsonResponse({
    text: textChunks.join('\n\n'),
    imageBase64,
    imageMimeType,
    modelUsed,
  });
}
