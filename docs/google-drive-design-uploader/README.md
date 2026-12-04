# حفظ صور تصاميم الموديلات مباشرةً على Google Drive (5 TB)

بدلاً من استخدام مساحة Supabase Storage، يرفع النظام صور التصاميم والباترونات مباشرةً إلى مجلد **`DressTailor/Model_Designs`** على حسابك في **Google Drive (5 TB)** ويحفظ رابط الصورة فقط داخل قاعدة البيانات!

---

## خطوات التفعيل لمرة واحدة (دقيقتان فقط)

### 1) نشر سكربت الرفع على حسابك في Google Drive
1. افتح [script.google.com](https://script.google.com) بحسابك الذي يحتوي على مساحة **5 TB**.
2. اضغط **New project** (مشروع جديد) وسمّه `DressCode Drive Uploader`.
3. انسخ محتوى ملف [`Code.gs`](./Code.gs) بالكامل والصقه في المحرر.
4. غيّر قيمة `UPLOAD_SECRET` إلى أي كلمة سر قوية من اختيارك (مثلاً: `DC_Drive_2026_Secret!`).
5. اضغط **Deploy ← New deployment**:
   - **Select type:** `Web app`
   - **Execute as:** `Me` (حسابك الـ 5 TB)
   - **Who has access:** `Anyone` *(محمي بكلمة السر `UPLOAD_SECRET`)*
6. اضغط **Deploy** ثم وافق على صلاحية Google Drive لمرة واحدة، وانسخ رابط الـ **Web app URL** (ينتهي بـ `/exec`).

### 2) ربط الرابط بـ DressCode ERP (اختر إحدى الطريقتين)

#### الطريقة الأولى (للفريق بالكامل — الموصى بها): عبر Supabase Secrets
```bash
supabase secrets set \
  GOOGLE_DRIVE_UPLOAD_URL="https://script.google.com/macros/s/YOUR_DEPLOYMENT_ID/exec" \
  GOOGLE_DRIVE_UPLOAD_SECRET="نفس_كلمة_السر_التي_اخترتها"

supabase functions deploy upload-design-to-drive
```

#### الطريقة الثانية (فورية على متصفحك):
افتح **استوديو التصميم ← إعدادات Gemini و Google Drive (أيقونة الترس)** والصق رابط الـ Web App وكلمة السر واضغط **حفظ الإعداد**.

---

## كيف يعمل الترتيب التلقائي للحفظ؟
عند الضغط على **«اعتماد وحفظ التصميم في الموديل»** أو **«رفع صورة جاهزة»**:
1. **Google Drive (5 TB)** ← يُرفع تلقائياً داخل `DressTailor/Model_Designs/` باسم واضح (مثل `DC-001_عباية_كريب_20261204-1430.webp`) ويُخزّن رابط العرض المباشر فقط في قاعدة البيانات.
2. إذا لم يكن Google Drive مضبوطاً بعد، يستخدم النظام تلقائياً **Supabase Storage (`model-designs`)** أو نسخة مضغوطة كبديل آمن دون أي تعطيل.
