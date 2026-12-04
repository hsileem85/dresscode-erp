# إعداد استوديو التصميم بالذكاء الاصطناعي (Gemini AI Design Studio)

يتيح هذا الاستوديو تصميم الموديلات والباترونات بالمحادثة المباشرة مع **Google Gemini** داخل بطاقة الموديل، واستخراج صورة التصميم وحفظها في الموديل لطباعتها تلقائياً داخل **إذن التسليم للورشة**.

---

## طريقتا التشغيل

### الطريقة الأولى (الموصى بها للفريق بالكامل): Supabase Edge Function
1. **تشغيل ملف التحديث في Supabase SQL Editor:**
   - `supabase/migrations/027_model_design_studio.sql`
   - يضيف أعمدة `design_image_url` و`design_prompt` لجدول `models`، وينشئ مخزن الصور `model-designs` في Supabase Storage (مجاني حتى 1 GB).

2. **الحصول على مفتاح Gemini API:**
   - افتح [aistudio.google.com/apikey](https://aistudio.google.com/apikey) وأنشئ مفتاح API جديد.

3. **حفظ المفتاح بأمان ونشر الدالة السحابية:**
   ```bash
   supabase login
   supabase link --project-ref sryiaimjvyzmtzbkemmj

   supabase secrets set GEMINI_API_KEY="AIzaSy..."
   # (اختياري) لتحديد موديل معين:
   # supabase secrets set GEMINI_IMAGE_MODEL="gemini-2.5-flash-image"

   supabase functions deploy ai-design-studio
   ```

> بعد النشر، يتمكن جميع أعضاء الفريق المعتمدين من استخدام استوديو التصميم مباشرةً دون الحاجة لإدخال أي مفاتيح على أجهزتهم.

### الطريقة الثانية (فورية على جهازك): مفتاح Gemini مباشر
يمكنك أيضاً فتح **إعدادات الاتصال (أيقونة الترس)** داخل نافذة استوديو التصميم وإدخال مفتاح Gemini API مؤقتاً على متصفحك لتجربة التصميم فوراً حتى قبل نشر الـ Edge Function، أو رفع صورة تصميم جاهزة / لصقها مباشرةً من الحافظة.
