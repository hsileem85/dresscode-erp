// ============================================================================
// DressCode ERP — Supabase Edge Function: notify-admin-signup
// Sends Arabic RTL email notifications via Resend API when:
//   1) A new prospective user signs up (triggers admin notification to
//      hsileem@outlook.com & homaaboshita@gmail.com — configurable via
//      ADMIN_NOTIFY_EMAILS secret).
//   2) An Admin approves a user account (optional welcome email to the user).
//
// Accepts BOTH:
//   - Supabase Database Webhook payload (INSERT on public.user_roles)
//   - Direct frontend invocation via supabase.functions.invoke('notify-admin-signup')
//
// Anti-spam & deduplication:
//   - Verifies that the email exists in `public.user_roles` with
//     `approval_status = 'pending'` and `notified_at IS NULL`.
//   - Atomically stamps `notified_at` before sending to prevent duplicate emails.
// ============================================================================

import { createClient } from 'npm:@supabase/supabase-js@2';

const DEFAULT_ADMIN_EMAILS = ['hsileem@outlook.com', 'homaaboshita@gmail.com'];
const INTERNAL_DOMAIN = 'erp.dresscode-clothing.com';
const APP_URL = 'https://erp.dresscode-clothing.com';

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

function escapeHtml(raw: string): string {
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function formatDisplayAccount(email: string): string {
  const clean = email.trim().toLowerCase();
  const suffix = `@${INTERNAL_DOMAIN}`;
  if (clean.endsWith(suffix)) {
    return `${clean.slice(0, -suffix.length)} (اسم مستخدم)`;
  }
  return clean;
}

function formatCairoTimestamp(iso?: string | null): string {
  const d = iso ? new Date(iso) : new Date();
  const safe = Number.isNaN(d.getTime()) ? new Date() : d;
  return safe.toLocaleString('ar-EG', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getAdminRecipients(): string[] {
  const envVal = (Deno.env.get('ADMIN_NOTIFY_EMAILS') || '').trim();
  if (!envVal) return DEFAULT_ADMIN_EMAILS;
  const parsed = envVal
    .split(/[,;\s]+/)
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s.includes('@'));
  return parsed.length > 0 ? parsed : DEFAULT_ADMIN_EMAILS;
}

async function sendResendEmail(params: {
  apiKey: string;
  from: string;
  to: string[];
  subject: string;
  html: string;
}): Promise<{ ok: boolean; id?: string; error?: string }> {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: params.from,
      to: params.to,
      subject: params.subject,
      html: params.html,
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    return {
      ok: false,
      error: typeof data?.message === 'string' ? data.message : `Resend HTTP ${res.status}`,
    };
  }
  return { ok: true, id: typeof data?.id === 'string' ? data.id : undefined };
}

function buildPendingSignupEmailHtml(params: {
  accountLabel: string;
  displayName: string;
  requestedAtCairo: string;
  requestNotes?: string | null;
}): string {
  const safeAccount = escapeHtml(params.accountLabel);
  const safeName = escapeHtml(params.displayName || 'غير محدد');
  const safeTime = escapeHtml(params.requestedAtCairo);
  const safeNotes = params.requestNotes ? escapeHtml(params.requestNotes) : '';

  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>طلب تسجيل جديد — DressCode ERP</title>
</head>
<body style="margin:0;padding:24px;background:#F7F6F3;font-family:'Segoe UI',Tahoma,Arial,sans-serif;color:#1A1A1E;direction:rtl;">
  <div style="max-width:560px;margin:0 auto;background:#FFFFFF;border:1px solid #E5E3DD;border-radius:18px;overflow:hidden;box-shadow:0 8px 24px rgba(26,26,30,0.06);">
    <div style="background:#1A1A1E;padding:24px 28px;text-align:center;">
      <div style="display:inline-block;width:44px;height:44px;line-height:44px;border-radius:12px;background:linear-gradient(135deg,#BD956D,#8E6742);color:#FFFFFF;font-size:18px;font-weight:700;letter-spacing:1px;margin-bottom:10px;">
        DC
      </div>
      <div style="color:#FFFFFF;font-size:18px;font-weight:700;letter-spacing:3px;">DRESSCODE ERP</div>
      <div style="color:#DFB88C;font-size:13px;margin-top:6px;">إشعار بطلب تسجيل عضو جديد بانتظار موافقة الأدمن</div>
    </div>

    <div style="padding:26px 28px;line-height:1.75;font-size:14px;">
      <p style="margin:0 0 14px 0;">مرحباً مدير النظام،</p>
      <p style="margin:0 0 18px 0;color:#4B4A46;">
        قام مستخدم جديد بطلب إنشاء حساب على <strong>DressCode ERP</strong>. الحساب حالياً في حالة
        <span style="display:inline-block;background:#FEF3C7;color:#92400E;padding:2px 10px;border-radius:999px;font-size:12px;font-weight:700;">بانتظار الموافقة</span>
        ولن يتمكن من الدخول أو عرض أي بيانات إلا بعد اعتمادك.
      </p>

      <table style="width:100%;border-collapse:collapse;background:#FAF9F7;border:1px solid #EAE8E2;border-radius:12px;margin-bottom:20px;">
        <tr>
          <td style="padding:10px 14px;color:#6E6C66;font-size:12px;border-bottom:1px solid #EFECE6;width:36%;">الاسم / الصفة</td>
          <td style="padding:10px 14px;font-weight:700;color:#1A1A1E;border-bottom:1px solid #EFECE6;">${safeName}</td>
        </tr>
        <tr>
          <td style="padding:10px 14px;color:#6E6C66;font-size:12px;border-bottom:1px solid #EFECE6;">الحساب المسجّل</td>
          <td style="padding:10px 14px;font-family:monospace;font-weight:700;color:#1A1A1E;direction:ltr;text-align:right;border-bottom:1px solid #EFECE6;">${safeAccount}</td>
        </tr>
        <tr>
          <td style="padding:10px 14px;color:#6E6C66;font-size:12px;${safeNotes ? 'border-bottom:1px solid #EFECE6;' : ''}">توقيت الطلب (القاهرة)</td>
          <td style="padding:10px 14px;font-weight:600;color:#1A1A1E;${safeNotes ? 'border-bottom:1px solid #EFECE6;' : ''}">${safeTime}</td>
        </tr>
        ${
          safeNotes
            ? `<tr>
          <td style="padding:10px 14px;color:#6E6C66;font-size:12px;">ملاحظات المتقدم</td>
          <td style="padding:10px 14px;color:#4B4A46;">${safeNotes}</td>
        </tr>`
            : ''
        }
      </table>

      <div style="text-align:center;margin:24px 0 12px 0;">
        <a href="${APP_URL}" style="display:inline-block;background:#1A1A1E;color:#FFFFFF;text-decoration:none;padding:12px 26px;border-radius:12px;font-weight:700;font-size:14px;">
          فتح لوحة الموافقات في DressCode ERP
        </a>
      </div>

      <p style="margin:16px 0 0 0;font-size:12px;color:#6E6C66;text-align:center;">
        سجّل الدخول بحساب الأدمن ثم انتقل إلى <strong>سجل التدقيق والأرشفة ← طلبات التسجيل المعلّقة</strong> للاعتماد أو الرفض.
      </p>
    </div>

    <div style="background:#FAF9F7;border-top:1px solid #EAE8E2;padding:14px 24px;text-align:center;font-size:11px;color:#8E8C84;">
      DressCode ERP • ${APP_URL}
    </div>
  </div>
</body>
</html>`;
}

function buildApprovedUserEmailHtml(params: { displayName: string; role: string }): string {
  const safeName = escapeHtml(params.displayName || 'عضو فريق DressCode');
  const roleLabel = params.role === 'admin' ? 'مدير النظام (Admin)' : 'مدخل بيانات (Staff)';

  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>تم تفعيل حسابك — DressCode ERP</title>
</head>
<body style="margin:0;padding:24px;background:#F7F6F3;font-family:'Segoe UI',Tahoma,Arial,sans-serif;color:#1A1A1E;direction:rtl;">
  <div style="max-width:540px;margin:0 auto;background:#FFFFFF;border:1px solid #E5E3DD;border-radius:18px;overflow:hidden;">
    <div style="background:#1A1A1E;padding:22px 26px;text-align:center;">
      <div style="color:#FFFFFF;font-size:18px;font-weight:700;letter-spacing:3px;">DRESSCODE ERP</div>
      <div style="color:#86EFAC;font-size:13px;margin-top:6px;">تم اعتماد وتفعيل حسابك بنجاح ✓</div>
    </div>
    <div style="padding:24px 26px;line-height:1.75;font-size:14px;">
      <p style="margin:0 0 12px 0;">مرحباً <strong>${safeName}</strong>،</p>
      <p style="margin:0 0 18px 0;color:#4B4A46;">
        وافق مدير النظام على طلب انضمامك إلى <strong>DressCode ERP</strong> بصلاحية
        <strong>${escapeHtml(roleLabel)}</strong>. يمكنك الآن تسجيل الدخول مباشرة.
      </p>
      <div style="text-align:center;margin:20px 0;">
        <a href="${APP_URL}" style="display:inline-block;background:#A67C52;color:#FFFFFF;text-decoration:none;padding:12px 26px;border-radius:12px;font-weight:700;font-size:14px;">
          تسجيل الدخول إلى DressCode ERP
        </a>
      </div>
    </div>
  </div>
</body>
</html>`;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ sent: false, error: 'Method not allowed' }, 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  const resendApiKey = (Deno.env.get('RESEND_API_KEY') || '').trim();
  const fromEmail =
    (Deno.env.get('RESEND_FROM_EMAIL') || '').trim() || 'DressCode ERP <onboarding@resend.dev>';

  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ sent: false, error: 'Missing Supabase service configuration' }, 500);
  }

  if (!resendApiKey) {
    return jsonResponse({
      sent: false,
      skipped: true,
      reason: 'RESEND_API_KEY secret is not configured yet',
    });
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  let payload: Record<string, unknown> = {};
  try {
    payload = (await req.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse({ sent: false, error: 'Invalid JSON payload' }, 400);
  }

  // -------------------------------------------------------------------------
  // Mode A: Notify newly approved user (Admin JWT required)
  // -------------------------------------------------------------------------
  if (payload.event === 'approved') {
    const authHeader = req.headers.get('Authorization') || '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (!token) {
      return jsonResponse({ sent: false, error: 'Missing Authorization header' }, 401);
    }

    const { data: userData, error: authErr } = await supabaseAdmin.auth.getUser(token);
    const callerEmail = (userData?.user?.email || '').trim().toLowerCase();
    if (authErr || !callerEmail) {
      return jsonResponse({ sent: false, error: 'Unauthorized caller' }, 401);
    }

    const isBuiltInAdmin = callerEmail === `admin@${INTERNAL_DOMAIN}`;
    let callerIsAdmin = isBuiltInAdmin;
    if (!callerIsAdmin) {
      const { data: callerRow } = await supabaseAdmin
        .from('user_roles')
        .select('role, approval_status')
        .ilike('email', callerEmail)
        .limit(1)
        .maybeSingle();
      callerIsAdmin = callerRow?.role === 'admin' && callerRow?.approval_status === 'approved';
    }
    if (!callerIsAdmin) {
      return jsonResponse({ sent: false, error: 'Admin role required' }, 403);
    }

    const targetEmail = String(payload.email || '').trim().toLowerCase();
    const targetRole = payload.role === 'admin' ? 'admin' : 'staff';
    const targetName = String(payload.displayName || '').trim();

    if (!targetEmail || !targetEmail.includes('@') || targetEmail.endsWith(`@${INTERNAL_DOMAIN}`)) {
      return jsonResponse({ sent: false, skipped: true, reason: 'No external user email' });
    }

    const result = await sendResendEmail({
      apiKey: resendApiKey,
      from: fromEmail,
      to: [targetEmail],
      subject: 'تم تفعيل حسابك في DressCode ERP ✓',
      html: buildApprovedUserEmailHtml({ displayName: targetName || targetEmail, role: targetRole }),
    });

    return jsonResponse(
      result.ok ? { sent: true, id: result.id } : { sent: false, error: result.error },
      result.ok ? 200 : 502
    );
  }

  // -------------------------------------------------------------------------
  // Mode B: New Pending Signup Notification -> Admin Emails
  // Supports BOTH Supabase Database Webhook payload (`record`) and direct body
  // -------------------------------------------------------------------------
  const webhookRecord =
    payload.record && typeof payload.record === 'object'
      ? (payload.record as Record<string, unknown>)
      : null;

  const cleanEmail = String(webhookRecord?.email ?? payload.email ?? '')
    .trim()
    .toLowerCase();

  if (!cleanEmail) {
    return jsonResponse({ sent: false, error: 'Missing email' }, 400);
  }

  // If webhook fired for an already-approved user (e.g. admin-created), skip silently
  if (webhookRecord && webhookRecord.approval_status !== 'pending') {
    return jsonResponse({ sent: false, skipped: true, reason: 'User is not pending approval' });
  }

  // Wait briefly if called directly from client while auth.users trigger commits
  let roleRow: Record<string, unknown> | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data } = await supabaseAdmin
      .from('user_roles')
      .select('email, display_name, approval_status, requested_at, request_notes, notified_at')
      .ilike('email', cleanEmail)
      .limit(1)
      .maybeSingle();

    if (data) {
      roleRow = data as Record<string, unknown>;
      break;
    }
    if (attempt < 2) {
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
  }

  if (!roleRow) {
    return jsonResponse({ sent: false, skipped: true, reason: 'Pending signup record not found' });
  }

  if (roleRow.approval_status !== 'pending') {
    return jsonResponse({ sent: false, skipped: true, reason: 'Account is not pending' });
  }

  if (roleRow.notified_at) {
    return jsonResponse({ sent: false, skipped: true, reason: 'Admins already notified' });
  }

  // Atomic claim on notified_at so concurrent Webhook + Frontend calls never send duplicates
  const claimTime = new Date().toISOString();
  const { data: claimed, error: claimErr } = await supabaseAdmin
    .from('user_roles')
    .update({ notified_at: claimTime })
    .eq('email', String(roleRow.email))
    .eq('approval_status', 'pending')
    .is('notified_at', null)
    .select('email, display_name, requested_at, request_notes');

  if (claimErr || !claimed || claimed.length === 0) {
    return jsonResponse({ sent: false, skipped: true, reason: 'Already claimed by another trigger' });
  }

  const finalDisplayName =
    String(claimed[0].display_name || payload.displayName || '').trim() ||
    formatDisplayAccount(cleanEmail);
  const finalNotes = String(claimed[0].request_notes || payload.requestNotes || '').trim() || null;
  const requestedAtCairo = formatCairoTimestamp(
    typeof claimed[0].requested_at === 'string' ? claimed[0].requested_at : claimTime
  );

  const recipients = getAdminRecipients();
  const sendRes = await sendResendEmail({
    apiKey: resendApiKey,
    from: fromEmail,
    to: recipients,
    subject: `طلب تسجيل جديد في DressCode ERP — ${finalDisplayName}`,
    html: buildPendingSignupEmailHtml({
      accountLabel: formatDisplayAccount(cleanEmail),
      displayName: finalDisplayName,
      requestedAtCairo,
      requestNotes: finalNotes,
    }),
  });

  if (!sendRes.ok) {
    // Roll back notified_at so admin or retry can send later once Resend config is fixed
    await supabaseAdmin
      .from('user_roles')
      .update({ notified_at: null })
      .eq('email', String(roleRow.email));

    return jsonResponse({ sent: false, error: sendRes.error || 'Failed to send email' }, 502);
  }

  return jsonResponse({
    sent: true,
    id: sendRes.id,
    recipients,
  });
});
