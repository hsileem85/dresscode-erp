import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  Boxes,
  Landmark,
  Layers,
  PieChart,
  Plus,
  Receipt,
  Trash2,
  Wallet,
} from 'lucide-react';
import { useERP } from '../../context/ERPContext';
import { getLookupLabels } from '../../data/defaultLookups';
import { newUuid } from '../../lib/supabase';
import {
  calculateModelCost,
  formatMoney,
  formatNumber,
  getEffectiveVariantPrice,
  getTrimUnitCost,
} from '../../utils/calculations';
import { getCairoTodayISO } from '../../utils/cairoTime';
import { Modal } from '../common/Modal';

export const ExpensesCashboxView: React.FC = () => {
  const {
    state,
    userRole,
    saveExpense,
    deleteExpense,
    savePartnerContribution,
    deletePartnerContribution,
  } = useERP();

  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [monthFilter, setMonthFilter] = useState<string>('all');
  const [expModalOpen, setExpModalOpen] = useState(false);
  const [partnerModalOpen, setPartnerModalOpen] = useState(false);

  // Expense form
  const [expTitle, setExpTitle] = useState('');
  const [expCategory, setExpCategory] = useState('متغير');
  const [expIsRaw, setExpIsRaw] = useState(false);
  const [expAmount, setExpAmount] = useState<number>(0);
  const [expDate, setExpDate] = useState(() => getCairoTodayISO());
  const [expMethod, setExpMethod] = useState('كاش');
  const [expNotes, setExpNotes] = useState('');

  // Partner capital form
  const [partnerName, setPartnerName] = useState('رنا');
  const [partnerAmount, setPartnerAmount] = useState<number>(0);
  const [partnerDate, setPartnerDate] = useState(() => getCairoTodayISO());
  const [partnerNotes, setPartnerNotes] = useState('');

  const availableMonths = useMemo(() => {
    const set = new Set<string>();
    state.expenses.forEach((e) => {
      if (e.expenseDate && e.expenseDate.length >= 7) set.add(e.expenseDate.slice(0, 7));
    });
    return Array.from(set).sort().reverse();
  }, [state.expenses]);

  const filteredExpenses = useMemo(() => {
    return state.expenses.filter((e) => {
      if (categoryFilter !== 'all' && e.category !== categoryFilter) return false;
      if (monthFilter !== 'all' && !e.expenseDate.startsWith(monthFilter)) return false;
      return true;
    });
  }, [state.expenses, categoryFilter, monthFilter]);

  // Cashbox math (المتاح بالخزنة)
  const totalPartnerCapital = state.partnerContributions.reduce((s, p) => s + p.amount, 0);
  const activeSalesOrders = state.salesOrders.filter((o) => o.status !== 'cancelled');
  const totalCollections = activeSalesOrders.reduce((s, o) => s + o.paidAmount, 0);
  const totalExpensesOutflow = state.expenses.reduce((s, e) => s + e.amount, 0);
  const operatingExpensesOnly = state.expenses
    .filter((e) => !e.isRawMaterialPurchase)
    .reduce((s, e) => s + e.amount, 0);
  const rawMaterialOutflow = totalExpensesOutflow - operatingExpensesOnly;
  const availableCash = totalPartnerCapital + totalCollections - totalExpensesOutflow;

  // Live Project Assets Valuation (إجمالي قيمة أصول المشروع الآن)
  const projectAssets = useMemo(() => {
    const fabricsValue = state.fabrics.reduce(
      (sum, f) => sum + Math.max(f.stockQty || 0, 0) * (f.pricePerUnit || 0),
      0
    );
    const trimsValue = state.trims.reduce(
      (sum, t) => sum + Math.max(t.stockQty || 0, 0) * getTrimUnitCost(t),
      0
    );
    const rawMaterialsValue = fabricsValue + trimsValue;
    const rawItemsInStock =
      state.fabrics.filter((f) => f.stockQty > 0).length +
      state.trims.filter((t) => t.stockQty > 0).length;

    let finishedGoodsCostValue = 0;
    let finishedGoodsRetailValue = 0;
    let finishedGoodsPieces = 0;

    state.models.forEach((m) => {
      const fallbackCost = calculateModelCost(
        m,
        state.fabrics,
        state.trims,
        state.overhead
      ).totalUnitCost;
      m.variants.forEach((v) => {
        const qty = Math.max(v.finishedGoodsQty || 0, 0);
        if (qty <= 0) return;
        const unitCost = v.avgUnitCogs > 0 ? v.avgUnitCogs : fallbackCost;
        finishedGoodsPieces += qty;
        finishedGoodsCostValue += qty * unitCost;
        finishedGoodsRetailValue += qty * getEffectiveVariantPrice(m, v).sellingPrice;
      });
    });

    const customerReceivables = activeSalesOrders.reduce(
      (sum, o) => sum + Math.max(o.remainingDebt || 0, 0),
      0
    );
    const openDebtOrdersCount = activeSalesOrders.filter((o) => o.remainingDebt > 0).length;

    const totalAssets =
      availableCash + rawMaterialsValue + finishedGoodsCostValue + customerReceivables;
    const positiveSum =
      Math.max(availableCash, 0) +
      rawMaterialsValue +
      finishedGoodsCostValue +
      customerReceivables;

    const pct = (val: number) =>
      positiveSum > 0 ? Math.max(0, (Math.max(val, 0) / positiveSum) * 100) : 0;

    return {
      fabricsValue,
      trimsValue,
      rawMaterialsValue,
      rawItemsInStock,
      finishedGoodsCostValue,
      finishedGoodsRetailValue,
      finishedGoodsPieces,
      customerReceivables,
      openDebtOrdersCount,
      totalAssets,
      netVsCapital: totalAssets - totalPartnerCapital,
      cashPct: pct(availableCash),
      rawPct: pct(rawMaterialsValue),
      fgPct: pct(finishedGoodsCostValue),
      debtPct: pct(customerReceivables),
    };
  }, [
    state.fabrics,
    state.trims,
    state.models,
    state.overhead,
    activeSalesOrders,
    availableCash,
    totalPartnerCapital,
  ]);

  // Group partner totals
  const partnerTotals = useMemo(() => {
    const map = new Map<string, number>();
    state.partnerContributions.forEach((p) => {
      map.set(p.partnerName, (map.get(p.partnerName) || 0) + p.amount);
    });
    return Array.from(map.entries());
  }, [state.partnerContributions]);

  const handleSaveExpense = (e: React.FormEvent) => {
    e.preventDefault();
    if (!expTitle.trim() || expAmount <= 0) return;
    saveExpense({
      id: newUuid(),
      expenseDate: expDate,
      title: expTitle.trim(),
      category: expCategory,
      isRawMaterialPurchase: expIsRaw || expCategory === 'خامات',
      amount: Number(expAmount),
      paymentMethod: expMethod,
      notes: expNotes.trim(),
    });
    setExpModalOpen(false);
    setExpTitle('');
    setExpAmount(0);
    setExpNotes('');
  };

  const handleSavePartner = (e: React.FormEvent) => {
    e.preventDefault();
    if (!partnerName.trim() || partnerAmount === 0) return;
    savePartnerContribution({
      id: newUuid(),
      partnerName: partnerName.trim(),
      contributionDate: partnerDate,
      amount: Number(partnerAmount),
      notes: partnerNotes.trim(),
    });
    setPartnerModalOpen(false);
    setPartnerAmount(0);
    setPartnerNotes('');
  };

  return (
    <div className="space-y-6">
      {/* Live Cashbox Banner */}
      <div className="bg-[#1A1A1E] text-white rounded-2xl p-4 sm:p-6 shadow-md">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-white/10">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-[#A67C52] flex items-center justify-center shrink-0">
              <Wallet className="w-5 h-5 text-white" />
            </span>
            <div>
              <h2 className="text-sm sm:text-base font-bold">الخزنة والسيولة المتاحة (المتاح)</h2>
              <p className="text-[11px] sm:text-xs text-[#B4B2AA]">
                رأس مال الشركاء + تحصيلات العملاء − كافة المصروفات النقدية والتحويلات
              </p>
            </div>
          </div>
          <div className="sm:text-left bg-white/5 sm:bg-transparent rounded-xl px-3.5 py-2.5 sm:p-0">
            <div className="text-[11px] sm:text-xs text-[#D4B896]">الرصيد المتاح حالياً</div>
            <div className="text-2xl sm:text-3xl font-extrabold tabular-nums text-[#BD956D]">
              {formatMoney(availableCash, state.currency)}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4 pt-4 text-xs">
          <div>
            <div className="text-[11px] text-[#B4B2AA]">رأس مال الشركاء</div>
            <div className="text-sm sm:text-base font-bold tabular-nums mt-0.5">
              +{formatMoney(totalPartnerCapital, state.currency)}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-[#B4B2AA]">تحصيلات المبيعات</div>
            <div className="text-sm sm:text-base font-bold text-emerald-400 tabular-nums mt-0.5">
              +{formatMoney(totalCollections, state.currency)}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-[#B4B2AA]">مصروفات تشغيلية</div>
            <div className="text-sm sm:text-base font-bold text-amber-300 tabular-nums mt-0.5">
              -{formatMoney(operatingExpensesOnly, state.currency)}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-[#B4B2AA]">مشتريات خامات وتشغيل</div>
            <div className="text-sm sm:text-base font-bold text-[#D6D4CE] tabular-nums mt-0.5">
              -{formatMoney(rawMaterialOutflow, state.currency)}
            </div>
          </div>
        </div>
      </div>

      {/* Total Project Valuation / Assets Breakdown Card */}
      <div className="bg-white rounded-2xl border border-[#E5E3DD] p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3.5 border-b border-[#F0EFEA]">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-[#F6EFE7] text-[#A67C52] flex items-center justify-center shrink-0">
              <PieChart className="w-4 h-4" />
            </span>
            <div>
              <h2 className="text-xs sm:text-sm font-bold text-[#1A1A1E]">
                إجمالي قيمة المشروع الآن (صافي الأصول)
              </h2>
              <p className="text-[11px] text-[#6E6C66]">
                الكاش بالخزنة + قيمة مخزون الخامات + قيمة المنتج التام (بالتكلفة) + ديون العملاء
              </p>
            </div>
          </div>

          <div className="sm:text-left bg-[#FBF8F4] border border-[#E6D5C3] rounded-xl px-3.5 py-2">
            <div className="text-[10px] font-semibold text-[#7B5836]">إجمالي الأصول الحالية</div>
            <div className="text-xl sm:text-2xl font-extrabold text-[#1A1A1E] tabular-nums">
              {formatMoney(projectAssets.totalAssets, state.currency)}
            </div>
            {totalPartnerCapital > 0 && (
              <div
                className={`text-[11px] font-bold tabular-nums ${
                  projectAssets.netVsCapital >= 0 ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {projectAssets.netVsCapital >= 0 ? 'فائض عن رأس المال: +' : 'الفرق عن رأس المال: '}
                {formatMoney(projectAssets.netVsCapital, state.currency)}
              </div>
            )}
          </div>
        </div>

        {/* 4 Asset Buckets */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-xl border border-[#EAE8E2] bg-[#FAF9F7] p-3">
            <div className="flex items-center justify-between gap-1 text-[11px] text-[#6E6C66]">
              <span className="font-semibold">كاش بالخزنة</span>
              <Wallet className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            </div>
            <div className="text-sm sm:text-base font-extrabold text-[#1A1A1E] tabular-nums mt-1">
              {formatMoney(availableCash, state.currency)}
            </div>
            <div className="text-[10px] text-emerald-700 font-semibold mt-0.5 tabular-nums">
              {formatNumber(projectAssets.cashPct, 1)}% من الأصول
            </div>
          </div>

          <div className="rounded-xl border border-[#EAE8E2] bg-[#FAF9F7] p-3">
            <div className="flex items-center justify-between gap-1 text-[11px] text-[#6E6C66]">
              <span className="font-semibold">مخزون خامات وكلف</span>
              <Layers className="w-3.5 h-3.5 text-[#A67C52] shrink-0" />
            </div>
            <div className="text-sm sm:text-base font-extrabold text-[#1A1A1E] tabular-nums mt-1">
              {formatMoney(projectAssets.rawMaterialsValue, state.currency)}
            </div>
            <div className="text-[10px] text-[#6E6C66] mt-0.5 tabular-nums">
              {projectAssets.rawItemsInStock} صنف ({formatNumber(projectAssets.rawPct, 1)}%)
            </div>
          </div>

          <div className="rounded-xl border border-[#EAE8E2] bg-[#FAF9F7] p-3">
            <div className="flex items-center justify-between gap-1 text-[11px] text-[#6E6C66]">
              <span className="font-semibold">منتج تام (بالتكلفة)</span>
              <Boxes className="w-3.5 h-3.5 text-[#1A1A1E] shrink-0" />
            </div>
            <div className="text-sm sm:text-base font-extrabold text-[#8E6742] tabular-nums mt-1">
              {formatMoney(projectAssets.finishedGoodsCostValue, state.currency)}
            </div>
            <div className="text-[10px] text-[#6E6C66] mt-0.5 tabular-nums truncate">
              {projectAssets.finishedGoodsPieces} قطعة • بيع:{' '}
              {formatMoney(projectAssets.finishedGoodsRetailValue, state.currency)}
            </div>
          </div>

          <div className="rounded-xl border border-[#EAE8E2] bg-[#FAF9F7] p-3">
            <div className="flex items-center justify-between gap-1 text-[11px] text-[#6E6C66]">
              <span className="font-semibold">ديون عند العملاء</span>
              <Receipt className="w-3.5 h-3.5 text-amber-600 shrink-0" />
            </div>
            <div className="text-sm sm:text-base font-extrabold text-[#1A1A1E] tabular-nums mt-1">
              {formatMoney(projectAssets.customerReceivables, state.currency)}
            </div>
            <div className="text-[10px] text-[#6E6C66] mt-0.5 tabular-nums">
              {projectAssets.openDebtOrdersCount} طلب متبقي ({formatNumber(projectAssets.debtPct, 1)}%)
            </div>
          </div>
        </div>

        {/* Visual Distribution Bar */}
        {projectAssets.totalAssets > 0 && (
          <div className="space-y-1.5">
            <div className="h-2.5 w-full rounded-full bg-[#F0EFEA] overflow-hidden flex">
              {projectAssets.cashPct > 0 && (
                <div
                  className="bg-emerald-600 h-full"
                  style={{ width: `${projectAssets.cashPct}%` }}
                  title={`كاش: ${formatNumber(projectAssets.cashPct, 1)}%`}
                />
              )}
              {projectAssets.rawPct > 0 && (
                <div
                  className="bg-[#A67C52] h-full"
                  style={{ width: `${projectAssets.rawPct}%` }}
                  title={`خامات وكلف: ${formatNumber(projectAssets.rawPct, 1)}%`}
                />
              )}
              {projectAssets.fgPct > 0 && (
                <div
                  className="bg-[#1A1A1E] h-full"
                  style={{ width: `${projectAssets.fgPct}%` }}
                  title={`منتج تام: ${formatNumber(projectAssets.fgPct, 1)}%`}
                />
              )}
              {projectAssets.debtPct > 0 && (
                <div
                  className="bg-amber-500 h-full"
                  style={{ width: `${projectAssets.debtPct}%` }}
                  title={`ديون عملاء: ${formatNumber(projectAssets.debtPct, 1)}%`}
                />
              )}
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px] text-[#6E6C66]">
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-emerald-600" />
                كاش ({formatNumber(projectAssets.cashPct, 0)}%)
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-[#A67C52]" />
                خامات وكلف ({formatNumber(projectAssets.rawPct, 0)}%)
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-[#1A1A1E]" />
                منتج تام ({formatNumber(projectAssets.fgPct, 0)}%)
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-amber-500" />
                ديون عملاء ({formatNumber(projectAssets.debtPct, 0)}%)
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Partner Capital Section */}
      <div className="bg-white rounded-2xl border border-[#E5E3DD] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Landmark className="w-4 h-4 text-[#A67C52] shrink-0" />
            <h2 className="text-xs sm:text-sm font-bold text-[#1A1A1E]">
              رأس مال الشركاء والمساهمات ({formatMoney(totalPartnerCapital, state.currency)})
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setPartnerModalOpen(true)}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 text-xs font-bold bg-[#F6EFE7] hover:bg-[#EDE0D1] text-[#8E6742] px-3 py-2 sm:py-1.5 rounded-xl cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>تسجيل مساهمة / سحب شريك</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {partnerTotals.map(([name, total]) => (
            <div
              key={name}
              className="rounded-xl border border-[#EAE8E2] bg-[#FAF9F7] p-3.5 sm:p-4 flex items-center justify-between"
            >
              <div>
                <div className="text-sm font-bold text-[#1A1A1E]">{name}</div>
                <div className="text-[11px] text-[#6E6C66]">
                  نسبة المساهمة:{' '}
                  {totalPartnerCapital > 0
                    ? formatNumber((total / totalPartnerCapital) * 100, 1)
                    : 0}
                  %
                </div>
              </div>
              <div className="text-base font-extrabold text-[#8E6742] tabular-nums">
                {formatMoney(total, state.currency)}
              </div>
            </div>
          ))}
        </div>

        {state.partnerContributions.length > 0 && (
          <>
            {/* Mobile Partner Contributions Cards */}
            <div className="md:hidden divide-y divide-[#F0EFEA] border-t border-[#F0EFEA] pt-1">
              {state.partnerContributions.map((p) => (
                <div key={p.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-[#1A1A1E]">{p.partnerName}</span>
                      <span className="text-[11px] text-[#6E6C66] tabular-nums">
                        {p.contributionDate}
                      </span>
                    </div>
                    {p.notes && (
                      <div className="text-[11px] text-[#6E6C66] truncate mt-0.5">{p.notes}</div>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-xs font-bold tabular-nums text-[#8E6742]">
                      {formatMoney(p.amount, state.currency)}
                    </span>
                    {userRole === 'admin' && (
                      <button
                        type="button"
                        onClick={() => deletePartnerContribution(p.id)}
                        aria-label="حذف"
                        className="p-1 text-[#9C9990] hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop Partner Contributions Table */}
            <div className="hidden md:block overflow-x-auto pt-2">
              <table className="w-full text-xs text-right">
                <thead className="text-[#6E6C66] border-b border-[#E5E3DD]">
                  <tr>
                    <th className="py-2 px-3">الشريك</th>
                    <th className="py-2 px-3">التاريخ</th>
                    <th className="py-2 px-3">المبلغ</th>
                    <th className="py-2 px-3">ملاحظات</th>
                    {userRole === 'admin' && <th className="py-2 px-3">حذف</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F0EFEA]">
                  {state.partnerContributions.map((p) => (
                    <tr key={p.id}>
                      <td className="py-2 px-3 font-bold">{p.partnerName}</td>
                      <td className="py-2 px-3 text-[#6E6C66] tabular-nums">
                        {p.contributionDate}
                      </td>
                      <td className="py-2 px-3 font-bold tabular-nums">
                        {formatMoney(p.amount, state.currency)}
                      </td>
                      <td className="py-2 px-3 text-[#6E6C66]">{p.notes || '—'}</td>
                      {userRole === 'admin' && (
                        <td className="py-2 px-3">
                          <button
                            type="button"
                            onClick={() => deletePartnerContribution(p.id)}
                            className="text-[#9C9990] hover:text-red-600 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Expenses Ledger */}
      <div className="bg-white rounded-2xl border border-[#E5E3DD] overflow-hidden">
        <div className="p-4 border-b border-[#E5E3DD] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Banknote className="w-4 h-4 text-[#A67C52] shrink-0" />
            <h2 className="text-xs sm:text-sm font-bold text-[#1A1A1E]">
              سجل المصروفات ({filteredExpenses.length} حركة • الإجمالي{' '}
              {formatMoney(
                filteredExpenses.reduce((s, e) => s + e.amount, 0),
                state.currency
              )}
              )
            </h2>
          </div>

          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
            <select
              value={monthFilter}
              onChange={(e) => setMonthFilter(e.target.value)}
              className="rounded-lg border border-[#E5E3DD] bg-[#FAF9F7] px-2.5 py-2 sm:py-1.5 text-xs"
            >
              <option value="all">كل الشهور</option>
              {availableMonths.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="rounded-lg border border-[#E5E3DD] bg-[#FAF9F7] px-2.5 py-2 sm:py-1.5 text-xs"
            >
              <option value="all">كل الفئات</option>
              {getLookupLabels(state.lookups, 'expense_categories').map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setExpModalOpen(true)}
              className="col-span-2 sm:col-span-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#A67C52] hover:bg-[#8E6742] text-white text-xs font-bold px-3.5 py-2 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>تسجيل مصروف جديد</span>
            </button>
          </div>
        </div>

        {/* Mobile Expenses Cards */}
        <div className="md:hidden divide-y divide-[#F0EFEA]">
          {filteredExpenses.map((e) => (
            <div key={e.id} className="p-4 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-bold text-sm text-[#1A1A1E]">{e.title}</div>
                  <div className="text-[11px] text-[#6E6C66] flex items-center flex-wrap gap-1.5 mt-0.5">
                    <span className="tabular-nums">{e.expenseDate}</span>
                    <span>•</span>
                    <span className="px-2 py-0.5 rounded-full bg-[#F3F2EE] text-[#1A1A1E] font-semibold">
                      {e.category}
                    </span>
                    <span>•</span>
                    <span>{e.paymentMethod}</span>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="text-sm font-extrabold tabular-nums text-[#1A1A1E]">
                    {formatMoney(e.amount, state.currency)}
                  </span>
                  {userRole === 'admin' && (
                    <button
                      type="button"
                      onClick={() => deleteExpense(e.id)}
                      aria-label="حذف"
                      className="p-1 text-[#9C9990] hover:text-red-600 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
              <div className="text-[11px]">
                {e.isRawMaterialPurchase ? (
                  <span className="text-[#8E6742] font-semibold">
                    خامات / تصنيع (لا يُكرر في P&L)
                  </span>
                ) : (
                  <span className="text-[#6E6C66]">مصروف تشغيلي (يُخصم في P&L)</span>
                )}
              </div>
            </div>
          ))}
          {filteredExpenses.length === 0 && (
            <div className="py-10 text-center text-xs text-[#6E6C66]">
              لا توجد مصروفات مطابقة للتصفية.
            </div>
          )}
        </div>

        {/* Desktop Expenses Table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-sm text-right">
            <thead className="bg-[#FAF9F7] text-[#6E6C66] text-xs border-b border-[#E5E3DD]">
              <tr>
                <th className="py-3 px-4">التاريخ</th>
                <th className="py-3 px-4">بيان المصروف</th>
                <th className="py-3 px-4">الفئة</th>
                <th className="py-3 px-4">التصنيف المحاسبي</th>
                <th className="py-3 px-4">طريقة الدفع</th>
                <th className="py-3 px-4">المبلغ</th>
                {userRole === 'admin' && <th className="py-3 px-4">حذف</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F0EFEA]">
              {filteredExpenses.map((e) => (
                <tr key={e.id} className="hover:bg-[#FAF9F7]">
                  <td className="py-3 px-4 text-xs text-[#6E6C66] tabular-nums">
                    {e.expenseDate}
                  </td>
                  <td className="py-3 px-4 font-semibold text-[#1A1A1E]">{e.title}</td>
                  <td className="py-3 px-4">
                    <span className="inline-flex px-2 py-0.5 rounded-full text-xs bg-[#F3F2EE] text-[#1A1A1E]">
                      {e.category}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-xs">
                    {e.isRawMaterialPurchase ? (
                      <span className="text-[#8E6742] font-semibold">
                        خامات / تصنيع (لا يُكرر في P&L)
                      </span>
                    ) : (
                      <span className="text-[#1A1A1E]">مصروف تشغيلي (يُخصم في P&L)</span>
                    )}
                  </td>
                  <td className="py-3 px-4 text-xs text-[#6E6C66]">{e.paymentMethod}</td>
                  <td className="py-3 px-4 font-bold tabular-nums">
                    {formatMoney(e.amount, state.currency)}
                  </td>
                  {userRole === 'admin' && (
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => deleteExpense(e.id)}
                        className="p-1 text-[#9C9990] hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  )}
                </tr>
              ))}
              {filteredExpenses.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-xs text-[#6E6C66]">
                    لا توجد مصروفات مطابقة للتصفية.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add Expense Modal */}
      <Modal
        open={expModalOpen}
        onClose={() => setExpModalOpen(false)}
        title="تسجيل مصروف جديد"
        subtitle="فصل مشتريات الخامات عن المصروفات التشغيلية يمنع الازدواج في تقرير الأرباح والخسائر"
      >
        <form onSubmit={handleSaveExpense} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold mb-1">بيان المصروف *</label>
              <input
                type="text"
                required
                value={expTitle}
                onChange={(e) => setExpTitle(e.target.value)}
                placeholder="مثال: إعلانات انستجرام / شنط البراند / مرتب"
                className="w-full rounded-xl border border-[#E5E3DD] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">التاريخ</label>
              <input
                type="date"
                value={expDate}
                onChange={(e) => setExpDate(e.target.value)}
                className="w-full rounded-xl border border-[#E5E3DD] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">المبلغ *</label>
              <input
                type="number"
                min="1"
                step="0.01"
                required
                value={expAmount || ''}
                onChange={(e) => setExpAmount(Number(e.target.value))}
                className="w-full rounded-xl border border-[#E5E3DD] px-3 py-2 text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">الفئة</label>
              <select
                value={expCategory}
                onChange={(e) => {
                  setExpCategory(e.target.value);
                  if (e.target.value === 'خامات') setExpIsRaw(true);
                }}
                className="w-full rounded-xl border border-[#E5E3DD] bg-white px-3 py-2 text-sm"
              >
                {getLookupLabels(state.lookups, 'expense_categories').map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">طريقة الدفع</label>
              <select
                value={expMethod}
                onChange={(e) => setExpMethod(e.target.value)}
                className="w-full rounded-xl border border-[#E5E3DD] bg-white px-3 py-2 text-sm"
              >
                {getLookupLabels(state.lookups, 'payment_methods').map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer bg-[#FAF9F7] p-3 rounded-xl border border-[#E5E3DD]">
            <input
              type="checkbox"
              checked={expIsRaw}
              onChange={(e) => setExpIsRaw(e.target.checked)}
              className="accent-[#A67C52]"
            />
            <span>هذا البند شراء خامات / تشغيل تصنيع (يُخصم من الخزنة فقط ولا يُكرر كمصروف تشغيلي في P&L)</span>
          </label>

          {expAmount > 0 && expAmount > availableCash && (
            <div className="flex items-start gap-2 rounded-xl bg-amber-50 border border-amber-200 px-3 py-2.5 text-xs text-amber-900 font-semibold">
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" />
              <span>
                تنبيه سيولة: مبلغ المصروف ({formatMoney(expAmount, state.currency)}) أكبر من
                الرصيد المتاح حالياً بالخزنة ({formatMoney(availableCash, state.currency)}). سيصبح
                رصيد الخزنة بعد الحفظ{' '}
                <strong className="tabular-nums text-red-700" dir="ltr">
                  {formatMoney(availableCash - expAmount, state.currency)}
                </strong>
                . يمكنك المتابعة إذا كان الصرف من عهدة أو تمويل شخصي.
              </span>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-[#E5E3DD]">
            <button
              type="submit"
              className="px-5 py-2 rounded-xl bg-[#1A1A1E] text-white text-xs font-bold cursor-pointer"
            >
              حفظ المصروف
            </button>
          </div>
        </form>
      </Modal>

      {/* Add Partner Contribution Modal */}
      <Modal
        open={partnerModalOpen}
        onClose={() => setPartnerModalOpen(false)}
        title="تسجيل مساهمة رأس مال / سحب شريك"
      >
        <form onSubmit={handleSavePartner} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">اسم الشريك *</label>
              <input
                type="text"
                required
                value={partnerName}
                onChange={(e) => setPartnerName(e.target.value)}
                placeholder="رنا / ريهام / سلمي"
                className="w-full rounded-xl border border-[#E5E3DD] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">التاريخ</label>
              <input
                type="date"
                value={partnerDate}
                onChange={(e) => setPartnerDate(e.target.value)}
                className="w-full rounded-xl border border-[#E5E3DD] px-3 py-2 text-sm"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold mb-1">
                المبلغ (موجب للإيداع، سالب للمسحوبات) *
              </label>
              <input
                type="number"
                step="0.01"
                required
                value={partnerAmount || ''}
                onChange={(e) => setPartnerAmount(Number(e.target.value))}
                className="w-full rounded-xl border border-[#E5E3DD] px-3 py-2 text-sm tabular-nums"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold mb-1">ملاحظات</label>
              <input
                type="text"
                value={partnerNotes}
                onChange={(e) => setPartnerNotes(e.target.value)}
                className="w-full rounded-xl border border-[#E5E3DD] px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div className="flex justify-end pt-2 border-t border-[#E5E3DD]">
            <button
              type="submit"
              className="px-5 py-2 rounded-xl bg-[#A67C52] text-white text-xs font-bold cursor-pointer"
            >
              حفظ الحركة
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
