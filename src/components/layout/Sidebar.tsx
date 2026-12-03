import React from 'react';
import {
  BarChart3,
  Calculator,
  Database,
  Factory,
  FileSpreadsheet,
  Hammer,
  History,
  Layers,
  LayoutDashboard,
  LogIn,
  LogOut,
  Receipt,
  Scale,
  Scissors,
  Settings,
  Settings2,
  ShieldCheck,
  ShoppingBag,
  Users,
  Wallet,
  Workflow,
  X,
} from 'lucide-react';
import { useERP } from '../../context/ERPContext';
import { formatDisplayIdentifier, isSupabaseConfigured } from '../../lib/supabase';
import { CURRENCIES } from '../../types/erp';
import type { CurrencyCode, NavTab } from '../../types/erp';

interface SidebarProps {
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onOpenSettings: () => void;
}

interface NavItem {
  id: NavTab;
  label: string;
  sublabel: string;
  icon: React.FC<{ className?: string }>;
  badge?: string;
}

const NAV_SECTIONS: { title?: string; items: NavItem[] }[] = [
  {
    items: [
      {
        id: 'dashboard',
        label: 'لوحة التحكم والأرباح (P&L)',
        sublabel: 'الملخص الشهري ونقطة التعادل',
        icon: LayoutDashboard,
      },
      {
        id: 'workflow',
        label: 'مسارات العمل الموجهة',
        sublabel: 'تصنيع ذكي • إطلاق موديل • بيع وتحصيل',
        icon: Workflow,
        badge: 'ذكي',
      },
    ],
  },
  {
    title: '١. التأسيس والبيانات الأساسية',
    items: [
      {
        id: 'basicdata',
        label: 'البيانات الأساسية والتكويد',
        sublabel: 'الموردين والورش والقوائم المنسدلة',
        icon: Settings2,
      },
      {
        id: 'materials',
        label: 'الخامات والكلف',
        sublabel: 'الأقمشة والإكسسوارات والوحدات',
        icon: Layers,
      },
      {
        id: 'labor',
        label: 'التشغيل الخارجي',
        sublabel: 'الورش ومراحل التصنيع',
        icon: Hammer,
      },
    ],
  },
  {
    title: '٢. المشتريات والتصميم والتسعير',
    items: [
      {
        id: 'purchases',
        label: 'المشتريات والمخزن',
        sublabel: 'أوامر الشراء ومتوسط التكلفة',
        icon: ShoppingBag,
      },
      {
        id: 'models',
        label: 'الموديلات والباترون',
        sublabel: 'بطاقة التكلفة والتسعير الفعلي',
        icon: Scissors,
      },
      {
        id: 'calculator',
        label: 'حاسبة التكلفة والتسعير',
        sublabel: 'المصاريف غير المباشرة والربح',
        icon: Calculator,
      },
    ],
  },
  {
    title: '٣. التصنيع والعملاء والمبيعات',
    items: [
      {
        id: 'production',
        label: 'أوامر التصنيع والمنتج التام',
        sublabel: 'صرف الخامات ومخزون المقاسات',
        icon: Factory,
      },
      {
        id: 'customers',
        label: 'العملاء (CRM)',
        sublabel: 'التصنيفات والمحافظات والديون',
        icon: Users,
      },
      {
        id: 'sales',
        label: 'الطلبات والمبيعات',
        sublabel: 'التحصيل والديون وحالة التسليم',
        icon: Receipt,
      },
    ],
  },
  {
    title: '٤. المالية والتقارير والأدوات',
    items: [
      {
        id: 'expenses',
        label: 'المصروفات والخزنة',
        sublabel: 'المتاح ورأس مال الشركاء',
        icon: Wallet,
      },
      {
        id: 'reconciliation',
        label: 'الجرد والتسوية',
        sublabel: 'جرد الخزنة والمخزون وفروق العجز والزيادة',
        icon: Scale,
        badge: 'جديد',
      },
      {
        id: 'reports',
        label: 'التقارير التحليلية',
        sublabel: 'الربحية، حركة المخزون وكشف الأموال',
        icon: BarChart3,
      },
      {
        id: 'audit',
        label: 'سجل التدقيق والأرشفة',
        sublabel: 'من أضاف وعدّل + الصلاحيات و 500 MB',
        icon: History,
      },
      {
        id: 'excel',
        label: 'استيراد وتصدير إكسل',
        sublabel: 'ملفات .xlsx ونسخ احتياطي',
        icon: FileSpreadsheet,
      },
    ],
  },
];

export const Sidebar: React.FC<SidebarProps> = ({
  mobileOpen,
  onCloseMobile,
  onOpenSettings,
}) => {
  const {
    activeTab,
    setActiveTab,
    state,
    setCurrency,
    user,
    userRole,
    pendingApprovalsCount,
    cloudConnected,
    signOut,
    setOfflineMode,
  } = useERP();

  const handleSelect = (tab: NavTab) => {
    setActiveTab(tab);
    onCloseMobile();
  };

  return (
    <>
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-[#121215]/50 backdrop-blur-[2px] lg:hidden"
          onClick={onCloseMobile}
        />
      )}

      <aside
        className={`fixed lg:static inset-y-0 right-0 z-50 w-72 max-w-[85vw] bg-[#1A1A1E] text-white flex flex-col border-l border-[#2B2B32] transition-transform duration-200 ease-out shrink-0 ${
          mobileOpen ? 'translate-x-0' : 'translate-x-full lg:translate-x-0'
        }`}
      >
        {/* Brand Header */}
        <div className="px-6 py-5 border-b border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#BD956D] to-[#8E6742] flex items-center justify-center shadow-sm shrink-0">
              <span
                className="text-white text-lg font-semibold tracking-wider"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                DC
              </span>
            </div>
            <div>
              <div
                className="text-lg font-semibold tracking-[0.14em] text-white leading-tight"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                DRESSCODE
              </div>
              <p className="text-[11px] text-[#B4B2AA] mt-0.5">
                نظام التصنيع وحساب التكاليف
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="إغلاق القائمة"
            className="lg:hidden p-1.5 rounded-lg text-[#B4B2AA] hover:text-white hover:bg-white/10"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Links (Operational Sequence) */}
        <nav className="flex-1 px-3.5 py-3.5 space-y-3 overflow-y-auto" aria-label="التنقل الرئيسي">
          {NAV_SECTIONS.map((section, sectionIdx) => (
            <div key={section.title || `sec-${sectionIdx}`} className="space-y-1">
              {section.title && (
                <div className="px-3 pt-1 pb-0.5 text-[10px] font-bold tracking-wide text-[#BD956D]/85">
                  {section.title}
                </div>
              )}
              {section.items.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                const showPendingBadge =
                  item.id === 'audit' && userRole === 'admin' && pendingApprovalsCount > 0;
                return (
                  <button
                    key={item.id}
                    id={`nav-${item.id}`}
                    type="button"
                    onClick={() => handleSelect(item.id)}
                    className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-right transition-all cursor-pointer ${
                      isActive
                        ? 'bg-[#A67C52] text-white shadow-sm'
                        : 'text-[#D6D4CE] hover:bg-white/[0.06] hover:text-white'
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        isActive ? 'text-white' : 'text-[#A67C52]'
                      }`}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="text-xs sm:text-sm font-semibold leading-snug truncate">
                          {item.label}
                        </span>
                        {showPendingBadge ? (
                          <span
                            className="shrink-0 text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-amber-400 text-[#1A1A1E] tabular-nums"
                            title={`${pendingApprovalsCount} طلب تسجيل جديد بانتظار موافقة الأدمن`}
                          >
                            {pendingApprovalsCount} طلب
                          </span>
                        ) : (
                          item.badge && (
                            <span
                              className={`shrink-0 text-[9px] font-extrabold px-1.5 py-0.5 rounded-full ${
                                isActive
                                  ? 'bg-white/20 text-white'
                                  : 'bg-[#A67C52]/25 text-[#DFB88C]'
                              }`}
                            >
                              {item.badge}
                            </span>
                          )
                        )}
                      </div>
                      <div
                        className={`text-[10px] truncate mt-0.5 ${
                          isActive ? 'text-white/85' : 'text-[#8F8D86]'
                        }`}
                      >
                        {item.sublabel}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        {/* Currency, Auth & Brand Footer */}
        <div className="p-4 border-t border-white/10 space-y-3 bg-[#151518]">
          {isSupabaseConfigured && (
            <div className="rounded-xl bg-[#232329] border border-white/10 p-2.5 flex items-center justify-between gap-2">
              <div className="min-w-0 flex items-center gap-2">
                <Database
                  className={`w-4 h-4 shrink-0 ${
                    cloudConnected ? 'text-emerald-400' : 'text-[#BD956D]'
                  }`}
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] font-bold text-white truncate">
                      {cloudConnected ? 'PostgreSQL متصل' : 'وضع محلي تجريبي'}
                    </span>
                    <span
                      className={`inline-flex items-center gap-0.5 text-[9px] font-bold px-1.5 py-0.5 rounded-full shrink-0 ${
                        userRole === 'admin'
                          ? 'bg-[#A67C52]/25 text-[#DFB88C]'
                          : 'bg-sky-500/20 text-sky-300'
                      }`}
                    >
                      <ShieldCheck className="w-2.5 h-2.5" />
                      {userRole === 'admin' ? 'مدير' : 'مدخل بيانات'}
                    </span>
                  </div>
                  {user?.email && (
                    <div className="text-[10px] text-[#9C9990] truncate" dir="ltr">
                      {formatDisplayIdentifier(user.email)}
                    </div>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  onClick={onOpenSettings}
                  title="إعدادات المستخدم والمظهر وكلمة المرور"
                  aria-label="إعدادات المستخدم"
                  className="p-1.5 rounded-lg text-[#B4B2AA] hover:text-white hover:bg-white/10 cursor-pointer"
                >
                  <Settings className="w-3.5 h-3.5" />
                </button>
                {cloudConnected ? (
                  <button
                    type="button"
                    onClick={() => void signOut()}
                    title="تسجيل الخروج"
                    className="p-1.5 rounded-lg text-[#B4B2AA] hover:text-white hover:bg-white/10 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setOfflineMode(false)}
                    title="تسجيل الدخول للسحابة"
                    className="p-1.5 rounded-lg text-[#BD956D] hover:text-white hover:bg-white/10 cursor-pointer"
                  >
                    <LogIn className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          )}

          {!isSupabaseConfigured && (
            <button
              type="button"
              onClick={onOpenSettings}
              className="w-full rounded-xl bg-[#232329] hover:bg-[#2C2C34] border border-white/10 px-3 py-2 flex items-center justify-between text-xs font-semibold text-white cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <Settings className="w-3.5 h-3.5 text-[#BD956D]" />
                <span>إعدادات المستخدم والمظهر</span>
              </span>
            </button>
          )}

          <div>
            <label
              htmlFor="currency-selector"
              className="block text-[11px] text-[#9C9990] mb-1.5 font-medium"
            >
              عملة النظام والتسعير
            </label>
            <select
              id="currency-selector"
              value={state.currency}
              onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
              className="w-full rounded-lg bg-[#232329] border border-white/10 px-3 py-2 text-xs text-white focus:outline-none focus:border-[#A67C52] cursor-pointer"
            >
              {Object.values(CURRENCIES).map((c) => (
                <option key={c.code} value={c.code}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center justify-between text-[11px] text-[#8F8D86] pt-1">
            <span>dresscode-clothing.com</span>
            <span className="text-[#BD956D] font-medium">ERP v2.0</span>
          </div>
        </div>
      </aside>
    </>
  );
};
