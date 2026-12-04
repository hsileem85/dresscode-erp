// ============================================================================
// DressCode ERP — Supabase Edge Function: upload-design-to-drive
// Securely uploads compressed model design images to the owner's 5 TB Google
// Drive via their private Google Apps Script Web App (`GOOGLE_DRIVE_UPLOAD_URL`)
// protected by `GOOGLE_DRIVE_UPLOAD_SECRET`.
// ============================================================================

import { createClient } from 'npm:@supabase/supabase-js@2';

const INTERNAL_DOMAIN = 'erp.dresscode-clothing.com';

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

interface UploadBody {
  base64?: string;
  mimeType?: string;
  fileName?: string;
  folderId?: string;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ ok: false, error: 'Method not allowed' }, 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  const driveWebhookUrl = (Deno.env.get('GOOGLE_DRIVE_UPLOAD_URL') || '').trim();
  const driveSecret = (Deno.env.get('GOOGLE_DRIVE_UPLOAD_SECRET') || '').trim();
  const defaultFolderId = (Deno.env.get('GOOGLE_DRIVE_FOLDER_ID') || '').trim();

  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ ok: false, error: 'Missing Supabase configuration' }, 500);
  }

  if (!driveWebhookUrl || !driveSecret) {
    return jsonResponse({
      ok: false,
      configured: false,
      reason: 'GOOGLE_DRIVE_UPLOAD_URL or GOOGLE_DRIVE_UPLOAD_SECRET is not set yet',
    });
  }

  // 1) Authenticate caller & verify approved DressCode ERP account
  const authHeader = req.headers.get('Authorization') || '';
  const token = authHeader.replace(/^Bearer\s+/i, '').trim();
  if (!token) {
    return jsonResponse({ ok: false, error: 'يجب تسجيل الدخول لرفع تصاميم الموديلات.' }, 401);
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data: userData, error: authErr } = await supabaseAdmin.auth.getUser(token);
  const callerEmail = (userData?.user?.email || '').trim().toLowerCase();
  if (authErr || !callerEmail) {
    return jsonResponse({ ok: false, error: 'جلسة الدخول غير صالحة أو منتهية.' }, 401);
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
      return jsonResponse({ ok: false, error: 'حسابك غير مفعّل لرفع الملفات.' }, 403);
    }
  }

  // 2) Parse upload request
  let body: UploadBody = {};
  try {
    body = (await req.json()) as UploadBody;
  } catch {
    return jsonResponse({ ok: false, error: 'Invalid JSON payload' }, 400);
  }

  const base64 = String(body.base64 || '').trim();
  if (!base64) {
    return jsonResponse({ ok: false, error: 'Missing image data' }, 400);
  }

  // Guard max payload size (~4 MB base64 ~ 3 MB image)
  if (base64.length > 5_500_000) {
    return jsonResponse({ ok: false, error: 'حجم الصورة كبير جداً. يرجى تقليل دقة الصورة.' }, 413);
  }

  const forwardPayload = {
    secret: driveSecret,
    base64,
    mimeType: String(body.mimeType || 'image/webp').trim(),
    fileName: String(body.fileName || `DressCode_Design_${Date.now()}.webp`).trim(),
    ...(body.folderId || defaultFolderId
      ? { folderId: (body.folderId || defaultFolderId).trim() }
      : {}),
  };

  try {
    const res = await fetch(driveWebhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(forwardPayload),
      redirect: 'follow',
    });

    const text = await res.text();
    let parsed: Record<string, unknown> = {};
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      return jsonResponse(
        {
          ok: false,
          error: `Google Drive Web App returned non-JSON response (HTTP ${res.status})`,
        },
        502
      );
    }

    if (!parsed.ok || typeof parsed.imageUrl !== 'string') {
      return jsonResponse(
        {
          ok: false,
          error: typeof parsed.error === 'string' ? parsed.error : 'Google Drive upload failed',
        },
        502
      );
    }

    return jsonResponse({
      ok: true,
      provider: 'google_drive',
      fileId: parsed.fileId,
      fileName: parsed.fileName,
      imageUrl: parsed.imageUrl,
      driveUrl: parsed.driveUrl,
    });
  } catch (err) {
    return jsonResponse(
      {
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to reach Google Drive uploader',
      },
      502
    );
  }
});
