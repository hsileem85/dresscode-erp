import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Monitor,
  Moon,
  Palette,
  ShieldCheck,
  Sun,
  User as UserIcon,
} from 'lucide-react';
import { useERP } from '../../context/ERPContext';
import { formatDisplayIdentifier } from '../../lib/supabase';
import type { ThemePreference } from '../../utils/theme';
import { Modal } from '../common/Modal';

interface UserSettingsModalProps {
  open: boolean;
  onClose: () => void;
}

type SettingsTab = 'appearance' | 'security';

function formatLoginDateTime(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  const time = d.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });
  return `${dd}/${mm}/${yyyy} • ${time}`;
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

export const UserSettingsModal: React.FC<UserSettingsModalProps> = ({ open, onClose }) => {
  const {
    user,
    userRole,
    cloudConnected,
    lastLoginAt,
    themePreference,
    resolvedTheme,
    setThemePreference,
    changePassword,
    updateDisplayName,
  } = useERP();

  const initialName =
    (user?.user_metadata?.full_name as string | undefined) ||
    (user?.user_metadata?.name as string | undefined) ||
    formatDisplayIdentifier(user?.email) ||
    '';

  const [activeTab, setActiveTab] = useState<SettingsTab>('appearance');

  // Display name state
  const [displayName, setDisplayName] = useState<string>(initialName);
  const [savingName, setSavingName] = useState(false);
  const [nameFeedback, setNameFeedback] = useState<{
    tone: 'success' | 'error';
    text: string;
  } | null>(null);

  // Change password state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [pwFeedback, setPwFeedback] = useState<{
    tone: 'success' | 'error';
    text: string;
  } | null>(null);

  const displayId = formatDisplayIdentifier(user?.email) || 'مستخدم محلي';
  const avatarLetter = (displayName.trim() || displayId || 'D').charAt(0).toUpperCase();
  const strength = getPasswordStrength(newPassword);

  const handleClose = () => {
    if (savingPassword || savingName) return;
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setPwFeedback(null);
    setNameFeedback(null);
    onClose();
  };

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingName) return;
    setNameFeedback(null);
    setSavingName(true);
    try {
      await updateDisplayName(displayName);
      setNameFeedback({
        tone: 'success',
        text: 'تم تحديث اسم العرض بنجاح ✓',
      });
    } catch (err) {
      setNameFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'تعذر تحديث اسم العرض.',
      });
    } finally {
      setSavingName(false);
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingPassword) return;
    setPwFeedback(null);

    if (!currentPassword) {
      setPwFeedback({ tone: 'error', text: 'يرجى إدخال كلمة المرور الحالية.' });
      return;
    }
    if (newPassword.length < 6) {
      setPwFeedback({
        tone: 'error',
        text: 'يجب أن تتكون كلمة المرور الجديدة من 6 أحرف على الأقل.',
      });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwFeedback({
        tone: 'error',
        text: 'كلمة المرور الجديدة وتأكيدها غير متطابقتين.',
      });
      return;
    }

    setSavingPassword(true);
    try {
      await changePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPwFeedback({
        tone: 'success',
        text: 'تم تغيير كلمة المرور بنجاح! استخدم كلمة المرور الجديدة في تسجيل الدخول القادم.',
      });
    } catch (err) {
      setPwFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'تعذر تغيير كلمة المرور.',
      });
    } finally {
      setSavingPassword(false);
    }
  };

  const themeOptions: {
    id: ThemePreference;
    title: string;
    subtitle: string;
    icon: React.FC<{ className?: string }>;
    previewBg: string;
    previewCard: string;
  }[] = [
    {
      id: 'light',
      title: 'الوضع الفاتح',
      subtitle: 'Light Theme',
      icon: Sun,
      previewBg: 'bg-[#F7F6F3] border-[#E5E3DD]',
      previewCard: 'bg-white border-[#E5E3DD]',
    },
    {
      id: 'dark',
      title: 'الوضع الداكن',
      subtitle: 'Dark Theme',
      icon: Moon,
      previewBg: 'bg-[#0F1014] border-[#2D303D]',
      previewCard: 'bg-[#181A20] border-[#2D303D]',
    },
    {
      id: 'system',
      title: 'تلقائي (الجهاز)',
      subtitle: 'System Default',
      icon: Monitor,
      previewBg: 'bg-gradient-to-l from-[#F7F6F3] via-[#F7F6F3] to-[#181A20] border-[#A67C52]/40',
      previewCard: 'bg-[#A67C52]/20 border-[#A67C52]/40',
    },
  ];

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title="إعدادات المستخدم والمظهر"
      subtitle="التحكم في المظهر الداكن / الفاتح، بيانات الحساب، وتغيير كلمة المرور بأمان"
      maxWidthClass="max-w-xl"
    >
      <div className="space-y-5">
        {/* Account Summary Banner */}
        <div className="rounded-2xl bg-[#FAF9F7] border border-[#E5E3DD] p-3.5 sm:p-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#BD956D] to-[#8E6742] text-white font-extrabold text-base flex items-center justify-center shrink-0 shadow-sm">
              {avatarLetter}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-sm font-bold text-[#1A1A1E] truncate">
                  {displayName.trim() || displayId}
                </span>
                <span
                  className={`inline-flex items-center gap-0.5 text-[10px] font-bold px-2 py-0.5 rounded-full ${
                    userRole === 'admin'
                      ? 'bg-[#F6EFE7] text-[#8E6742]'
                      : 'bg-sky-100 text-sky-800'
                  }`}
                >
                  <ShieldCheck className="w-3 h-3" />
                  {userRole === 'admin' ? 'مدير (Admin)' : 'مدخل بيانات (Staff)'}
                </span>
              </div>
              <div className="text-[11px] text-[#6E6C66] mt-0.5 flex flex-wrap items-center gap-x-2">
                <span dir="ltr" className="font-mono">
                  {displayId}
                </span>
                {lastLoginAt && (
                  <>
                    <span>•</span>
                    <span className="tabular-nums">
                      آخر دخول: {formatLoginDateTime(lastLoginAt)}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>
          <span
            className={`text-[10px] font-bold px-2 py-1 rounded-lg shrink-0 ${
              resolvedTheme === 'dark'
                ? 'bg-[#1A1A1E] text-[#DFB88C]'
                : 'bg-[#F6EFE7] text-[#8E6742]'
            }`}
          >
            {resolvedTheme === 'dark' ? 'داكن' : 'فاتح'}
          </span>
        </div>

        {/* Settings Sub-Tabs */}
        <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-[#F3F2EE] p-1">
          <button
            type="button"
            onClick={() => {
              setActiveTab('appearance');
              setPwFeedback(null);
            }}
            className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
              activeTab === 'appearance'
                ? 'bg-[#1A1A1E] text-white shadow-sm'
                : 'text-[#6E6C66] hover:text-[#1A1A1E]'
            }`}
          >
            <Palette className="w-3.5 h-3.5 text-[#BD956D]" />
            <span>المظهر والحساب</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('security');
              setNameFeedback(null);
            }}
            className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
              activeTab === 'security'
                ? 'bg-[#1A1A1E] text-white shadow-sm'
                : 'text-[#6E6C66] hover:text-[#1A1A1E]'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5 text-[#BD956D]" />
            <span>تغيير كلمة المرور</span>
          </button>
        </div>

        {/* TAB 1: APPEARANCE & PROFILE */}
        {activeTab === 'appearance' && (
          <div className="space-y-5">
            {/* Theme Selector */}
            <div className="space-y-2.5">
              <div>
                <h4 className="text-xs sm:text-sm font-bold text-[#1A1A1E]">
                  اختيار مظهر النظام (Theme)
                </h4>
                <p className="text-[11px] text-[#6E6C66] mt-0.5">
                  يُحفظ اختيارك تلقائياً ويُطبّق فوراً على جميع شاشات DressCode ERP.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {themeOptions.map((opt) => {
                  const Icon = opt.icon;
                  const active = themePreference === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setThemePreference(opt.id)}
                      className={`text-right rounded-2xl border-2 p-3 transition-all cursor-pointer space-y-2.5 ${
                        active
                          ? 'border-[#A67C52] bg-[#FAF6F0]'
                          : 'border-[#E5E3DD] bg-white hover:border-[#BD956D]/60'
                      }`}
                    >
                      {/* Mini Theme Swatch */}
                      <div
                        className={`h-12 rounded-xl border p-2 flex flex-col justify-between ${opt.previewBg}`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="w-6 h-1.5 rounded-full bg-[#A67C52]" />
                          <span className="w-2 h-2 rounded-full bg-[#BD956D]" />
                        </div>
                        <div className={`h-4 rounded-md border ${opt.previewCard}`} />
                      </div>

                      <div className="flex items-center justify-between gap-1">
                        <div>
                          <div className="text-xs font-bold text-[#1A1A1E] flex items-center gap-1.5">
                            <Icon className="w-3.5 h-3.5 text-[#A67C52]" />
                            <span>{opt.title}</span>
                          </div>
                          <div className="text-[10px] text-[#6E6C66] mt-0.5" dir="ltr">
                            {opt.subtitle}
                          </div>
                        </div>
                        {active && (
                          <CheckCircle2 className="w-4 h-4 text-[#A67C52] shrink-0" />
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Display Name Update */}
            <form
              onSubmit={handleSaveName}
              className="rounded-2xl bg-[#FAF9F7] border border-[#E5E3DD] p-4 space-y-3"
            >
              <div className="flex items-center gap-2">
                <UserIcon className="w-4 h-4 text-[#A67C52]" />
                <div>
                  <h4 className="text-xs font-bold text-[#1A1A1E]">
                    اسم العرض في سجل التدقيق والجرد
                  </h4>
                  <p className="text-[11px] text-[#6E6C66]">
                    الاسم الذي يظهر بجانب معاملاتك في سجل التدقيق ومحاضر الجرد.
                  </p>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => {
                    setDisplayName(e.target.value);
                    setNameFeedback(null);
                  }}
                  disabled={!cloudConnected || savingName}
                  placeholder="مثال: حسام / admin"
                  className="flex-1 rounded-xl border border-[#E5E3DD] bg-white px-3.5 py-2 text-xs font-semibold focus:outline-none focus:border-[#A67C52] disabled:opacity-50"
                />
                <button
                  type="submit"
                  disabled={!cloudConnected || savingName || !displayName.trim()}
                  className="px-4 py-2 rounded-xl bg-[#A67C52] hover:bg-[#8E6742] text-white text-xs font-bold cursor-pointer disabled:opacity-45 shrink-0"
                >
                  {savingName ? 'جاري الحفظ...' : 'حفظ الاسم'}
                </button>
              </div>

              {!cloudConnected && (
                <p className="text-[11px] text-[#6E6C66]">
                  متاح عند تسجيل الدخول بحساب سحابي متصل بـ Supabase.
                </p>
              )}

              {nameFeedback && (
                <div
                  className={`rounded-xl px-3 py-2 text-xs font-semibold flex items-center gap-2 border ${
                    nameFeedback.tone === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-red-50 border-red-200 text-red-800'
                  }`}
                >
                  {nameFeedback.tone === 'success' ? (
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>{nameFeedback.text}</span>
                </div>
              )}
            </form>
          </div>
        )}

        {/* TAB 2: CHANGE PASSWORD */}
        {activeTab === 'security' && (
          <div className="space-y-4">
            {!cloudConnected ? (
              <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 flex items-start gap-2.5 text-xs text-amber-900">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <div className="leading-relaxed">
                  <strong>أنت تعمل حالياً في الوضع المحلي التجريبي.</strong> لتغيير كلمة المرور،
                  سجّل الدخول أولاً بحسابك على السحابة (PostgreSQL / Supabase).
                </div>
              </div>
            ) : (
              <form onSubmit={handlePasswordSubmit} noValidate className="space-y-3.5">
                {/* Current Password */}
                <div>
                  <label className="block text-xs font-bold text-[#1A1A1E] mb-1">
                    كلمة المرور الحالية *
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-[#8F8D86] absolute right-3 top-1/2 -translate-y-1/2" />
                    <input
                      type={showCurrent ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={currentPassword}
                      onChange={(e) => {
                        setCurrentPassword(e.target.value);
                        setPwFeedback(null);
                      }}
                      placeholder="أدخل كلمة المرور الحالية للتحقق"
                      className="w-full rounded-xl border border-[#E5E3DD] bg-white pr-9 pl-10 py-2.5 text-xs focus:outline-none focus:border-[#A67C52]"
                      dir="ltr"
                    />
                    <button
                      type="button"
                      onClick={() => setShowCurrent((v) => !v)}
                      aria-label={showCurrent ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                      className="absolute left-2.5 top-1/2 -translate-y-1/2 p-1 text-[#8F8D86] hover:text-[#1A1A1E] cursor-pointer"
                    >
                      {showCurrent ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {/* New Password */}
                <div>
                  <label className="block text-xs font-bold text-[#1A1A1E] mb-1">
                    كلمة المرور الجديدة *
                  </label>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-[#8F8D86] absolute right-3 top-1/2 -translate-y-1/2" />
                    <input
                      type={showNew ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={newPassword}
                      onChange={(e) => {
                        setNewPassword(e.target.value);
                        setPwFeedback(null);
                      }}
                      placeholder="6 أحرف أو أرقام على الأقل"
                      className="w-full rounded-xl border border-[#E5E3DD] bg-white pr-9 pl-10 py-2.5 text-xs focus:outline-none focus:border-[#A67C52]"
                      dir="ltr"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNew((v) => !v)}
                      aria-label={showNew ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                      className="absolute left-2.5 top-1/2 -translate-y-1/2 p-1 text-[#8F8D86] hover:text-[#1A1A1E] cursor-pointer"
                    >
                      {showNew ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>

                  {newPassword.length > 0 && (
                    <div className="mt-2 space-y-1">
                      <div className="h-1.5 w-full rounded-full bg-[#F0EFEA] overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${strength.barClass}`}
                        />
                      </div>
                      <div className={`text-[11px] font-semibold ${strength.textClass}`}>
                        قوة كلمة المرور: {strength.label}
                      </div>
                    </div>
                  )}
                </div>

                {/* Confirm New Password */}
                <div>
                  <label className="block text-xs font-bold text-[#1A1A1E] mb-1">
                    تأكيد كلمة المرور الجديدة *
                  </label>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-[#8F8D86] absolute right-3 top-1/2 -translate-y-1/2" />
                    <input
                      type={showConfirm ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => {
                        setConfirmPassword(e.target.value);
                        setPwFeedback(null);
                      }}
                      placeholder="أعد كتابة كلمة المرور الجديدة"
                      className="w-full rounded-xl border border-[#E5E3DD] bg-white pr-9 pl-10 py-2.5 text-xs focus:outline-none focus:border-[#A67C52]"
                      dir="ltr"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirm((v) => !v)}
                      aria-label={showConfirm ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                      className="absolute left-2.5 top-1/2 -translate-y-1/2 p-1 text-[#8F8D86] hover:text-[#1A1A1E] cursor-pointer"
                    >
                      {showConfirm ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                  {confirmPassword.length > 0 && confirmPassword !== newPassword && (
                    <p className="text-[11px] font-semibold text-rose-700 mt-1">
                      كلمتا المرور غير متطابقتين.
                    </p>
                  )}
                </div>

                {pwFeedback && (
                  <div
                    className={`rounded-xl px-3.5 py-2.5 text-xs font-bold flex items-start gap-2 border ${
                      pwFeedback.tone === 'success'
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        : 'bg-red-50 border-red-200 text-red-800'
                    }`}
                  >
                    {pwFeedback.tone === 'success' ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    )}
                    <span className="leading-relaxed">{pwFeedback.text}</span>
                  </div>
                )}

                <div className="flex justify-end gap-2 pt-2 border-t border-[#E5E3DD]">
                  <button
                    type="button"
                    disabled={savingPassword}
                    onClick={handleClose}
                    className="px-4 py-2 rounded-xl text-xs font-semibold text-[#6E6C66] hover:bg-[#F3F2EE] cursor-pointer"
                  >
                    إغلاق
                  </button>
                  <button
                    type="submit"
                    disabled={savingPassword}
                    className="px-5 py-2 rounded-xl bg-[#A67C52] hover:bg-[#8E6742] text-white text-xs font-bold cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>{savingPassword ? 'جاري التحديث...' : 'تحديث كلمة المرور'}</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
};
