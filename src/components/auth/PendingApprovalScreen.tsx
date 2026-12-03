import React, { useState } from 'react';
import {
  Clock,
  LogOut,
  MailCheck,
  RefreshCw,
  ShieldAlert,
  UserCheck,
} from 'lucide-react';
import { useERP } from '../../context/ERPContext';
import { formatDisplayIdentifier } from '../../lib/supabase';
import { formatCairoDateTime } from '../../utils/cairoTime';

export const PendingApprovalScreen: React.FC = () => {
  const { user, approvalStatus, accessMeta, refreshFromCloud, signOut } = useERP();
  const [checking, setChecking] = useState(false);

  const isRejected = approvalStatus === 'rejected';
  const accountLabel = formatDisplayIdentifier(user?.email) || user?.email || '—';
  const displayName =
    accessMeta?.displayName ||
    (typeof user?.user_metadata?.full_name === 'string' ? user.user_metadata.full_name : '') ||
    '';

  const handleRecheck = async () => {
    setChecking(true);
    try {
      await refreshFromCloud();
    } finally {
      setChecking(false);
    }
  };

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
            بوابة تفعيل الحسابات وموافقات مدير النظام
          </p>
        </div>

        <div className="p-5 sm:p-7 space-y-5 text-center">
          <div
            className={`w-14 h-14 mx-auto rounded-2xl flex items-center justify-center border ${
              isRejected
                ? 'bg-red-50 text-red-600 border-red-200'
                : 'bg-amber-50 text-amber-600 border-amber-200'
            }`}
          >
            {isRejected ? (
              <ShieldAlert className="w-7 h-7" />
            ) : (
              <Clock className="w-7 h-7" />
            )}
          </div>

          <div className="space-y-2">
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border ${
                isRejected
                  ? 'bg-red-50 text-red-700 border-red-200'
                  : 'bg-amber-50 text-amber-800 border-amber-200'
              }`}
            >
              {isRejected ? 'الحساب غير مفعّل (مرفوض)' : 'بانتظار موافقة مدير النظام'}
            </span>

            <h2 className="text-lg font-bold text-[#1A1A1E]">
              {isRejected
                ? 'لم تتم الموافقة على طلب تفعيل حسابك'
                : 'تم استلام طلب تسجيلك بنجاح'}
            </h2>

            <p className="text-xs sm:text-sm text-[#4B4A46] leading-relaxed">
              {isRejected
                ? 'تم رفض طلب الانضمام أو إيقاف تفعيل هذا الحساب من قِبل مدير النظام. إذا كان ذلك بالخطأ، يرجى التواصل مع إدارة DressCode.'
                : 'حسابك مسجّل لدينا وهو حالياً قيد المراجعة من مدير النظام. تم إرسال إشعار بريدي للإدارة بطلبك، وبمجرد الاعتماد ستتمكن من الدخول والعمل على النظام فوراً.'}
            </p>
          </div>

          <div className="rounded-2xl bg-[#FAF9F7] border border-[#EAE8E2] p-3.5 text-right text-xs space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#6E6C66]">الحساب المسجّل:</span>
              <span className="font-mono font-bold text-[#1A1A1E] truncate" dir="ltr">
                {accountLabel}
              </span>
            </div>
            {displayName && displayName !== accountLabel && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#6E6C66]">الاسم / الصفة:</span>
                <span className="font-semibold text-[#1A1A1E] truncate">{displayName}</span>
              </div>
            )}
            {accessMeta?.requestedAt && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#6E6C66]">توقيت الطلب (القاهرة):</span>
                <span className="font-semibold text-[#1A1A1E] tabular-nums">
                  {formatCairoDateTime(accessMeta.requestedAt)}
                </span>
              </div>
            )}
          </div>

          {!isRejected && (
            <div className="rounded-xl bg-[#FBF8F4] border border-[#E6D5C3] px-3.5 py-2.5 text-[11px] text-[#7B5836] flex items-start gap-2 text-right">
              <MailCheck className="w-4 h-4 text-[#A67C52] shrink-0 mt-0.5" />
              <span>
                بعد موافقة الأدمن على طلبك، اضغط <strong>«إعادة فحص حالة التفعيل»</strong> بالأسفل
                للدخول مباشرة دون الحاجة لإعادة التسجيل.
              </span>
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
            {!isRejected && (
              <button
                type="button"
                disabled={checking}
                onClick={() => void handleRecheck()}
                className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-[#1A1A1E] hover:bg-[#2E2E35] text-white text-xs sm:text-sm font-bold py-2.5 px-4 transition-colors cursor-pointer disabled:opacity-50"
              >
                {checking ? (
                  <RefreshCw className="w-4 h-4 animate-spin text-[#BD956D]" />
                ) : (
                  <UserCheck className="w-4 h-4 text-[#BD956D]" />
                )}
                <span>{checking ? 'جاري التحقق...' : 'إعادة فحص حالة التفعيل'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => void signOut()}
              className={`${
                isRejected ? 'w-full' : 'sm:w-auto'
              } inline-flex items-center justify-center gap-2 rounded-xl border border-[#E5E3DD] bg-white hover:bg-[#FAF9F7] text-[#4B4A46] text-xs sm:text-sm font-semibold py-2.5 px-4 transition-colors cursor-pointer`}
            >
              <LogOut className="w-4 h-4" />
              <span>تسجيل الخروج</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
