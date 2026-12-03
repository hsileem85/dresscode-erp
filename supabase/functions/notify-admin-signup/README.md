# إعداد إشعارات البريد الإلكتروني لطلبات التسجيل الجديدة (Supabase Edge Function + Resend)

تقوم الدالة السحابية `notify-admin-signup` بإرسال بريد إلكتروني فوري باللغة العربية إلى بريد الإدارة:
- `hsileem@outlook.com`
- `homaaboshita@gmail.com`

عند تسجيل أي عضو جديد على **DressCode ERP**، كما ترسل بريد ترحيب للعضو الجديد عند اعتماد حسابه من الأدمن.

---

## خطوات التفعيل (5 دقائق لمرة واحدة)

### 1) تشغيل ملف التحديث في Supabase SQL Editor
افتح **Supabase Dashboard → SQL Editor** وشغّل ملف:
- `supabase/migrations/026_user_approval_and_signup_notifications.sql`

> ملاحظة: سيتم اعتماد جميع أعضاء الفريق المسجلين حالياً تلقائياً دون أي انقطاع، وأي تسجيل جديد بعد ذلك سيكون في حالة `pending` بانتظار موافقة الأدمن.

### 2) إنشاء مفتاح API مجاني من Resend
1. أنشئ حساباً مجانياً على [resend.com](https://resend.com) (مجاني حتى 3,000 رسالة شهرياً).
2. من **API Keys** أنشئ مفتاحاً جديداً (يبدأ بـ `re_...`).
3. *(مهم لإرسال الرسائل إلى `hsileem@outlook.com` و`homaaboshita@gmail.com`)*:
   - في Resend، أضف النطاق `dresscode-clothing.com` تحت **Domains** وأضف سجلات DNS (أو تحقق من البريد المرسل)، ثم اضبط `RESEND_FROM_EMAIL` مثل:
     `DressCode ERP <noreply@dresscode-clothing.com>`
   - بدون توثيق نطاق مخصص في Resend، يسمح `onboarding@resend.dev` بالإرسال فقط إلى البريد الذي أنشأت به حساب Resend.

### 3) ضبط الـ Secrets ونشر الـ Edge Function
باستخدام Supabase CLI (أو مباشرة من لوحة Supabase → **Edge Functions**):

```bash
supabase login
supabase link --project-ref sryiaimjvyzmtzbkemmj

supabase secrets set \
  RESEND_API_KEY=re_YOUR_API_KEY \
  RESEND_FROM_EMAIL="DressCode ERP <noreply@dresscode-clothing.com>" \
  ADMIN_NOTIFY_EMAILS="hsileem@outlook.com,homaaboshita@gmail.com"

supabase functions deploy notify-admin-signup --no-verify-jwt
```

### 4) (اختياري وموصى به) ربط Database Webhook لضمان الإرسال من الخادم مباشرة
من **Supabase Dashboard → Database → Webhooks → Create a new hook**:
- **Name:** `notify_admin_on_new_signup`
- **Table:** `public.user_roles`
- **Events:** `Insert`
- **Type:** `Supabase Edge Functions`
- **Edge Function:** `notify-admin-signup`

> الدالة محمية ضد التكرار تلقائياً عبر العمود `notified_at`، فحتى لو تم الاستدعاء من الواجهة ومن الـ Webhook معاً، سيُرسل بريد إلكتروني واحد فقط لكل طلب تسجيل.
