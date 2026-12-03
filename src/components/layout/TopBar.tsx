import React from 'react';
import {
  Activity,
  CheckCircle2,
  Database,
  Download,
  LogIn,
  Menu,
  Moon,
  RefreshCw,
  Sun,
  UserCheck,
  UserCog,
} from 'lucide-react';
import { useERP } from '../../context/ERPContext';
import type { NavTab } from '../../types/erp';
import { formatCairoDateTime } from '../../utils/cairoTime';
import { exportFullERPToExcel } from '../../utils/excel';

interface TopBarProps {
  onOpenMobile: () => void;
  onOpenSettings: () => void;
}

const PAGE_META: Record<NavTab, { title: string; subtitle: string }> = {
  dashboard: {
    title: 'لوحة التحكم ومؤشرات التكلفة',
    subtitle: 'متابعة فورية لهيكل تكاليف الموديلات وهوامش الربح لمجموعة DressCode',
  },
  workflow: {
    title: 'مسارات العمل الموجهة (Business Workflow Hub)',
    subtitle: 'خطوات متسلسلة ذكية للتصنيع (مع فحص النواقص وأمر الشراء الاختياري)، إطلاق الموديلات، والبيع والتحصيل الجماعي',
  },
  basicdata: {
    title: 'البيانات الأساسية والتكويد (Lookups)',
    subtitle: 'إدارة الموردين والورش والقوائم المنسدلة (الفئات، المنصات، المحافظات، طرق الدفع، المقاسات)',
  },
  materials: {
    title: 'إدارة الخامات والكلف والإكسسوارات',
    subtitle: 'قاعدة بيانات الأقمشة بنسب الهالك وتحويل وحدات الكلف (دستة / لفة / عبوة ← قطعة)',
  },
  models: {
    title: 'الموديلات وبطاقة التكلفة (BOM)',
    subtitle: 'تصميم بطاقة تكلفة كل موديل باستهلاك الأقمشة والكلف ومراحل التشغيل الخارجي',
  },
  labor: {
    title: 'التشغيل الخارجي والورش',
    subtitle: 'إدارة أسعار القص والخياطة والسرفلة والكي والتطريز بالقطعة أو بالباتش',
  },
  calculator: {
    title: 'حاسبة التكلفة والتسعير والمصاريف غير المباشرة',
    subtitle: 'توزيع المصاريف الشهرية على حجم الإنتاج ومحاكاة سعر البيع وهامش الربح',
  },
  purchases: {
    title: 'المشتريات ومخزن الخامات',
    subtitle: 'إصدار واستلام أوامر شراء الأقمشة والكلف وتحديث متوسط التكلفة المرجّح تلقائياً',
  },
  production: {
    title: 'أوامر التصنيع ومخزون المنتج التام',
    subtitle: 'صرف الخامات للتشغيلات وإتمام الإنتاج واستلام القطع حسب اللون والمقاس',
  },
  sales: {
    title: 'الطلبات والمبيعات والمدفوعات',
    subtitle: 'تسجيل طلبات واتساب وانستجرام والمتجر مع تتبع المدفوع والمتبقي وحالة التسليم',
  },
  customers: {
    title: 'قاعدة بيانات العملاء (CRM)',
    subtitle: 'متابعة عدد الطلبات وإجمالي المشتريات والديون والتصنيف التلقائي (جديد / عادي / VIP / مميز)',
  },
  expenses: {
    title: 'المصروفات والخزنة ورأس مال الشركاء',
    subtitle: 'متابعة السيولة المتاحة بالخزنة، مساهمات الشركاء، وفصل المصروفات التشغيلية عن الخامات',
  },
  reconciliation: {
    title: 'الجرد والتسوية (Cash & Stock Reconciliation)',
    subtitle: 'مطابقة الرصيد الدفتري مع الجرد الفعلي للخزنة والمخزون وترحيل فروق العجز والزيادة بأمان',
  },
  reports: {
    title: 'التقارير التحليلية التنفيذية (Reports)',
    subtitle: 'تقارير الربحية، تقييم المخزون، سجل حركة الخامات، كشف حساب الأموال، الموردين والذمم',
  },
  audit: {
    title: 'سجل التدقيق والرقابة والأرشفة الشهرية (Audit Trail)',
    subtitle: 'متابعة من أضاف وعدّل وحذف كل معاملة بالتوقيت الدقيق، مع أرشفة شهرية للحفاظ على مساحة 500 MB',
  },
  excel: {
    title: 'الاستيراد الذكي والتصدير (Excel & JSON)',
    subtitle: 'ارفع شيت الإكسل الحالي واربط الأعمدة بسهولة أو صدّر تقارير DressCode الكاملة',
  },
};

export const TopBar: React.FC<TopBarProps> = ({ onOpenMobile, onOpenSettings }) => {
  const {
    activeTab,
    setActiveTab,
    state,
    userRole,
    pendingApprovalsCount,
    lastSavedAt,
    lastLoginAt,
    lastTransactionAt,
    lastTransactionDetail,
    resolvedTheme,
    setThemePreference,
    cloudConnected,
    syncing,
    refreshFromCloud,
  } = useERP();
  const meta = PAGE_META[activeTab];

  const lastLoginText = formatCairoDateTime(lastLoginAt);
  const lastTxText = formatCairoDateTime(lastTransactionAt);
  const lastTxTooltip = lastTransactionDetail
    ? `آخر معاملة: ${lastTransactionDetail} (${lastTxText} بتوقيت القاهرة) — اضغط لفتح سجل التدقيق`
    : `آخر معاملة على النظام: ${lastTxText} (بتوقيت القاهرة) — اضغط لفتح سجل التدقيق`;

  const handleQuickToggleTheme = () => {
    setThemePreference(resolvedTheme === 'dark' ? 'light' : 'dark');
  };

  return (
    <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-[#E5E3DD] px-3.5 sm:px-6 lg:px-8 py-3 sm:py-3.5">
      <div className="flex items-center justify-between gap-2.5 sm:gap-4">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={onOpenMobile}
            aria-label="فتح القائمة"
            className="lg:hidden p-2 rounded-xl border border-[#E5E3DD] text-[#1A1A1E] hover:bg-[#F3F2EE] shrink-0"
          >
            <Menu className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h1 className="text-sm sm:text-xl font-bold text-[#1A1A1E] truncate">
              {meta.title}
            </h1>
            <p className="text-xs text-[#6E6C66] truncate mt-0.5 hidden sm:block">
              {meta.subtitle}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {userRole === 'admin' && pendingApprovalsCount > 0 && (
            <button
              type="button"
              onClick={() => setActiveTab('audit')}
              title={`يوجد ${pendingApprovalsCount} طلب تسجيل جديد بانتظار موافقة الأدمن — اضغط للمراجعة`}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-900 bg-amber-50 hover:bg-amber-100 border border-amber-300 rounded-lg px-2.5 py-1.5 transition-colors cursor-pointer"
            >
              <UserCheck className="w-3.5 h-3.5 text-amber-700 shrink-0" />
              <span className="hidden sm:inline">طلبات تسجيل معلّقة</span>
              <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-amber-500 text-white text-[10px] font-extrabold tabular-nums">
                {pendingApprovalsCount}
              </span>
            </button>
          )}

          {/* Last Login & Last Transaction Timestamps (Desktop inline) */}
          <div className="hidden xl:flex items-center gap-2">
            <div
              className="flex items-center gap-1.5 text-[11px] bg-[#FAF9F7] border border-[#E5E3DD] rounded-lg px-2.5 py-1.5"
              title={`آخر تسجيل دخول: ${lastLoginText} (بتوقيت القاهرة)`}
            >
              <LogIn className="w-3.5 h-3.5 text-[#A67C52] shrink-0" />
              <span className="text-[#6E6C66] font-medium">آخر دخول:</span>
              <span className="font-bold text-[#1A1A1E] tabular-nums">{lastLoginText}</span>
            </div>

            <button
              type="button"
              onClick={() => setActiveTab('audit')}
              className="flex items-center gap-1.5 text-[11px] bg-[#FAF9F7] hover:bg-[#F3EFE8] border border-[#E5E3DD] rounded-lg px-2.5 py-1.5 transition-colors cursor-pointer"
              title={lastTxTooltip}
            >
              <Activity className="w-3.5 h-3.5 text-[#A67C52] shrink-0" />
              <span className="text-[#6E6C66] font-medium">آخر معاملة:</span>
              <span className="font-bold text-[#1A1A1E] tabular-nums">{lastTxText}</span>
            </button>
          </div>

          {cloudConnected ? (
            <button
              type="button"
              onClick={() => void refreshFromCloud()}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1.5 cursor-pointer hover:bg-emerald-100"
              title="مزامنة فورية مع PostgreSQL (آخر حفظ بتوقيت القاهرة)"
            >
              {syncing ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin text-emerald-700" />
              ) : (
                <Database className="w-3.5 h-3.5 text-emerald-700" />
              )}
              <span className="hidden md:inline">
                {syncing ? 'جاري المزامنة...' : `PostgreSQL • ${lastSavedAt}`}
              </span>
            </button>
          ) : (
            <div
              className="hidden md:flex items-center gap-1.5 text-xs text-[#6E6C66] bg-[#FAF9F7] border border-[#E5E3DD] rounded-lg px-3 py-1.5"
              title="يتم حفظ التعديلات محلياً في المتصفح (بتوقيت القاهرة)"
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-[#A67C52]" />
              <span>حفظ محلي • {lastSavedAt}</span>
            </div>
          )}

          {/* Quick Theme Toggle */}
          <button
            type="button"
            onClick={handleQuickToggleTheme}
            aria-label={resolvedTheme === 'dark' ? 'التبديل للوضع الفاتح' : 'التبديل للوضع الداكن'}
            title={resolvedTheme === 'dark' ? 'التبديل للوضع الفاتح' : 'التبديل للوضع الداكن'}
            className="p-2 rounded-xl border border-[#E5E3DD] bg-[#FAF9F7] hover:bg-[#F3EFE8] text-[#1A1A1E] transition-colors cursor-pointer"
          >
            {resolvedTheme === 'dark' ? (
              <Sun className="w-4 h-4 text-[#BD956D]" />
            ) : (
              <Moon className="w-4 h-4 text-[#A67C52]" />
            )}
          </button>

          {/* User Settings Button */}
          <button
            id="open-user-settings"
            type="button"
            onClick={onOpenSettings}
            aria-label="إعدادات المستخدم"
            title="إعدادات المستخدم (المظهر الداكن وتغيير كلمة المرور)"
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E3DD] bg-[#FAF9F7] hover:bg-[#F3EFE8] text-[#1A1A1E] text-xs font-bold px-2.5 py-2 transition-colors cursor-pointer"
          >
            <UserCog className="w-4 h-4 text-[#A67C52]" />
            <span className="hidden sm:inline">إعدادات</span>
          </button>

          <button
            id="quick-export-excel"
            type="button"
            onClick={() => exportFullERPToExcel(state)}
            aria-label="تصدير إكسل"
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#1A1A1E] hover:bg-[#2E2E35] text-white text-xs sm:text-sm font-medium px-2.5 sm:px-3.5 py-2 transition-colors cursor-pointer"
          >
            <Download className="w-4 h-4 text-[#BD956D]" />
            <span className="hidden sm:inline">تصدير إكسل</span>
          </button>
        </div>
      </div>

      {/* Compact Timestamps Sub-strip for Tablet & Mobile (< xl) */}
      <div className="xl:hidden mt-2 pt-2 border-t border-[#F0EFEA] flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px]">
        <div className="inline-flex items-center gap-1 text-[#6E6C66]">
          <LogIn className="w-3 h-3 text-[#A67C52] shrink-0" />
          <span>آخر دخول:</span>
          <span className="font-bold text-[#1A1A1E] tabular-nums">{lastLoginText}</span>
        </div>
        <button
          type="button"
          onClick={() => setActiveTab('audit')}
          title={lastTxTooltip}
          className="inline-flex items-center gap-1 text-[#6E6C66] hover:text-[#1A1A1E] cursor-pointer"
        >
          <Activity className="w-3 h-3 text-[#A67C52] shrink-0" />
          <span>آخر معاملة:</span>
          <span className="font-bold text-[#1A1A1E] tabular-nums">{lastTxText}</span>
        </button>
      </div>
    </header>
  );
};
