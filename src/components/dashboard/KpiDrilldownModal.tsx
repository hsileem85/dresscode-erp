import React, { useCallback, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpLeft,
  ArrowUpRight,
  ChevronDown,
  ChevronLeft,
  Layers,
  Package,
  Percent,
  Receipt,
  Search,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { useERP } from '../../context/ERPContext';
import type { NavTab, SalesOrder } from '../../types/erp';
import { formatMoney, formatNumber } from '../../utils/calculations';
import { toCairoISODate } from '../../utils/cairoTime';
import { matchesSmartQuery } from '../../utils/search';
import { Modal } from '../common/Modal';

export type DashboardKpiKey = 'sales' | 'net_profit' | 'operating_expenses' | 'cashbox';
export type CashboxSubTab = 'all' | 'capital' | 'collections' | 'expenses' | 'debts';

interface KpiDrilldownModalProps {
  kpi: DashboardKpiKey | null;
  initialCashboxTab?: CashboxSubTab;
  selectedMonth: string;
  monthLabel: string;
  onClose: () => void;
  onNavigateTab: (tab: NavTab) => void;
  onSwitchKpi: (kpi: DashboardKpiKey, cashboxTab?: CashboxSubTab) => void;
}

interface CashLedgerEntry {
  id: string;
  date: string;
  kind: 'capital' | 'collections' | 'expenses';
  badge: string;
  title: string;
  subtitle: string;
  method: string;
  signedAmount: number;
  runningBalance: number;
  order?: SalesOrder;
}

interface PnlLedgerEntry {
  id: string;
  date: string;
  kind: 'order' | 'expense';
  badge: string;
  title: string;
  subtitle: string;
  grossImpact: number;
  salesAmount?: number;
  cogsAmount?: number;
  order?: SalesOrder;
}

function formatDateShort(iso?: string | null): string {
  if (!iso) return '—';
  const clean = toCairoISODate(iso);
  const parts = clean.split('-');
  if (parts.length === 3) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }
  return clean;
}

export const KpiDrilldownModal: React.FC<KpiDrilldownModalProps> = ({
  kpi,
  initialCashboxTab = 'all',
  selectedMonth,
  monthLabel,
  onClose,
  onNavigateTab,
  onSwitchKpi,
}) => {
  const { state } = useERP();

  const [search, setSearch] = useState('');
  const [salesPaymentFilter, setSalesPaymentFilter] = useState<'all' | 'paid' | 'unpaid'>('all');
  const [pnlTab, setPnlTab] = useState<'all' | 'orders' | 'expenses'>('all');
  const [expCategoryFilter, setExpCategoryFilter] = useState<string>('all');
  const [cashTab, setCashTab] = useState<CashboxSubTab>(initialCashboxTab);
  const [expandedOrderIds, setExpandedOrderIds] = useState<Record<string, boolean>>({});

  const toggleOrderExpand = (orderId: string) => {
    setExpandedOrderIds((prev) => ({ ...prev, [orderId]: !prev[orderId] }));
  };

  // Lookup variantId -> model name, color, size, sku for line-item expansion
  const variantMetaMap = useMemo(() => {
    const map = new Map<
      string,
      { modelName: string; modelSku: string; variantSku: string; color: string; size: string }
    >();
    state.models.forEach((m) => {
      m.variants.forEach((v) => {
        map.set(v.id, {
          modelName: m.name,
          modelSku: m.sku,
          variantSku: v.variantSku,
          color: v.color,
          size: v.size,
        });
      });
    });
    return map;
  }, [state.models]);

  // Period-filtered orders & operating expenses (identical logic to DashboardView)
  const periodData = useMemo(() => {
    const orders = state.salesOrders
      .filter((o) => {
        if (o.status === 'cancelled') return false;
        if (selectedMonth === 'all') return true;
        return o.orderDate?.slice(5, 7) === selectedMonth;
      })
      .sort((a, b) => (b.orderDate || '').localeCompare(a.orderDate || ''));

    const allPeriodExpenses = state.expenses.filter((e) => {
      if (selectedMonth === 'all') return true;
      return e.expenseDate?.slice(5, 7) === selectedMonth;
    });

    const opExList = allPeriodExpenses
      .filter((e) => !e.isRawMaterialPurchase)
      .sort((a, b) => (b.expenseDate || '').localeCompare(a.expenseDate || ''));

    const rawMatCountInPeriod = allPeriodExpenses.filter((e) => e.isRawMaterialPurchase).length;
    const rawMatTotalInPeriod = allPeriodExpenses
      .filter((e) => e.isRawMaterialPurchase)
      .reduce((s, e) => s + e.amount, 0);

    const totalSales = orders.reduce((s, o) => s + (o.subtotal - o.discountAmount), 0);
    const totalCollected = orders.reduce((s, o) => s + o.paidAmount, 0);
    const totalDebts = orders.reduce((s, o) => s + o.remainingDebt, 0);
    const totalCogs = orders.reduce((s, o) => s + o.totalCogs, 0);
    const grossProfit = totalSales - totalCogs;
    const grossMarginPct = totalSales > 0 ? (grossProfit / totalSales) * 100 : 0;

    const fixedExp = opExList
      .filter((e) => e.category === 'ثابت')
      .reduce((s, e) => s + e.amount, 0);
    const variableExp = opExList
      .filter((e) => e.category === 'متغير')
      .reduce((s, e) => s + e.amount, 0);
    const marketingExp = opExList
      .filter((e) => e.category === 'تسويق')
      .reduce((s, e) => s + e.amount, 0);
    const totalOperatingExp = opExList.reduce((s, e) => s + e.amount, 0);
    const netProfit = grossProfit - totalOperatingExp;
    const netMarginPct = totalSales > 0 ? (netProfit / totalSales) * 100 : 0;
    const breakEvenSales = grossMarginPct > 0 ? totalOperatingExp / (grossMarginPct / 100) : 0;

    const distinctOpExCategories = Array.from(
      new Set(['ثابت', 'متغير', 'تسويق', ...opExList.map((e) => e.category).filter(Boolean)])
    );

    const debtOrders = orders.filter((o) => o.remainingDebt > 0);

    return {
      orders,
      opExList,
      rawMatCountInPeriod,
      rawMatTotalInPeriod,
      totalSales,
      totalCollected,
      totalDebts,
      totalCogs,
      grossProfit,
      grossMarginPct,
      fixedExp,
      variableExp,
      marketingExp,
      totalOperatingExp,
      netProfit,
      netMarginPct,
      breakEvenSales,
      distinctOpExCategories,
      debtOrders,
    };
  }, [state.salesOrders, state.expenses, selectedMonth]);

  // All-time Cashbox ledger (identical formula to DashboardView availableCash)
  const cashboxData = useMemo(() => {
    const totalPartnerCapital = state.partnerContributions.reduce((s, p) => s + p.amount, 0);
    const activeOrders = state.salesOrders.filter((o) => o.status !== 'cancelled');
    const allCollections = activeOrders.reduce((s, o) => s + o.paidAmount, 0);
    const allCashOut = state.expenses.reduce((s, e) => s + e.amount, 0);
    const availableCash = totalPartnerCapital + allCollections - allCashOut;

    const rawEntries: Omit<CashLedgerEntry, 'runningBalance'>[] = [];

    state.partnerContributions.forEach((p) => {
      rawEntries.push({
        id: `cap-${p.id}`,
        date: p.contributionDate || '',
        kind: 'capital',
        badge: 'رأس مال شريك',
        title: `إيداع الشريك: ${p.partnerName}`,
        subtitle: p.notes?.trim() || 'مساهمة رأس مال',
        method: 'رأس مال',
        signedAmount: p.amount,
      });
    });

    activeOrders.forEach((o) => {
      if (o.paidAmount <= 0) return;
      rawEntries.push({
        id: `col-${o.id}`,
        date: o.orderDate || '',
        kind: 'collections',
        badge: 'تحصيل مبيعات',
        title: `طلب ${o.orderNumber} — ${o.customerName}`,
        subtitle: `${o.platform || 'مبيعات'} • ${o.paymentStatus}${
          o.remainingDebt > 0 ? ` (متبقي ${formatMoney(o.remainingDebt, state.currency)})` : ''
        }`,
        method: o.platform || 'مبيعات',
        signedAmount: o.paidAmount,
        order: o,
      });
    });

    state.expenses.forEach((e) => {
      rawEntries.push({
        id: `exp-${e.id}`,
        date: e.expenseDate || '',
        kind: 'expenses',
        badge: e.isRawMaterialPurchase ? 'مشتريات خامات' : `مصروف (${e.category})`,
        title: e.title,
        subtitle: e.notes?.trim() || (e.isRawMaterialPurchase ? 'مشتريات خامات نقدية' : e.category),
        method: e.paymentMethod || 'كاش',
        signedAmount: -e.amount,
      });
    });

    const kindRank = (k: CashLedgerEntry['kind']) =>
      k === 'capital' ? 0 : k === 'collections' ? 1 : 2;

    rawEntries.sort((a, b) => {
      const cmpDate = (a.date || '').localeCompare(b.date || '');
      if (cmpDate !== 0) return cmpDate;
      const cmpKind = kindRank(a.kind) - kindRank(b.kind);
      if (cmpKind !== 0) return cmpKind;
      return a.id.localeCompare(b.id);
    });

    const withRunning: CashLedgerEntry[] = [];
    let running = 0;
    for (let i = 0; i < rawEntries.length; i += 1) {
      const entry = rawEntries[i];
      running += entry.signedAmount;
      withRunning.push({
        ...entry,
        runningBalance: running,
      });
    }

    // Newest first for display (top row shows latest running balance = availableCash)
    withRunning.reverse();

    return {
      totalPartnerCapital,
      allCollections,
      allCashOut,
      availableCash,
      entries: withRunning,
    };
  }, [state.partnerContributions, state.salesOrders, state.expenses, state.currency]);

  // Unified P&L Ledger (Orders gross profit + Operating expenses)
  const pnlUnifiedEntries = useMemo<PnlLedgerEntry[]>(() => {
    const items: PnlLedgerEntry[] = [];
    periodData.orders.forEach((o) => {
      const netSale = o.subtotal - o.discountAmount;
      const gross = netSale - o.totalCogs;
      items.push({
        id: `pnl-ord-${o.id}`,
        date: o.orderDate || '',
        kind: 'order',
        badge: 'مجمل ربح طلب',
        title: `طلب ${o.orderNumber} — ${o.customerName}`,
        subtitle: `مبيعات ${formatMoney(netSale, state.currency)} − تكلفة ${formatMoney(
          o.totalCogs,
          state.currency
        )}`,
        grossImpact: gross,
        salesAmount: netSale,
        cogsAmount: o.totalCogs,
        order: o,
      });
    });

    periodData.opExList.forEach((e) => {
      items.push({
        id: `pnl-exp-${e.id}`,
        date: e.expenseDate || '',
        kind: 'expense',
        badge: `مصروف (${e.category})`,
        title: e.title,
        subtitle: [e.paymentMethod, e.notes].filter(Boolean).join(' • ') || e.category,
        grossImpact: -e.amount,
      });
    });

    items.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    return items;
  }, [periodData.orders, periodData.opExList, state.currency]);

  // Helper to match order against search query (including line item model names & SKUs)
  const orderMatchesSearch = useCallback(
    (o: SalesOrder, q: string) => {
      if (!q.trim()) return true;
      const itemTexts = o.items.flatMap((it) => {
        const meta = variantMetaMap.get(it.variantId);
        return meta ? [meta.modelName, meta.modelSku, meta.variantSku, meta.color, meta.size] : [];
      });
      return matchesSmartQuery(q, [
        o.orderNumber,
        o.customerName,
        o.platform,
        o.paymentStatus,
        o.fulfillmentStatus,
        o.orderDate,
        o.notes,
        ...itemTexts,
      ]);
    },
    [variantMetaMap]
  );

  // Filtered rows per KPI view
  const filteredSalesOrders = useMemo(() => {
    return periodData.orders.filter((o) => {
      if (salesPaymentFilter === 'paid' && o.remainingDebt > 0) return false;
      if (salesPaymentFilter === 'unpaid' && o.remainingDebt <= 0) return false;
      return orderMatchesSearch(o, search);
    });
  }, [periodData.orders, salesPaymentFilter, search, orderMatchesSearch]);

  const filteredOpEx = useMemo(() => {
    return periodData.opExList.filter((e) => {
      if (expCategoryFilter !== 'all' && e.category !== expCategoryFilter) return false;
      return matchesSmartQuery(search, [
        e.title,
        e.category,
        e.paymentMethod,
        e.expenseDate,
        e.notes,
      ]);
    });
  }, [periodData.opExList, expCategoryFilter, search]);

  const filteredPnlEntries = useMemo(() => {
    return pnlUnifiedEntries.filter((entry) => {
      if (pnlTab === 'orders' && entry.kind !== 'order') return false;
      if (pnlTab === 'expenses' && entry.kind !== 'expense') return false;
      if (entry.order) return orderMatchesSearch(entry.order, search);
      return matchesSmartQuery(search, [entry.title, entry.subtitle, entry.badge, entry.date]);
    });
  }, [pnlUnifiedEntries, pnlTab, search, orderMatchesSearch]);

  const filteredCashEntries = useMemo(() => {
    return cashboxData.entries.filter((entry) => {
      if (cashTab !== 'all' && cashTab !== 'debts' && entry.kind !== cashTab) return false;
      if (entry.order) {
        return (
          orderMatchesSearch(entry.order, search) ||
          matchesSmartQuery(search, [entry.badge, entry.method])
        );
      }
      return matchesSmartQuery(search, [
        entry.title,
        entry.subtitle,
        entry.badge,
        entry.method,
        entry.date,
      ]);
    });
  }, [cashboxData.entries, cashTab, search, orderMatchesSearch]);

  const filteredDebtOrders = useMemo(() => {
    return periodData.debtOrders.filter((o) => orderMatchesSearch(o, search));
  }, [periodData.debtOrders, search, orderMatchesSearch]);

  // Modal header metadata
  const modalMeta = useMemo(() => {
    switch (kpi) {
      case 'sales':
        return {
          title: 'تفاصيل حركات إجمالي المبيعات',
          subtitle: `الفترة: ${monthLabel} • ${periodData.orders.length} طلب فعّال بإجمالي ${formatMoney(
            periodData.totalSales,
            state.currency
          )}`,
        };
      case 'net_profit':
        return {
          title: 'تفاصيل حركات صافي الربح (P&L)',
          subtitle: `الفترة: ${monthLabel} • صافي الربح ${formatMoney(
            periodData.netProfit,
            state.currency
          )} (${formatNumber(periodData.netMarginPct, 1)}%)`,
        };
      case 'operating_expenses':
        return {
          title: 'تفاصيل حركات المصروفات التشغيلية',
          subtitle: `الفترة: ${monthLabel} • ${periodData.opExList.length} حركة بإجمالي ${formatMoney(
            periodData.totalOperatingExp,
            state.currency
          )}`,
        };
      case 'cashbox':
        return {
          title: 'كشف حركة الخزنة والديون (المتاح بالخزنة)',
          subtitle: `رصيد تراكمي شامل جميع الفترات: ${formatMoney(
            cashboxData.availableCash,
            state.currency
          )} • ديون العملاء (${monthLabel}): ${formatMoney(
            periodData.totalDebts,
            state.currency
          )}`,
        };
      default:
        return { title: '', subtitle: '' };
    }
  }, [kpi, monthLabel, periodData, cashboxData.availableCash, state.currency]);

  const renderOrderItemsSubtable = (order: SalesOrder) => {
    const totalQty = order.items.reduce((s, it) => s + it.quantity, 0);
    return (
      <div className="bg-[#FAF9F7] border border-[#E5E3DD] rounded-xl p-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#6E6C66]">
          <span className="font-bold text-[#1A1A1E]">
            تفاصيل أصناف الطلب {order.orderNumber} ({totalQty} قطعة)
          </span>
          <div className="flex flex-wrap items-center gap-3 tabular-nums">
            <span>المجموع الفرعي: {formatMoney(order.subtotal, state.currency)}</span>
            {order.discountAmount > 0 && (
              <span className="text-rose-700 font-semibold">
                خصم: −{formatMoney(order.discountAmount, state.currency)}
              </span>
            )}
            {order.shippingFee > 0 && (
              <span>شحن: {formatMoney(order.shippingFee, state.currency)}</span>
            )}
          </div>
        </div>
        {order.items.length === 0 ? (
          <p className="text-xs text-[#6E6C66] py-1">لا توجد أصناف مسجلة لهذا الطلب.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[11px] text-right">
              <thead className="text-[#6E6C66] border-b border-[#E5E3DD]">
                <tr>
                  <th className="py-1.5 px-2">الموديل / المقاس</th>
                  <th className="py-1.5 px-2">الكمية</th>
                  <th className="py-1.5 px-2">سعر الوحدة</th>
                  <th className="py-1.5 px-2">الإجمالي</th>
                  <th className="py-1.5 px-2">التكلفة (COGS)</th>
                  <th className="py-1.5 px-2">ربح الصنف</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFECE6]">
                {order.items.map((it) => {
                  const meta = variantMetaMap.get(it.variantId);
                  const lineProfit = it.lineTotal - it.lineCogs;
                  return (
                    <tr key={it.id}>
                      <td className="py-1.5 px-2">
                        <div className="font-semibold text-[#1A1A1E]">
                          {meta ? `${meta.modelName}` : 'صنف مبيعات'}
                        </div>
                        {meta && (
                          <div className="text-[10px] text-[#6E6C66]">
                            {meta.color} • مقاس {meta.size} •{' '}
                            <span className="font-mono">{meta.variantSku}</span>
                          </div>
                        )}
                      </td>
                      <td className="py-1.5 px-2 tabular-nums font-bold">{it.quantity}</td>
                      <td className="py-1.5 px-2 tabular-nums">
                        {formatMoney(it.unitPrice, state.currency)}
                      </td>
                      <td className="py-1.5 px-2 tabular-nums font-semibold">
                        {formatMoney(it.lineTotal, state.currency)}
                      </td>
                      <td className="py-1.5 px-2 tabular-nums text-[#6E6C66]">
                        {formatMoney(it.lineCogs, state.currency)}
                      </td>
                      <td
                        className={`py-1.5 px-2 tabular-nums font-bold ${
                          lineProfit >= 0 ? 'text-emerald-700' : 'text-red-600'
                        }`}
                      >
                        {formatMoney(lineProfit, state.currency)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {order.notes && (
          <p className="text-[11px] text-[#6E6C66] pt-1 border-t border-[#E5E3DD]">
            ملاحظات: {order.notes}
          </p>
        )}
      </div>
    );
  };

  if (!kpi) return null;

  return (
    <Modal
      open={Boolean(kpi)}
      onClose={onClose}
      title={modalMeta.title}
      subtitle={modalMeta.subtitle}
      maxWidthClass="max-w-5xl"
    >
      <div className="space-y-4">
        {/* Quick KPI Switcher Strip */}
        <div className="flex flex-wrap items-center gap-1.5 pb-2 border-b border-[#E5E3DD]">
          {(
            [
              { key: 'sales', label: 'إجمالي المبيعات', icon: TrendingUp },
              { key: 'net_profit', label: 'صافي الربح', icon: Percent },
              { key: 'operating_expenses', label: 'المصروفات التشغيلية', icon: Package },
              { key: 'cashbox', label: 'المتاح بالخزنة', icon: Wallet },
            ] as const
          ).map(({ key, label, icon: Icon }) => {
            const active = kpi === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => onSwitchKpi(key)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#1A1A1E] text-white shadow-sm'
                    : 'bg-[#F3F2EE] text-[#6E6C66] hover:text-[#1A1A1E]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        {/* ============================================================
            1. SALES DRILL-DOWN
           ============================================================ */}
        {kpi === 'sales' && (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="rounded-xl bg-[#FAF9F7] border border-[#E5E3DD] p-3">
                <div className="text-[11px] text-[#6E6C66]">صافي المبيعات</div>
                <div className="text-sm sm:text-base font-extrabold text-[#1A1A1E] tabular-nums mt-0.5">
                  {formatMoney(periodData.totalSales, state.currency)}
                </div>
              </div>
              <div className="rounded-xl bg-[#FAF9F7] border border-[#E5E3DD] p-3">
                <div className="text-[11px] text-[#6E6C66]">عدد الطلبات</div>
                <div className="text-sm sm:text-base font-extrabold text-[#1A1A1E] tabular-nums mt-0.5">
                  {periodData.orders.length} طلب
                </div>
              </div>
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3">
                <div className="text-[11px] text-emerald-800">المحصّل فعلياً</div>
                <div className="text-sm sm:text-base font-extrabold text-emerald-700 tabular-nums mt-0.5">
                  {formatMoney(periodData.totalCollected, state.currency)}
                </div>
              </div>
              <div className="rounded-xl bg-rose-50 border border-rose-200 p-3">
                <div className="text-[11px] text-rose-800">متبقي عند العملاء</div>
                <div className="text-sm sm:text-base font-extrabold text-rose-700 tabular-nums mt-0.5">
                  {formatMoney(periodData.totalDebts, state.currency)}
                </div>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5 sm:items-center justify-between">
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: 'all', label: `الكل (${periodData.orders.length})` },
                    {
                      id: 'paid',
                      label: `مدفوع بالكامل (${
                        periodData.orders.filter((o) => o.remainingDebt <= 0).length
                      })`,
                    },
                    {
                      id: 'unpaid',
                      label: `عليه متبقي (${
                        periodData.orders.filter((o) => o.remainingDebt > 0).length
                      })`,
                    },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setSalesPaymentFilter(tab.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                      salesPaymentFilter === tab.id
                        ? 'bg-[#A67C52] text-white'
                        : 'bg-[#F3F2EE] text-[#6E6C66] hover:text-[#1A1A1E]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 text-[#9C9990] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="بحث برقم الطلب، العميل، الموديل..."
                  className="w-full rounded-xl border border-[#E5E3DD] bg-[#FAF9F7] pr-9 pl-3 py-1.5 text-xs focus:outline-none focus:border-[#A67C52]"
                />
              </div>
            </div>

            {filteredSalesOrders.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#E5E3DD] py-10 text-center text-xs text-[#6E6C66]">
                لا توجد طلبات مبيعات مطابقة للبحث في هذه الفترة.
              </div>
            ) : (
              <div className="rounded-xl border border-[#E5E3DD] overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-right">
                    <thead className="bg-[#FAF9F7] text-[#6E6C66] border-b border-[#E5E3DD]">
                      <tr>
                        <th className="py-2.5 px-3 w-8" />
                        <th className="py-2.5 px-3">التاريخ</th>
                        <th className="py-2.5 px-3">رقم الطلب</th>
                        <th className="py-2.5 px-3">العميل / القناة</th>
                        <th className="py-2.5 px-3">القطع</th>
                        <th className="py-2.5 px-3">صافي البيع</th>
                        <th className="py-2.5 px-3">المحصّل</th>
                        <th className="py-2.5 px-3">المتبقي</th>
                        <th className="py-2.5 px-3">الحالة</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F0EFEA]">
                      {filteredSalesOrders.map((o) => {
                        const netSale = o.subtotal - o.discountAmount;
                        const totalQty = o.items.reduce((s, it) => s + it.quantity, 0);
                        const isExpanded = Boolean(expandedOrderIds[o.id]);
                        return (
                          <React.Fragment key={o.id}>
                            <tr
                              onClick={() => toggleOrderExpand(o.id)}
                              className="hover:bg-[#FAF9F7] cursor-pointer transition-colors"
                            >
                              <td className="py-2.5 px-3 text-[#6E6C66]">
                                {isExpanded ? (
                                  <ChevronDown className="w-4 h-4 text-[#A67C52]" />
                                ) : (
                                  <ChevronLeft className="w-4 h-4" />
                                )}
                              </td>
                              <td className="py-2.5 px-3 tabular-nums text-[#6E6C66] whitespace-nowrap">
                                {formatDateShort(o.orderDate)}
                              </td>
                              <td className="py-2.5 px-3 font-mono font-bold text-[#1A1A1E] whitespace-nowrap">
                                {o.orderNumber}
                              </td>
                              <td className="py-2.5 px-3">
                                <div className="font-bold text-[#1A1A1E]">{o.customerName}</div>
                                <div className="text-[10px] text-[#6E6C66]">{o.platform}</div>
                              </td>
                              <td className="py-2.5 px-3 tabular-nums whitespace-nowrap">
                                {totalQty} قطعة
                              </td>
                              <td className="py-2.5 px-3 tabular-nums font-bold text-[#1A1A1E] whitespace-nowrap">
                                {formatMoney(netSale, state.currency)}
                                {o.discountAmount > 0 && (
                                  <div className="text-[10px] text-rose-600 font-normal">
                                    خصم {formatMoney(o.discountAmount, state.currency)}
                                  </div>
                                )}
                              </td>
                              <td className="py-2.5 px-3 tabular-nums font-semibold text-emerald-700 whitespace-nowrap">
                                {formatMoney(o.paidAmount, state.currency)}
                              </td>
                              <td
                                className={`py-2.5 px-3 tabular-nums font-bold whitespace-nowrap ${
                                  o.remainingDebt > 0 ? 'text-red-600' : 'text-[#6E6C66]'
                                }`}
                              >
                                {formatMoney(o.remainingDebt, state.currency)}
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                    o.remainingDebt <= 0
                                      ? 'bg-emerald-50 text-emerald-700'
                                      : o.paidAmount > 0
                                      ? 'bg-amber-50 text-amber-800'
                                      : 'bg-red-50 text-red-700'
                                  }`}
                                >
                                  {o.paymentStatus}
                                </span>
                              </td>
                            </tr>
                            {isExpanded && (
                              <tr>
                                <td colSpan={9} className="p-3 bg-[#FAF9F7]/50">
                                  {renderOrderItemsSubtable(o)}
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                    <tfoot className="bg-[#FAF9F7] border-t border-[#E5E3DD] font-extrabold">
                      <tr>
                        <td colSpan={5} className="py-2.5 px-3 text-[#1A1A1E]">
                          الإجمالي ({filteredSalesOrders.length} طلب)
                        </td>
                        <td className="py-2.5 px-3 tabular-nums text-[#1A1A1E] whitespace-nowrap">
                          {formatMoney(
                            filteredSalesOrders.reduce(
                              (s, o) => s + (o.subtotal - o.discountAmount),
                              0
                            ),
                            state.currency
                          )}
                        </td>
                        <td className="py-2.5 px-3 tabular-nums text-emerald-700 whitespace-nowrap">
                          {formatMoney(
                            filteredSalesOrders.reduce((s, o) => s + o.paidAmount, 0),
                            state.currency
                          )}
                        </td>
                        <td className="py-2.5 px-3 tabular-nums text-red-600 whitespace-nowrap">
                          {formatMoney(
                            filteredSalesOrders.reduce((s, o) => s + o.remainingDebt, 0),
                            state.currency
                          )}
                        </td>
                        <td />
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            )}
            <p className="text-[11px] text-[#6E6C66]">
              * اضغط على أي طلب لعرض تفاصيل الأصناف والمقاسات والتكلفة والربح لكل قطعة.
            </p>
          </>
        )}

        {/* ============================================================
            2. NET PROFIT DRILL-DOWN (P&L RECONCILIATION)
           ============================================================ */}
        {kpi === 'net_profit' && (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              <div className="rounded-xl bg-[#FAF9F7] border border-[#E5E3DD] p-2.5">
                <div className="text-[11px] text-[#6E6C66]">+ إجمالي المبيعات</div>
                <div className="text-sm font-extrabold text-[#1A1A1E] tabular-nums mt-0.5">
                  {formatMoney(periodData.totalSales, state.currency)}
                </div>
              </div>
              <div className="rounded-xl bg-[#FAF9F7] border border-[#E5E3DD] p-2.5">
                <div className="text-[11px] text-[#6E6C66]">− تكلفة البضاعة</div>
                <div className="text-sm font-extrabold text-[#6E6C66] tabular-nums mt-0.5">
                  {formatMoney(periodData.totalCogs, state.currency)}
                </div>
              </div>
              <div className="rounded-xl bg-[#FBF8F4] border border-[#E6D5C3] p-2.5">
                <div className="text-[11px] text-[#7B5836]">
                  = مجمل الربح ({formatNumber(periodData.grossMarginPct, 1)}%)
                </div>
                <div className="text-sm font-extrabold text-[#8E6742] tabular-nums mt-0.5">
                  {formatMoney(periodData.grossProfit, state.currency)}
                </div>
              </div>
              <div className="rounded-xl bg-rose-50 border border-rose-200 p-2.5">
                <div className="text-[11px] text-rose-800">− المصروفات التشغيلية</div>
                <div className="text-sm font-extrabold text-rose-700 tabular-nums mt-0.5">
                  {formatMoney(periodData.totalOperatingExp, state.currency)}
                </div>
              </div>
              <div
                className={`col-span-2 sm:col-span-1 rounded-xl border p-2.5 ${
                  periodData.netProfit >= 0
                    ? 'bg-emerald-50 border-emerald-200'
                    : 'bg-red-50 border-red-200'
                }`}
              >
                <div
                  className={`text-[11px] font-semibold ${
                    periodData.netProfit >= 0 ? 'text-emerald-800' : 'text-red-700'
                  }`}
                >
                  = صافي الربح
                </div>
                <div
                  className={`text-sm font-extrabold tabular-nums mt-0.5 ${
                    periodData.netProfit >= 0 ? 'text-emerald-700' : 'text-red-600'
                  }`}
                >
                  {formatMoney(periodData.netProfit, state.currency)}
                </div>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5 sm:items-center justify-between">
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: 'all', label: `كل حركات الربح والخسارة (${pnlUnifiedEntries.length})` },
                    { id: 'orders', label: `ربح الطلبات (${periodData.orders.length})` },
                    { id: 'expenses', label: `المصروفات المخصومة (${periodData.opExList.length})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setPnlTab(tab.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                      pnlTab === tab.id
                        ? 'bg-[#A67C52] text-white'
                        : 'bg-[#F3F2EE] text-[#6E6C66] hover:text-[#1A1A1E]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 text-[#9C9990] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="بحث في الطلبات أو المصروفات..."
                  className="w-full rounded-xl border border-[#E5E3DD] bg-[#FAF9F7] pr-9 pl-3 py-1.5 text-xs focus:outline-none focus:border-[#A67C52]"
                />
              </div>
            </div>

            {filteredPnlEntries.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#E5E3DD] py-10 text-center text-xs text-[#6E6C66]">
                لا توجد حركات مطابقة في هذه الفترة.
              </div>
            ) : (
              <div className="rounded-xl border border-[#E5E3DD] overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-right">
                    <thead className="bg-[#FAF9F7] text-[#6E6C66] border-b border-[#E5E3DD]">
                      <tr>
                        <th className="py-2.5 px-3 w-8" />
                        <th className="py-2.5 px-3">التاريخ</th>
                        <th className="py-2.5 px-3">النوع</th>
                        <th className="py-2.5 px-3">الحركة / التفاصيل</th>
                        <th className="py-2.5 px-3">المبيعات</th>
                        <th className="py-2.5 px-3">التكلفة (COGS)</th>
                        <th className="py-2.5 px-3">الأثر على صافي الربح</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F0EFEA]">
                      {filteredPnlEntries.map((entry) => {
                        const isOrder = Boolean(entry.order);
                        const isExpanded = entry.order ? Boolean(expandedOrderIds[entry.order.id]) : false;
                        return (
                          <React.Fragment key={entry.id}>
                            <tr
                              onClick={() => entry.order && toggleOrderExpand(entry.order.id)}
                              className={`hover:bg-[#FAF9F7] transition-colors ${
                                isOrder ? 'cursor-pointer' : ''
                              }`}
                            >
                              <td className="py-2.5 px-3 text-[#6E6C66]">
                                {isOrder ? (
                                  isExpanded ? (
                                    <ChevronDown className="w-4 h-4 text-[#A67C52]" />
                                  ) : (
                                    <ChevronLeft className="w-4 h-4" />
                                  )
                                ) : (
                                  <Receipt className="w-3.5 h-3.5 text-rose-500" />
                                )}
                              </td>
                              <td className="py-2.5 px-3 tabular-nums text-[#6E6C66] whitespace-nowrap">
                                {formatDateShort(entry.date)}
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                    entry.kind === 'order'
                                      ? 'bg-emerald-50 text-emerald-700'
                                      : 'bg-rose-50 text-rose-700'
                                  }`}
                                >
                                  {entry.badge}
                                </span>
                              </td>
                              <td className="py-2.5 px-3">
                                <div className="font-bold text-[#1A1A1E]">{entry.title}</div>
                                <div className="text-[10px] text-[#6E6C66]">{entry.subtitle}</div>
                              </td>
                              <td className="py-2.5 px-3 tabular-nums whitespace-nowrap">
                                {entry.salesAmount !== undefined
                                  ? formatMoney(entry.salesAmount, state.currency)
                                  : '—'}
                              </td>
                              <td className="py-2.5 px-3 tabular-nums text-[#6E6C66] whitespace-nowrap">
                                {entry.cogsAmount !== undefined
                                  ? formatMoney(entry.cogsAmount, state.currency)
                                  : '—'}
                              </td>
                              <td
                                className={`py-2.5 px-3 tabular-nums font-extrabold whitespace-nowrap ${
                                  entry.grossImpact >= 0 ? 'text-emerald-700' : 'text-red-600'
                                }`}
                              >
                                {entry.grossImpact > 0 ? '+' : ''}
                                {formatMoney(entry.grossImpact, state.currency)}
                              </td>
                            </tr>
                            {isExpanded && entry.order && (
                              <tr>
                                <td colSpan={7} className="p-3 bg-[#FAF9F7]/50">
                                  {renderOrderItemsSubtable(entry.order)}
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                    <tfoot className="bg-[#FAF9F7] border-t border-[#E5E3DD] font-extrabold">
                      <tr>
                        <td colSpan={4} className="py-2.5 px-3 text-[#1A1A1E]">
                          صافي الأثر المعروض ({filteredPnlEntries.length} حركة)
                        </td>
                        <td className="py-2.5 px-3 tabular-nums whitespace-nowrap">
                          {formatMoney(
                            filteredPnlEntries.reduce((s, e) => s + (e.salesAmount ?? 0), 0),
                            state.currency
                          )}
                        </td>
                        <td className="py-2.5 px-3 tabular-nums text-[#6E6C66] whitespace-nowrap">
                          {formatMoney(
                            filteredPnlEntries.reduce((s, e) => s + (e.cogsAmount ?? 0), 0),
                            state.currency
                          )}
                        </td>
                        <td
                          className={`py-2.5 px-3 tabular-nums whitespace-nowrap ${
                            filteredPnlEntries.reduce((s, e) => s + e.grossImpact, 0) >= 0
                              ? 'text-emerald-700'
                              : 'text-red-600'
                          }`}
                        >
                          {formatMoney(
                            filteredPnlEntries.reduce((s, e) => s + e.grossImpact, 0),
                            state.currency
                          )}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            )}
          </>
        )}

        {/* ============================================================
            3. OPERATING EXPENSES DRILL-DOWN
           ============================================================ */}
        {kpi === 'operating_expenses' && (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              <div className="rounded-xl bg-[#FAF9F7] border border-[#E5E3DD] p-2.5">
                <div className="text-[11px] text-[#6E6C66]">إجمالي التشغيلية</div>
                <div className="text-sm font-extrabold text-[#1A1A1E] tabular-nums mt-0.5">
                  {formatMoney(periodData.totalOperatingExp, state.currency)}
                </div>
              </div>
              <div className="rounded-xl bg-[#FAF9F7] border border-[#E5E3DD] p-2.5">
                <div className="text-[11px] text-[#6E6C66]">مصروفات ثابتة</div>
                <div className="text-sm font-bold text-[#1A1A1E] tabular-nums mt-0.5">
                  {formatMoney(periodData.fixedExp, state.currency)}
                </div>
              </div>
              <div className="rounded-xl bg-[#FAF9F7] border border-[#E5E3DD] p-2.5">
                <div className="text-[11px] text-[#6E6C66]">مصروفات متغيرة</div>
                <div className="text-sm font-bold text-[#1A1A1E] tabular-nums mt-0.5">
                  {formatMoney(periodData.variableExp, state.currency)}
                </div>
              </div>
              <div className="rounded-xl bg-[#FAF9F7] border border-[#E5E3DD] p-2.5">
                <div className="text-[11px] text-[#6E6C66]">تسويق وإعلانات</div>
                <div className="text-sm font-bold text-[#1A1A1E] tabular-nums mt-0.5">
                  {formatMoney(periodData.marketingExp, state.currency)}
                </div>
              </div>
              <div className="col-span-2 sm:col-span-1 rounded-xl bg-[#FBF8F4] border border-[#E6D5C3] p-2.5">
                <div className="text-[11px] text-[#7B5836]">نقطة التعادل</div>
                <div className="text-sm font-extrabold text-[#8E6742] tabular-nums mt-0.5">
                  {formatMoney(periodData.breakEvenSales, state.currency)}
                </div>
              </div>
            </div>

            {periodData.rawMatCountInPeriod > 0 && (
              <div className="rounded-xl bg-[#FBF8F4] border border-[#E6D5C3] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#7B5836]">
                <span className="flex items-center gap-2">
                  <Layers className="w-4 h-4 text-[#A67C52] shrink-0" />
                  <span>
                    مشتريات الخامات ({periodData.rawMatCountInPeriod} حركة بإجمالي{' '}
                    <b className="tabular-nums">
                      {formatMoney(periodData.rawMatTotalInPeriod, state.currency)}
                    </b>
                    ) مستبعدة من المصروفات التشغيلية لتجنب ازدواج تكلفة البضاعة (COGS).
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => onSwitchKpi('cashbox', 'expenses')}
                  className="font-bold text-[#8E6742] hover:underline cursor-pointer shrink-0"
                >
                  عرضها في الخزنة ←
                </button>
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-2.5 sm:items-center justify-between">
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setExpCategoryFilter('all')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                    expCategoryFilter === 'all'
                      ? 'bg-[#A67C52] text-white'
                      : 'bg-[#F3F2EE] text-[#6E6C66] hover:text-[#1A1A1E]'
                  }`}
                >
                  الكل ({periodData.opExList.length})
                </button>
                {periodData.distinctOpExCategories.map((cat) => {
                  const cnt = periodData.opExList.filter((e) => e.category === cat).length;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setExpCategoryFilter(cat)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                        expCategoryFilter === cat
                          ? 'bg-[#A67C52] text-white'
                          : 'bg-[#F3F2EE] text-[#6E6C66] hover:text-[#1A1A1E]'
                      }`}
                    >
                      {cat} ({cnt})
                    </button>
                  );
                })}
              </div>
              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 text-[#9C9990] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="بحث في بنود المصروفات..."
                  className="w-full rounded-xl border border-[#E5E3DD] bg-[#FAF9F7] pr-9 pl-3 py-1.5 text-xs focus:outline-none focus:border-[#A67C52]"
                />
              </div>
            </div>

            {filteredOpEx.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#E5E3DD] py-10 text-center text-xs text-[#6E6C66]">
                لا توجد مصروفات تشغيلية مطابقة في هذه الفترة.
              </div>
            ) : (
              <div className="rounded-xl border border-[#E5E3DD] overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-right">
                    <thead className="bg-[#FAF9F7] text-[#6E6C66] border-b border-[#E5E3DD]">
                      <tr>
                        <th className="py-2.5 px-3">التاريخ</th>
                        <th className="py-2.5 px-3">البند / الوصف</th>
                        <th className="py-2.5 px-3">التصنيف</th>
                        <th className="py-2.5 px-3">طريقة الدفع</th>
                        <th className="py-2.5 px-3">المبلغ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F0EFEA]">
                      {filteredOpEx.map((e) => (
                        <tr key={e.id} className="hover:bg-[#FAF9F7]">
                          <td className="py-2.5 px-3 tabular-nums text-[#6E6C66] whitespace-nowrap">
                            {formatDateShort(e.expenseDate)}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="font-bold text-[#1A1A1E]">{e.title}</div>
                            {e.notes && (
                              <div className="text-[10px] text-[#6E6C66] mt-0.5">{e.notes}</div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span className="px-2 py-0.5 rounded-full bg-[#F3F2EE] text-[#1A1A1E] text-[10px] font-bold">
                              {e.category}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-[#6E6C66] whitespace-nowrap">
                            {e.paymentMethod}
                          </td>
                          <td className="py-2.5 px-3 tabular-nums font-extrabold text-red-600 whitespace-nowrap">
                            {formatMoney(e.amount, state.currency)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="bg-[#FAF9F7] border-t border-[#E5E3DD] font-extrabold">
                      <tr>
                        <td colSpan={4} className="py-2.5 px-3 text-[#1A1A1E]">
                          الإجمالي ({filteredOpEx.length} حركة)
                        </td>
                        <td className="py-2.5 px-3 tabular-nums text-red-600 whitespace-nowrap">
                          {formatMoney(
                            filteredOpEx.reduce((s, e) => s + e.amount, 0),
                            state.currency
                          )}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            )}
          </>
        )}

        {/* ============================================================
            4. CASHBOX & CUSTOMER DEBTS DRILL-DOWN
           ============================================================ */}
        {kpi === 'cashbox' && (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3">
                <div className="text-[11px] text-emerald-800">+ رأس مال الشركاء</div>
                <div className="text-sm sm:text-base font-extrabold text-emerald-700 tabular-nums mt-0.5">
                  {formatMoney(cashboxData.totalPartnerCapital, state.currency)}
                </div>
              </div>
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3">
                <div className="text-[11px] text-emerald-800">+ تحصيلات المبيعات</div>
                <div className="text-sm sm:text-base font-extrabold text-emerald-700 tabular-nums mt-0.5">
                  {formatMoney(cashboxData.allCollections, state.currency)}
                </div>
              </div>
              <div className="rounded-xl bg-rose-50 border border-rose-200 p-3">
                <div className="text-[11px] text-rose-800">− المصروفات والخامات</div>
                <div className="text-sm sm:text-base font-extrabold text-rose-700 tabular-nums mt-0.5">
                  {formatMoney(cashboxData.allCashOut, state.currency)}
                </div>
              </div>
              <div className="rounded-xl bg-[#FBF8F4] border border-[#E6D5C3] p-3">
                <div className="text-[11px] text-[#7B5836]">= المتاح بالخزنة (تراكمي)</div>
                <div className="text-sm sm:text-base font-extrabold text-[#8E6742] tabular-nums mt-0.5">
                  {formatMoney(cashboxData.availableCash, state.currency)}
                </div>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5 sm:items-center justify-between">
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: 'all', label: `كل حركات الخزنة (${cashboxData.entries.length})` },
                    {
                      id: 'capital',
                      label: `رأس المال (${state.partnerContributions.length})`,
                    },
                    {
                      id: 'collections',
                      label: `التحصيلات (${
                        cashboxData.entries.filter((e) => e.kind === 'collections').length
                      })`,
                    },
                    {
                      id: 'expenses',
                      label: `المصروفات والخامات (${state.expenses.length})`,
                    },
                    {
                      id: 'debts',
                      label: `ديون العملاء (${periodData.debtOrders.length})`,
                    },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setCashTab(tab.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                      cashTab === tab.id
                        ? tab.id === 'debts'
                          ? 'bg-red-600 text-white'
                          : 'bg-[#A67C52] text-white'
                        : 'bg-[#F3F2EE] text-[#6E6C66] hover:text-[#1A1A1E]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 text-[#9C9990] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="بحث في الحركات أو العملاء..."
                  className="w-full rounded-xl border border-[#E5E3DD] bg-[#FAF9F7] pr-9 pl-3 py-1.5 text-xs focus:outline-none focus:border-[#A67C52]"
                />
              </div>
            </div>

            {cashTab === 'debts' ? (
              filteredDebtOrders.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#E5E3DD] py-10 text-center text-xs text-emerald-700 font-semibold">
                  لا توجد ديون عملاء متبقية في هذه الفترة ✓
                </div>
              ) : (
                <div className="rounded-xl border border-[#E5E3DD] overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-right">
                      <thead className="bg-[#FAF9F7] text-[#6E6C66] border-b border-[#E5E3DD]">
                        <tr>
                          <th className="py-2.5 px-3 w-8" />
                          <th className="py-2.5 px-3">التاريخ</th>
                          <th className="py-2.5 px-3">رقم الطلب</th>
                          <th className="py-2.5 px-3">العميل</th>
                          <th className="py-2.5 px-3">إجمالي الطلب</th>
                          <th className="py-2.5 px-3">المدفوع</th>
                          <th className="py-2.5 px-3">المتبقي (الدين)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F0EFEA]">
                        {filteredDebtOrders.map((o) => {
                          const isExpanded = Boolean(expandedOrderIds[o.id]);
                          return (
                            <React.Fragment key={o.id}>
                              <tr
                                onClick={() => toggleOrderExpand(o.id)}
                                className="hover:bg-[#FAF9F7] cursor-pointer"
                              >
                                <td className="py-2.5 px-3 text-[#6E6C66]">
                                  {isExpanded ? (
                                    <ChevronDown className="w-4 h-4 text-[#A67C52]" />
                                  ) : (
                                    <ChevronLeft className="w-4 h-4" />
                                  )}
                                </td>
                                <td className="py-2.5 px-3 tabular-nums text-[#6E6C66] whitespace-nowrap">
                                  {formatDateShort(o.orderDate)}
                                </td>
                                <td className="py-2.5 px-3 font-mono font-bold whitespace-nowrap">
                                  {o.orderNumber}
                                </td>
                                <td className="py-2.5 px-3 font-bold text-[#1A1A1E]">
                                  {o.customerName}
                                </td>
                                <td className="py-2.5 px-3 tabular-nums whitespace-nowrap">
                                  {formatMoney(o.totalAmount, state.currency)}
                                </td>
                                <td className="py-2.5 px-3 tabular-nums text-emerald-700 font-semibold whitespace-nowrap">
                                  {formatMoney(o.paidAmount, state.currency)}
                                </td>
                                <td className="py-2.5 px-3 tabular-nums text-red-600 font-extrabold whitespace-nowrap">
                                  {formatMoney(o.remainingDebt, state.currency)}
                                </td>
                              </tr>
                              {isExpanded && (
                                <tr>
                                  <td colSpan={7} className="p-3 bg-[#FAF9F7]/50">
                                    {renderOrderItemsSubtable(o)}
                                  </td>
                                </tr>
                              )}
                            </React.Fragment>
                          );
                        })}
                      </tbody>
                      <tfoot className="bg-[#FAF9F7] border-t border-[#E5E3DD] font-extrabold">
                        <tr>
                          <td colSpan={4} className="py-2.5 px-3 text-[#1A1A1E]">
                            إجمالي ديون العملاء ({filteredDebtOrders.length} طلب)
                          </td>
                          <td className="py-2.5 px-3 tabular-nums whitespace-nowrap">
                            {formatMoney(
                              filteredDebtOrders.reduce((s, o) => s + o.totalAmount, 0),
                              state.currency
                            )}
                          </td>
                          <td className="py-2.5 px-3 tabular-nums text-emerald-700 whitespace-nowrap">
                            {formatMoney(
                              filteredDebtOrders.reduce((s, o) => s + o.paidAmount, 0),
                              state.currency
                            )}
                          </td>
                          <td className="py-2.5 px-3 tabular-nums text-red-600 whitespace-nowrap">
                            {formatMoney(
                              filteredDebtOrders.reduce((s, o) => s + o.remainingDebt, 0),
                              state.currency
                            )}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </div>
              )
            ) : filteredCashEntries.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#E5E3DD] py-10 text-center text-xs text-[#6E6C66]">
                لا توجد حركات خزنة مطابقة للبحث.
              </div>
            ) : (
              <div className="rounded-xl border border-[#E5E3DD] overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-right">
                    <thead className="bg-[#FAF9F7] text-[#6E6C66] border-b border-[#E5E3DD]">
                      <tr>
                        <th className="py-2.5 px-3 w-8" />
                        <th className="py-2.5 px-3">التاريخ</th>
                        <th className="py-2.5 px-3">نوع الحركة</th>
                        <th className="py-2.5 px-3">البيان / التفاصيل</th>
                        <th className="py-2.5 px-3">القناة / الطريقة</th>
                        <th className="py-2.5 px-3">القيمة</th>
                        {cashTab === 'all' && !search.trim() && (
                          <th className="py-2.5 px-3">الرصيد التراكمي</th>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F0EFEA]">
                      {filteredCashEntries.map((entry) => {
                        const isPositive = entry.signedAmount >= 0;
                        const isOrder = Boolean(entry.order);
                        const isExpanded = entry.order
                          ? Boolean(expandedOrderIds[entry.order.id])
                          : false;
                        return (
                          <React.Fragment key={entry.id}>
                            <tr
                              onClick={() => entry.order && toggleOrderExpand(entry.order.id)}
                              className={`hover:bg-[#FAF9F7] transition-colors ${
                                isOrder ? 'cursor-pointer' : ''
                              }`}
                            >
                              <td className="py-2.5 px-3">
                                {isOrder ? (
                                  isExpanded ? (
                                    <ChevronDown className="w-4 h-4 text-[#A67C52]" />
                                  ) : (
                                    <ChevronLeft className="w-4 h-4 text-[#6E6C66]" />
                                  )
                                ) : isPositive ? (
                                  <ArrowDownLeft className="w-4 h-4 text-emerald-600" />
                                ) : (
                                  <ArrowUpRight className="w-4 h-4 text-rose-600" />
                                )}
                              </td>
                              <td className="py-2.5 px-3 tabular-nums text-[#6E6C66] whitespace-nowrap">
                                {formatDateShort(entry.date)}
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                    entry.kind === 'capital'
                                      ? 'bg-sky-50 text-sky-700'
                                      : entry.kind === 'collections'
                                      ? 'bg-emerald-50 text-emerald-700'
                                      : 'bg-rose-50 text-rose-700'
                                  }`}
                                >
                                  {entry.badge}
                                </span>
                              </td>
                              <td className="py-2.5 px-3">
                                <div className="font-bold text-[#1A1A1E]">{entry.title}</div>
                                <div className="text-[10px] text-[#6E6C66]">{entry.subtitle}</div>
                              </td>
                              <td className="py-2.5 px-3 text-[#6E6C66] whitespace-nowrap">
                                {entry.method}
                              </td>
                              <td
                                className={`py-2.5 px-3 tabular-nums font-extrabold whitespace-nowrap ${
                                  isPositive ? 'text-emerald-700' : 'text-red-600'
                                }`}
                              >
                                {isPositive ? '+' : ''}
                                {formatMoney(entry.signedAmount, state.currency)}
                              </td>
                              {cashTab === 'all' && !search.trim() && (
                                <td className="py-2.5 px-3 tabular-nums font-bold text-[#8E6742] whitespace-nowrap">
                                  {formatMoney(entry.runningBalance, state.currency)}
                                </td>
                              )}
                            </tr>
                            {isExpanded && entry.order && (
                              <tr>
                                <td
                                  colSpan={cashTab === 'all' && !search.trim() ? 7 : 6}
                                  className="p-3 bg-[#FAF9F7]/50"
                                >
                                  {renderOrderItemsSubtable(entry.order)}
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                    <tfoot className="bg-[#FAF9F7] border-t border-[#E5E3DD] font-extrabold">
                      <tr>
                        <td colSpan={5} className="py-2.5 px-3 text-[#1A1A1E]">
                          صافي الحركات المعروضة ({filteredCashEntries.length} حركة)
                        </td>
                        <td
                          className={`py-2.5 px-3 tabular-nums whitespace-nowrap ${
                            filteredCashEntries.reduce((s, e) => s + e.signedAmount, 0) >= 0
                              ? 'text-emerald-700'
                              : 'text-red-600'
                          }`}
                        >
                          {formatMoney(
                            filteredCashEntries.reduce((s, e) => s + e.signedAmount, 0),
                            state.currency
                          )}
                        </td>
                        {cashTab === 'all' && !search.trim() && (
                          <td className="py-2.5 px-3 tabular-nums text-[#8E6742] whitespace-nowrap">
                            {formatMoney(cashboxData.availableCash, state.currency)}
                          </td>
                        )}
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            )}
          </>
        )}

        {/* Footer Quick Navigation Actions */}
        <div className="pt-3 border-t border-[#E5E3DD] flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {(kpi === 'sales' || kpi === 'net_profit' || kpi === 'cashbox') && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onNavigateTab('sales');
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#F3F2EE] hover:bg-[#E5E3DD] text-[#1A1A1E] px-3.5 py-2 text-xs font-bold cursor-pointer transition-colors"
              >
                <span>الذهاب إلى المبيعات والطلبات</span>
                <ArrowUpLeft className="w-3.5 h-3.5 text-[#A67C52]" />
              </button>
            )}
            {(kpi === 'operating_expenses' || kpi === 'net_profit' || kpi === 'cashbox') && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onNavigateTab('expenses');
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#F3F2EE] hover:bg-[#E5E3DD] text-[#1A1A1E] px-3.5 py-2 text-xs font-bold cursor-pointer transition-colors"
              >
                <span>الذهاب إلى المصروفات والخزنة</span>
                <ArrowUpLeft className="w-3.5 h-3.5 text-[#A67C52]" />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-[#1A1A1E] hover:bg-[#2E2E35] text-white px-4 py-2 text-xs font-bold cursor-pointer transition-colors"
          >
            إغلاق
          </button>
        </div>
      </div>
    </Modal>
  );
};
