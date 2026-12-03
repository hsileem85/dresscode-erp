import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Database,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  RefreshCw,
  User,
  UserPlus,
} from 'lucide-react';
import { erpDb, resolveAuthIdentifier, supabase } from '../../lib/supabase';

interface LoginScreenProps {
  recoveryMode?: boolean;
  onRecoveryDone?: () => void;
}

interface AuthCallbackError {
  openForgot: boolean;
  message: string;
}

function parseAuthCallbackError(): AuthCallbackError | null {
  if (typeof window === 'undefined') return null;
  const hash = window.location.hash || '';
  const hashParams = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);
  const searchParams = new URLSearchParams(window.location.search || '');

  const errCode = (
    hashParams.get('error_code') ||
    searchParams.get('error_code') ||
    ''
  ).toLowerCase();
  const errType = (hashParams.get('error') || searchParams.get('error') || '').toLowerCase();
  const errDesc = (
    hashParams.get('error_description') ||
    searchParams.get('error_description') ||
    ''
  ).toLowerCase();

  if (!errCode && !errType && !errDesc) return null;

  if (
    errCode === 'otp_expired' ||
    errDesc.includes('expired') ||
    errDesc.includes('invalid')
  ) {
    return {
      openForgot: true,
      message:
        'رابط إعادة تعيين كلمة السر منتهي الصلاحية أو تم استخدامه مسبقاً. أدخل بريدك الإلكتروني أدناه لإرسال رابط جديد.',
    };
  }

  return {
    openForgot: false,
    message:
      'تعذر إتمام رابط التحقق من البريد الإلكتروني. يرجى المحاولة مرة أخرى أو طلب رابط جديد.',
  };
}

function getPasswordStrength(pw: string): {
  level: 0 | 1 | 2 | 3;
  label: string;
  barClass: string;
  textClass: string;
} {
  if (!pw) return { level: 0, label: '', barClass: '', textClass: '' };
  let score = 0;
  if (pw.length >= 6) score += 1;
  if (pw.length >= 10) score += 1;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score += 1;
  if (/\d/.test(pw)) score += 1;
  if (/[^A-Za-z0-9]/.test(pw)) score += 1;

  if (pw.length < 6 || score <= 1) {
    return {
      level: 1,
      label: 'ضعيفة (6 أحرف على الأقل)',
      barClass: 'bg-rose-500 w-1/3',
      textClass: 'text-rose-700',
    };
  }
  if (score <= 3) {
    return {
      level: 2,
      label: 'متوسطة',
      barClass: 'bg-amber-500 w-2/3',
      textClass: 'text-amber-700',
    };
  }
  return {
    level: 3,
    label: 'قوية ✓',
    barClass: 'bg-emerald-500 w-full',
    textClass: 'text-emerald-700',
  };
}

export const LoginScreen: React.FC<LoginScreenProps> = ({
  recoveryMode = false,
  onRecoveryDone,
}) => {
  const [initialCallbackError] = useState<AuthCallbackError | null>(() =>
    recoveryMode ? null : parseAuthCallbackError()
  );

  const [mode, setMode] = useState<'signin' | 'signup' | 'forgot'>(() =>
    !recoveryMode && initialCallbackError?.openForgot ? 'forgot' : 'signin'
  );
  const [identifier, setIdentifier] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(() => initialCallbackError?.message ?? null);
  const [showForgotHintInError, setShowForgotHintInError] = useState(false);
  const [info, setInfo] = useState<string | null>(null);
  const [sentResetEmail, setSentResetEmail] = useState<string | null>(null);
  const [resendCooldown, setResendCooldown] = useState(0);

  // Strip Supabase callback error params from the URL once captured
  useEffect(() => {
    if (!initialCallbackError || typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    ['error', 'error_code', 'error_description'].forEach((k) => url.searchParams.delete(k));
    const cleanSearch = url.searchParams.toString();
    const nextUrl = `${url.pathname}${cleanSearch ? `?${cleanSearch}` : ''}`;
    window.history.replaceState(null, '', nextUrl);
  }, [initialCallbackError]);

  // Countdown timer for resend cooldown
  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  const openForgotMode = () => {
    setMode('forgot');
    setError(null);
    setInfo(null);
    setShowForgotHintInError(false);
    setSentResetEmail(null);
  };

  const openSignInMode = () => {
    setMode('signin');
    setError(null);
    setInfo(null);
    setShowForgotHintInError(false);
    setSentResetEmail(null);
  };

  const formatAuthError = (msg: string): string => {
    const lower = msg.toLowerCase();
    if (lower.includes('rate limit') || lower.includes('too many requests')) {
      return 'تم تجاوز حد إرسال رسائل البريد الإلكتروني مؤقتاً (خطة Supabase المجانية تسمح بعدد محدود من الرسائل في الساعة). انتظر قليلاً ثم أعد المحاولة أو عدّل كلمة السر من لوحة تحكم Supabase.';
    }
    if (lower.includes('already registered') || lower.includes('user already exists')) {
      return 'اسم المستخدم أو البريد الإلكتروني مسجّل بالفعل. انتقل إلى «تسجيل الدخول».';
    }
    if (lower.includes('invalid login credentials')) {
      return 'اسم المستخدم / البريد الإلكتروني أو كلمة السر غير صحيحة.';
    }
    if (lower.includes('email not confirmed')) {
      return 'يرجى تفعيل الحساب أولاً (للحسابات باسم المستخدم مثل admin، نفّذ ملف 020_username_admin_account.sql أو فعّله من لوحة Supabase).';
    }
    if (lower.includes('different from the old password') || lower.includes('same_password')) {
      return 'كلمة السر الجديدة يجب أن تختلف عن كلمة السر الحالية.';
    }
    if (lower.includes('auth session missing') || lower.includes('session')) {
      return 'انتهت صلاحية رابط الاستعادة. يرجى العودة وطلب رابط إعادة تعيين جديد.';
    }
    if (lower.includes('weak') || lower.includes('at least')) {
      return 'كلمة السر ضعيفة جداً. اختر كلمة سر من 6 أحرف على الأقل.';
    }
    return msg;
  };

  const handleRecoverySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    setError(null);
    setInfo(null);

    if (password.length < 6) {
      setError('يجب أن تكون كلمة السر الجديدة 6 أحرف على الأقل.');
      return;
    }
    if (password !== confirmPassword) {
      setError('كلمتا السر غير متطابقتين.');
      return;
    }

    setLoading(true);
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) {
        setError(formatAuthError(updateError.message));
        return;
      }
      setInfo('تم تحديث كلمة السر بنجاح! جاري الدخول إلى النظام...');
      setTimeout(() => {
        onRecoveryDone?.();
      }, 900);
    } catch {
      setError('تعذر تحديث كلمة السر. حاول مرة أخرى.');
    } finally {
      setLoading(false);
    }
  };

  const handleCancelRecovery = async () => {
    setLoading(true);
    try {
      await supabase?.auth.signOut();
    } catch {
      // ignore sign-out error on expired recovery session
    } finally {
      setLoading(false);
      onRecoveryDone?.();
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    const rawId = identifier.trim();
    if (!rawId) return;

    const isPlainUsername = !rawId.includes('@');
    const resolvedEmail = resolveAuthIdentifier(rawId);

    setLoading(true);
    setError(null);
    setInfo(null);
    setShowForgotHintInError(false);

    try {
      if (mode === 'forgot') {
        if (isPlainUsername) {
          setError(
            'استعادة كلمة السر عبر البريد الإلكتروني متاحة للحسابات المسجلة بإيميل حقيقي فقط (مثل name@example.com). لتغيير كلمة سر حساب باسم مستخدم فقط (مثل admin)، يمكن لمدير النظام تحديثها من لوحة Supabase أو عبر ملف 020_username_admin_account.sql.'
          );
          return;
        }
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(resolvedEmail)) {
          setError('يرجى إدخال عنوان بريد إلكتروني صحيح (مثال: name@example.com).');
          return;
        }

        const redirectTo = `${window.location.origin}${window.location.pathname}`;
        const { error: resetError } = await supabase.auth.resetPasswordForEmail(resolvedEmail, {
          redirectTo,
        });
        if (resetError) {
          setError(formatAuthError(resetError.message));
          return;
        }
        setSentResetEmail(resolvedEmail);
        setResendCooldown(60);
        return;
      }

      if (mode === 'signup') {
        if (password.length < 6) {
          setError('يجب أن تكون كلمة السر 6 أحرف على الأقل.');
          return;
        }
        const cleanDisplay = isPlainUsername ? rawId.toLowerCase().replace(/\s+/g, '') : rawId;
        const cleanFullName = fullName.trim();
        const metadata: Record<string, string> = {};
        if (cleanFullName) {
          metadata.full_name = cleanFullName;
        } else if (isPlainUsername) {
          metadata.full_name = cleanDisplay;
        }
        if (isPlainUsername) {
          metadata.username = cleanDisplay;
        }

        const { data, error: signUpError } = await supabase.auth.signUp({
          email: resolvedEmail,
          password,
          options: {
            emailRedirectTo: `${window.location.origin}${window.location.pathname}`,
            data: Object.keys(metadata).length > 0 ? metadata : undefined,
          },
        });
        if (signUpError) {
          setError(formatAuthError(signUpError.message));
          return;
        }

        // Notify admins via Supabase Edge Function (Resend) — non-blocking & deduplicated server-side
        void erpDb.notifyAdminNewSignup({
          email: resolvedEmail,
          displayName: cleanFullName || cleanDisplay,
        });

        setFullName('');
        if (data.session) {
          return;
        }
        setInfo(
          isPlainUsername
            ? `تم تسجيل طلب إنشاء الحساب «${cleanDisplay}» وإرسال إشعار بريدي لمدير النظام! لن يتم تفعيل الدخول إلا بعد موافقة الأدمن.`
            : 'تم تسجيل طلب إنشاء الحساب وإرسال إشعار بريدي لمدير النظام للمراجعة والموافقة! لن يُفعّل الدخول إلى النظام إلا بعد اعتماد الأدمن لطلبك.'
        );
        setMode('signin');
      } else {
        const { error: authError } = await supabase.auth.signInWithPassword({
          email: resolvedEmail,
          password,
        });
        if (authError) {
          const isBadCreds = authError.message.toLowerCase().includes('invalid login credentials');
          setShowForgotHintInError(isBadCreds);
          setError(formatAuthError(authError.message));
        }
      }
    } catch {
      setError('تعذر الاتصال بخادم Supabase.');
    } finally {
      setLoading(false);
    }
  };

  const strength = getPasswordStrength(password);
  const passwordsMatch =
    confirmPassword.length > 0 && password.length > 0 && password === confirmPassword;
  const passwordsMismatch = confirmPassword.length > 0 && password !== confirmPassword;

  return (
    <div className="min-h-[100dvh] bg-[#F7F6F3] flex items-center justify-center p-3.5 sm:p-4">
      <div className="w-full max-w-md bg-white rounded-3xl border border-[#E5E3DD] shadow-xl overflow-hidden">
        <div className="bg-[#1A1A1E] text-white px-5 sm:px-8 py-6 sm:py-7 text-center">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-gradient-to-br from-[#BD956D] to-[#8E6742] flex items-center justify-center shadow-md mb-3.5">
            <span
              className="text-white text-2xl font-semibold tracking-wider"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              DC
            </span>
          </div>
          <h1
            className="text-2xl font-semibold tracking-[0.18em]"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            DRESSCODE
          </h1>
          <p className="text-xs text-[#B4B2AA] mt-1.5">
            نظام إدارة التصنيع والمشتريات والمبيعات السحابي (PostgreSQL)
          </p>
        </div>

        <div className="p-5 sm:p-7 space-y-4 sm:space-y-5">
          {recoveryMode ? (
            <>
              <div className="flex items-center justify-between gap-2 pb-1">
                <div className="flex items-center gap-2 text-sm font-bold text-[#1A1A1E]">
                  <KeyRound className="w-4 h-4 text-[#A67C52]" />
                  <span>تعيين كلمة سر جديدة</span>
                </div>
                <button
                  type="button"
                  onClick={handleCancelRecovery}
                  disabled={loading}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#6E6C66] hover:text-[#1A1A1E] cursor-pointer disabled:opacity-50"
                >
                  <ArrowRight className="w-3.5 h-3.5" />
                  <span>العودة للدخول</span>
                </button>
              </div>

              <div className="flex items-center gap-2 text-xs text-[#7B5836] bg-[#FBF8F4] border border-[#E6D5C3] rounded-xl px-3.5 py-2.5">
                <KeyRound className="w-4 h-4 text-[#A67C52] shrink-0" />
                <span>أدخل كلمة السر الجديدة لحسابك في DressCode ERP واحفظها لتسجيل الدخول مباشرة.</span>
              </div>

              {info && (
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs font-semibold text-emerald-800 flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{info}</span>
                </div>
              )}

              {error && (
                <div className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs font-semibold text-red-700 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <form onSubmit={handleRecoverySubmit} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-[#1A1A1E] mb-1.5">
                    كلمة السر الجديدة{' '}
                    <span className="text-[#6E6C66] font-normal">(6 أحرف على الأقل)</span>
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-[#9C9990] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      autoComplete="new-password"
                      dir="ltr"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full rounded-xl border border-[#E5E3DD] bg-[#FAF9F7] pr-10 pl-10 py-2.5 text-sm text-left focus:outline-none focus:border-[#A67C52]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'إخفاء كلمة السر' : 'إظهار كلمة السر'}
                      className="absolute left-3 top-1/2 -translate-y-1/2 p-1 text-[#6E6C66] hover:text-[#1A1A1E] cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  {strength.level > 0 && (
                    <div className="mt-2 space-y-1">
                      <div className="h-1.5 w-full rounded-full bg-[#F3F2EE] overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${strength.barClass}`}
                        />
                      </div>
                      <p className={`text-[11px] font-semibold ${strength.textClass}`}>
                        قوة كلمة السر: {strength.label}
                      </p>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#1A1A1E] mb-1.5">
                    تأكيد كلمة السر الجديدة
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-[#9C9990] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type={showConfirmPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      autoComplete="new-password"
                      dir="ltr"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full rounded-xl border border-[#E5E3DD] bg-[#FAF9F7] pr-10 pl-10 py-2.5 text-sm text-left focus:outline-none focus:border-[#A67C52]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword((v) => !v)}
                      aria-label={
                        showConfirmPassword ? 'إخفاء تأكيد كلمة السر' : 'إظهار تأكيد كلمة السر'
                      }
                      className="absolute left-3 top-1/2 -translate-y-1/2 p-1 text-[#6E6C66] hover:text-[#1A1A1E] cursor-pointer"
                    >
                      {showConfirmPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                  {passwordsMatch && (
                    <p className="mt-1 text-[11px] font-semibold text-emerald-700">
                      كلمتا السر متطابقتان ✓
                    </p>
                  )}
                  {passwordsMismatch && (
                    <p className="mt-1 text-[11px] font-semibold text-rose-700">
                      كلمتا السر غير متطابقتين
                    </p>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full rounded-xl bg-[#A67C52] hover:bg-[#8E6742] text-white text-sm font-bold py-3 transition-colors cursor-pointer disabled:opacity-60"
                >
                  {loading ? 'جاري التحديث...' : 'حفظ كلمة السر الجديدة'}
                </button>
              </form>
            </>
          ) : (
            <>
              {/* Sign In / Sign Up Switch (hidden in Forgot Password view) */}
              {mode !== 'forgot' ? (
                <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-[#F3F2EE] p-1">
                  <button
                    type="button"
                    onClick={openSignInMode}
                    className={`py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      mode === 'signin'
                        ? 'login-tab-active bg-[#1A1A1E] text-white shadow-sm'
                        : 'text-[#6E6C66] hover:text-[#1A1A1E]'
                    }`}
                  >
                    تسجيل الدخول
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('signup');
                      setError(null);
                      setInfo(null);
                      setShowForgotHintInError(false);
                    }}
                    className={`py-2 rounded-lg text-xs font-bold transition-all cursor-pointer inline-flex items-center justify-center gap-1.5 ${
                      mode === 'signup'
                        ? 'bg-[#A67C52] text-white shadow-sm'
                        : 'text-[#6E6C66] hover:text-[#1A1A1E]'
                    }`}
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>إنشاء حساب جديد</span>
                  </button>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-2 pb-1">
                  <div className="flex items-center gap-2 text-sm font-bold text-[#1A1A1E]">
                    <KeyRound className="w-4 h-4 text-[#A67C52]" />
                    <span>نسيت كلمة السر؟</span>
                  </div>
                  <button
                    type="button"
                    onClick={openSignInMode}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#6E6C66] hover:text-[#1A1A1E] cursor-pointer"
                  >
                    <ArrowRight className="w-3.5 h-3.5" />
                    <span>العودة للدخول</span>
                  </button>
                </div>
              )}

              <div className="flex items-start gap-2 text-xs text-[#7B5836] bg-[#FBF8F4] border border-[#E6D5C3] rounded-xl px-3.5 py-2.5 leading-relaxed">
                {mode === 'forgot' ? (
                  <Mail className="w-4 h-4 text-[#A67C52] shrink-0 mt-0.5" />
                ) : (
                  <Database className="w-4 h-4 text-[#A67C52] shrink-0 mt-0.5" />
                )}
                <span>
                  {mode === 'forgot'
                    ? 'أدخل بريدك الإلكتروني المسجّل في النظام وسنرسل لك فوراً رابطاً آمناً لإعادة تعيين كلمة السر.'
                    : mode === 'signup'
                    ? 'أنشئ حساب DressCode الخاص بك الآن مباشرة — سيتم ربطه تلقائياً بقاعدة بيانات PostgreSQL.'
                    : 'سجّل الدخول بحساب فريق DressCode للمزامنة المباشرة مع PostgreSQL.'}
                </span>
              </div>

              {sentResetEmail && mode === 'forgot' && (
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-3 text-xs text-emerald-800 space-y-2">
                  <div className="flex items-start gap-2 font-bold">
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      تم إرسال رابط إعادة تعيين كلمة السر إلى:{' '}
                      <span dir="ltr" className="inline-block font-mono underline">
                        {sentResetEmail}
                      </span>
                    </span>
                  </div>
                  <ol className="list-decimal list-inside space-y-1 text-[11px] font-medium leading-relaxed pr-1">
                    <li>
                      افتح بريدك الإلكتروني (وتحقق من مجلد{' '}
                      <strong>الرسائل غير المرغوب فيها / Spam</strong> إذا لم تجد الرسالة خلال دقيقة).
                    </li>
                    <li>اضغط على رابط إعادة تعيين كلمة السر داخل الرسالة.</li>
                    <li>ستفتح لك شاشة اختيار كلمة سر جديدة تلقائياً.</li>
                  </ol>
                </div>
              )}

              {info && (
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs font-semibold text-emerald-800 flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{info}</span>
                </div>
              )}

              {error && (
                <div className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs font-semibold text-red-700 space-y-2">
                  <div className="flex items-start gap-2 leading-relaxed">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{error}</span>
                  </div>
                  {showForgotHintInError && mode === 'signin' && (
                    <button
                      type="button"
                      onClick={openForgotMode}
                      className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#8E6742] hover:underline cursor-pointer pr-6"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      <span>هل نسيت كلمة السر؟ اضغط هنا لاستعادتها عبر البريد الإلكتروني</span>
                    </button>
                  )}
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                {mode === 'signup' && (
                  <>
                    <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-900 flex items-start gap-2 leading-relaxed">
                      <Clock className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <span>
                        التسجيل متاح للأعضاء الجدد، وبعد إرسال الطلب سيتم إشعار مدير النظام بالبريد
                        الإلكتروني ولن يُفعّل الحساب إلا بعد موافقة الأدمن.
                      </span>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-[#1A1A1E] mb-1.5">
                        الاسم الكامل / القسم{' '}
                        <span className="text-[#6E6C66] font-normal">(لتعريف مدير النظام بطلبك)</span>
                      </label>
                      <div className="relative">
                        <UserPlus className="w-4 h-4 text-[#9C9990] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          required
                          autoComplete="name"
                          value={fullName}
                          onChange={(e) => setFullName(e.target.value)}
                          placeholder="مثال: سارة أحمد — المبيعات"
                          className="w-full rounded-xl border border-[#E5E3DD] bg-[#FAF9F7] pr-10 pl-3.5 py-2.5 text-sm focus:outline-none focus:border-[#A67C52]"
                        />
                      </div>
                    </div>
                  </>
                )}

                <div>
                  <label className="block text-xs font-semibold text-[#1A1A1E] mb-1.5">
                    {mode === 'forgot'
                      ? 'البريد الإلكتروني المسجّل'
                      : 'اسم المستخدم أو البريد الإلكتروني'}
                  </label>
                  <div className="relative">
                    {mode === 'forgot' ? (
                      <Mail className="w-4 h-4 text-[#9C9990] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    ) : (
                      <User className="w-4 h-4 text-[#9C9990] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    )}
                    <input
                      type="text"
                      inputMode={mode === 'forgot' ? 'email' : 'text'}
                      required
                      autoComplete={mode === 'forgot' ? 'email' : 'username'}
                      dir="ltr"
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder={
                        mode === 'forgot'
                          ? 'name@example.com'
                          : 'admin  أو  name@example.com'
                      }
                      className="w-full rounded-xl border border-[#E5E3DD] bg-[#FAF9F7] pr-10 pl-3.5 py-2.5 text-sm text-left focus:outline-none focus:border-[#A67C52]"
                    />
                  </div>
                </div>

                {mode !== 'forgot' && (
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="block text-xs font-semibold text-[#1A1A1E]">
                        كلمة السر{' '}
                        {mode === 'signup' && (
                          <span className="text-[#6E6C66] font-normal">(6 أحرف على الأقل)</span>
                        )}
                      </label>
                      {mode === 'signin' && (
                        <button
                          type="button"
                          onClick={openForgotMode}
                          className="text-xs font-bold text-[#8E6742] hover:text-[#6E4F32] hover:underline cursor-pointer"
                        >
                          نسيت كلمة السر؟
                        </button>
                      )}
                    </div>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-[#9C9990] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={6}
                        autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                        dir="ltr"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="••••••••"
                        className="w-full rounded-xl border border-[#E5E3DD] bg-[#FAF9F7] pr-10 pl-10 py-2.5 text-sm text-left focus:outline-none focus:border-[#A67C52]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? 'إخفاء كلمة السر' : 'إظهار كلمة السر'}
                        className="absolute left-3 top-1/2 -translate-y-1/2 p-1 text-[#6E6C66] hover:text-[#1A1A1E] cursor-pointer"
                      >
                        {showPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading || (mode === 'forgot' && resendCooldown > 0)}
                  className={`w-full rounded-xl text-white text-sm font-bold py-3 transition-colors cursor-pointer disabled:opacity-60 inline-flex items-center justify-center gap-2 ${
                    mode === 'signup' || mode === 'forgot'
                      ? 'bg-[#A67C52] hover:bg-[#8E6742]'
                      : 'bg-[#1A1A1E] hover:bg-[#2E2E35]'
                  }`}
                >
                  {loading ? (
                    'جاري التنفيذ...'
                  ) : mode === 'forgot' ? (
                    resendCooldown > 0 ? (
                      <>
                        <Clock className="w-4 h-4" />
                        <span>إعادة الإرسال خلال {resendCooldown} ثانية</span>
                      </>
                    ) : sentResetEmail ? (
                      <>
                        <RefreshCw className="w-4 h-4" />
                        <span>إعادة إرسال رابط استعادة كلمة السر</span>
                      </>
                    ) : (
                      <>
                        <Mail className="w-4 h-4" />
                        <span>إرسال رابط إعادة تعيين كلمة السر</span>
                      </>
                    )
                  ) : mode === 'signup' ? (
                    'إرسال طلب إنشاء الحساب للموافقة'
                  ) : (
                    'تسجيل الدخول إلى النظام'
                  )}
                </button>

                {mode === 'signin' && (
                  <button
                    type="button"
                    onClick={openForgotMode}
                    className="w-full rounded-xl border border-[#E6D5C3] bg-[#FBF8F4] hover:bg-[#F3E8D8] text-[#7B5836] text-xs font-bold py-2.5 px-3 inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <KeyRound className="w-4 h-4 text-[#A67C52]" />
                    <span>نسيت كلمة السر؟ استعادة عبر البريد الإلكتروني</span>
                  </button>
                )}

                {mode === 'forgot' && (
                  <>
                    <button
                      type="button"
                      onClick={openSignInMode}
                      className="w-full rounded-xl border border-[#E5E3DD] bg-[#FAF9F7] hover:bg-[#F3F2EE] text-[#1A1A1E] text-xs font-bold py-2.5 px-3 inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                    >
                      <ArrowRight className="w-4 h-4 text-[#6E6C66]" />
                      <span>العودة إلى شاشة تسجيل الدخول</span>
                    </button>
                    <p className="text-[11px] text-[#6E6C66] text-center leading-relaxed pt-0.5">
                      ملاحظة: الحسابات بدون بريد إلكتروني (مثل <code dir="ltr">admin</code>) يتم
                      تغيير كلمة سرها عبر مدير النظام من لوحة Supabase.
                    </p>
                  </>
                )}
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
