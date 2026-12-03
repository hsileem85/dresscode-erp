import React, { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Database,
  Download,
  FileJson,
  FileSpreadsheet,
  History,
  MailCheck,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  User as UserIcon,
  UserCheck,
  UserCog,
  UserPlus,
  UserX,
  X,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { useConfirm } from '../common/ConfirmDialog';
import { useERP } from '../../context/ERPContext';
import { erpDb, formatDisplayIdentifier, resolveAuthIdentifier } from '../../lib/supabase';
import { formatCairoDateTime, getCairoDateOffsetISO } from '../../utils/cairoTime';
import type {
  AuditAction,
  AuditLogEntry,
  AuditLogStats,
  UserRole,
  UserRoleRecord,
} from '../../types/erp';
import { formatNumber } from '../../utils/calculations';

const ENTITY_OPTIONS: { value: string; label: string }[] = [
  { value: '', label: 'كل الأقسام والجداول' },
  { value: 'sales_orders', label: 'أوامر البيع' },
  { value: 'purchase_orders', label: 'أوامر الشراء' },
  { value: 'production_orders', label: 'أوامر التصنيع' },
  { value: 'production_workshop_logs', label: 'حركات ودفعات الورش' },
  { value: 'expenses', label: 'المصروفات' },
  { value: 'partner_contributions', label: 'مساهمات الشركاء' },
  { value: 'reconciliation_sessions', label: 'الجرد والتسوية (خزنة ومخزون)' },
  { value: 'financial_transactions', label: 'الحركات المالية' },
  { value: 'fabrics', label: 'الأقمشة' },
  { value: 'trims', label: 'الكلف والمستلزمات' },
  { value: 'models', label: 'الموديلات (BOM)' },
  { value: 'model_variants', label: 'المقاسات والمنتج التام' },
  { value: 'outsourced_operations', label: 'التشغيل الخارجي' },
  { value: 'customers', label: 'العملاء' },
  { value: 'suppliers', label: 'الموردين' },
  { value: 'workshops', label: 'الورش' },
  { value: 'overhead_items', label: 'المصاريف غير المباشرة' },
  { value: 'app_settings', label: 'إعدادات النظام' },
];

const FIELD_LABELS: Record<string, string> = {
  status: 'الحالة',
  fulfillment_status: 'حالة التسليم',
  payment_status: 'حالة الدفع',
  total_amount: 'الإجمالي',
  paid_amount: 'المبلغ المدفوع',
  remaining_debt: 'المتبقي',
  discount_amount: 'الخصم',
  shipping_fee: 'الشحن',
  shipping_cost: 'مصاريف الشحن',
  stock_qty: 'الرصيد بالمخزن',
  finished_goods_qty: 'مخزون المنتج التام',
  price_per_unit: 'سعر الوحدة (WAC)',
  pack_price: 'سعر العبوة',
  units_per_pack: 'عدد الوحدات بالعبوة',
  target_margin_pct: 'نسبة الإضافة (Markup %)',
  actual_retail_price: 'سعر البيع الفعلي',
  retail_price: 'سعر البيع',
  unit_cogs: 'تكلفة القطعة (COGS)',
  planned_qty: 'الكمية المخططة',
  completed_qty: 'الكمية المكتملة',
  agreed_labor_total: 'إجمالي أجر الورشة',
  paid_to_workshop: 'المدفوع للورشة',
  balance_payable: 'الرصيد المستحق',
  amount: 'المبلغ',
  name: 'الاسم',
  supplier_name: 'المورد',
  customer_name: 'العميل',
  workshop_name: 'الورشة',
  po_number: 'رقم أمر الشراء',
  order_number: 'رقم الطلب',
  batch_number: 'رقم التشغيلة',
  reconciliation_number: 'رقم محضر الجرد',
  system_value: 'القيمة الدفترية',
  actual_value: 'القيمة الفعلية',
  variance_value: 'فرق الجرد',
  sku: 'كود الموديل',
  variant_sku: 'كود الصنف',
  category: 'التصنيف',
  supply_group: 'قسم المستلزمات',
  notes: 'ملاحظات',
  received_at: 'تاريخ الاستلام',
  labor_cost: 'تكلفة التشغيل',
  currency: 'العملة',
};

const ACTION_META: Record<AuditAction, { label: string; badgeClass: string }> = {
  INSERT: { label: 'إضافة', badgeClass: 'bg-emerald-50 text-emerald-700 border border-emerald-200' },
  UPDATE: { label: 'تعديل', badgeClass: 'bg-amber-50 text-amber-800 border border-amber-200' },
  DELETE: { label: 'حذف', badgeClass: 'bg-red-50 text-red-700 border border-red-200' },
};

function formatDateTime(iso: string): string {
  return formatCairoDateTime(iso, { style: 'full', includeSeconds: true });
}

function formatCellValue(v: unknown): string {
  if (v === null || v === undefined) return '—';
  if (typeof v === 'boolean') return v ? 'نعم' : 'لا';
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

function isDiffEntry(val: unknown): val is { old: unknown; new: unknown } {
  return (
    typeof val === 'object' &&
    val !== null &&
    'old' in (val as Record<string, unknown>) &&
    'new' in (val as Record<string, unknown>)
  );
}

function toIsoDateOffset(daysAgo: number): string {
  return getCairoDateOffsetISO(daysAgo);
}

const PAGE_SIZE = 50;

export const AuditTrailView: React.FC = () => {
  const { cloudConnected, userRole, user, refreshPendingApprovalsCount } = useERP();
  const confirmAction = useConfirm();

  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [detailMatchedIds, setDetailMatchedIds] = useState<Set<number>>(() => new Set());
  const [stats, setStats] = useState<AuditLogStats | null>(null);
  const [actors, setActors] = useState<{ email: string; name: string }[]>([]);
  const [missingMigration, setMissingMigration] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

  // User Role Management (Admin Only)
  const [roles, setRoles] = useState<UserRoleRecord[]>([]);
  const [rolesMissingTable, setRolesMissingTable] = useState(false);
  const [roleEmail, setRoleEmail] = useState('');
  const [roleDisplayName, setRoleDisplayName] = useState('');
  const [roleValue, setRoleValue] = useState<UserRole>('staff');
  const [roleSaving, setRoleSaving] = useState(false);

  // Smart Search & Rich Filters
  const [monthFilter, setMonthFilter] = useState('');
  const [tableFilter, setTableFilter] = useState('');
  const [actionFilter, setActionFilter] = useState<AuditAction | ''>('');
  const [actorFilter, setActorFilter] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [fieldFocus, setFieldFocus] = useState<'' | 'stock' | 'money'>('');
  const [searchFilter, setSearchFilter] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(0);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [busyMonth, setBusyMonth] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchFilter);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchFilter]);

  const loadData = useCallback(async () => {
    if (!cloudConnected) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const [logsRes, statsRes, rolesRes, actorsRes] = await Promise.all([
        erpDb.fetchAuditLogs({
          month: monthFilter || undefined,
          tableName: tableFilter || undefined,
          action: actionFilter || undefined,
          actorEmail: actorFilter || undefined,
          dateFrom: dateFrom || undefined,
          dateTo: dateTo || undefined,
          fieldFocus: fieldFocus || undefined,
          fieldLabels: FIELD_LABELS,
          search: debouncedSearch || undefined,
          limit: PAGE_SIZE,
          offset: page * PAGE_SIZE,
        }),
        erpDb.getAuditLogStats(),
        userRole === 'admin'
          ? erpDb.fetchUserRoles()
          : Promise.resolve({ rows: [] as UserRoleRecord[], missingTable: false }),
        erpDb.fetchAuditActors(),
      ]);

      if (logsRes.missingMigration || statsRes.missingMigration) {
        setMissingMigration(true);
        setLogs([]);
        setDetailMatchedIds(new Set());
        setStats(null);
        setTotalCount(0);
      } else {
        setMissingMigration(false);
        setLogs(logsRes.rows);
        setDetailMatchedIds(new Set(logsRes.detailMatchedIds));
        setTotalCount(logsRes.totalCount);
        setStats(statsRes.stats);
        setActors(actorsRes);
      }

      setRolesMissingTable(rolesRes.missingTable);
      setRoles(rolesRes.rows);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذّر تحميل سجل التدقيق');
    } finally {
      setLoading(false);
    }
  }, [
    cloudConnected,
    userRole,
    monthFilter,
    tableFilter,
    actionFilter,
    actorFilter,
    dateFrom,
    dateTo,
    fieldFocus,
    debouncedSearch,
    page,
  ]);

  useEffect(() => {
    let active = true;
    const run = async () => {
      if (!active) return;
      await loadData();
    };
    void run();
    return () => {
      active = false;
    };
  }, [loadData]);

  const hasAnyFilter = Boolean(
    searchFilter.trim() ||
      monthFilter ||
      tableFilter ||
      actionFilter ||
      actorFilter ||
      dateFrom ||
      dateTo ||
      fieldFocus
  );

  const clearAllFilters = () => {
    setSearchFilter('');
    setDebouncedSearch('');
    setMonthFilter('');
    setTableFilter('');
    setActionFilter('');
    setActorFilter('');
    setDateFrom('');
    setDateTo('');
    setFieldFocus('');
    setPage(0);
  };

  const handleSaveRole = async (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedEmail = resolveAuthIdentifier(roleEmail);
    const displayId = formatDisplayIdentifier(resolvedEmail);
    if (!resolvedEmail) return;
    if (
      user?.email &&
      resolvedEmail === user.email.trim().toLowerCase() &&
      roleValue === 'staff'
    ) {
      const ok = await confirmAction({
        title: 'تأكيد تغيير صلاحية حسابك الحالي',
        message:
          'أنت على وشك تحويل حسابك الحالي إلى «مدخل بيانات (Staff)»، مما سيخفي لوحة إدارة الصلاحيات وأزرار الحذف النهائي عنك. هل تريد المتابعة؟',
        confirmLabel: 'نعم، تغيير الصلاحية',
        tone: 'warning',
      });
      if (!ok) return;
    }
    setRoleSaving(true);
    setErrorMsg(null);
    try {
      await erpDb.upsertUserRole(resolvedEmail, roleValue, roleDisplayName);
      setRoleEmail('');
      setRoleDisplayName('');
      setRoleValue('staff');
      setFeedbackMsg(
        `تم حفظ واعتماد صلاحية ${displayId} كـ «${roleValue === 'admin' ? 'مدير (Admin)' : 'مدخل بيانات (Staff)'}».`
      );
      await Promise.all([loadData(), refreshPendingApprovalsCount()]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذّر حفظ الصلاحية');
    } finally {
      setRoleSaving(false);
    }
  };

  const handleApproveUser = async (record: UserRoleRecord, targetRole: UserRole) => {
    const displayId = formatDisplayIdentifier(record.email);
    setRoleSaving(true);
    setErrorMsg(null);
    try {
      await erpDb.approveUserAccount(record.email, targetRole, record.displayName || '');
      setFeedbackMsg(
        `تم اعتماد وتفعيل حساب ${record.displayName || displayId} (${displayId}) بصلاحية «${
          targetRole === 'admin' ? 'مدير (Admin)' : 'مدخل بيانات (Staff)'
        }» بنجاح ✓`
      );
      await Promise.all([loadData(), refreshPendingApprovalsCount()]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذّر اعتماد الحساب');
    } finally {
      setRoleSaving(false);
    }
  };

  const handleRejectUser = async (record: UserRoleRecord) => {
    const displayId = formatDisplayIdentifier(record.email);
    const isPending = record.approvalStatus === 'pending';
    const ok = await confirmAction({
      title: isPending ? 'تأكيد رفض طلب التسجيل' : 'تأكيد إيقاف تفعيل الحساب',
      message: isPending
        ? `هل تريد رفض طلب التسجيل للمستخدم «${record.displayName || displayId}» (${displayId})؟`
        : `هل تريد إيقاف تفعيل حساب «${record.displayName || displayId}» (${displayId})؟`,
      detail:
        'لن يتمكن المستخدم من الدخول إلى النظام أو عرض أي بيانات حتى يعيد مدير النظام اعتماده لاحقاً.',
      confirmLabel: isPending ? 'نعم، رفض الطلب' : 'نعم، إيقاف الحساب',
      tone: 'danger',
    });
    if (!ok) return;
    setRoleSaving(true);
    setErrorMsg(null);
    try {
      await erpDb.rejectUserAccount(record.email);
      setFeedbackMsg(
        isPending
          ? `تم رفض طلب التسجيل للحساب ${displayId}.`
          : `تم إيقاف تفعيل الحساب ${displayId} وإنهاء جلساته النشطة.`
      );
      await Promise.all([loadData(), refreshPendingApprovalsCount()]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذّر رفض الحساب');
    } finally {
      setRoleSaving(false);
    }
  };

  const handleDeleteRole = async (email: string) => {
    const displayId = formatDisplayIdentifier(email);
    const ok = await confirmAction({
      title: 'إزالة قيد الصلاحية',
      message: `هل تريد إزالة قيد الصلاحية للمستخدم (${displayId})؟ سيعود المستخدم غير المدرج إلى حالة انتظار الموافقة.`,
      confirmLabel: 'نعم، إزالة',
      tone: 'warning',
    });
    if (!ok) return;
    setRoleSaving(true);
    setErrorMsg(null);
    try {
      await erpDb.deleteUserRole(email);
      setFeedbackMsg(`تمت إزالة سجل الصلاحية للمستخدم ${displayId}.`);
      await Promise.all([loadData(), refreshPendingApprovalsCount()]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذّر إزالة الصلاحية');
    } finally {
      setRoleSaving(false);
    }
  };

  const handleExportMonthExcel = async (month: string) => {
    setBusyMonth(month);
    setErrorMsg(null);
    try {
      const rows = await erpDb.fetchAllAuditLogsForMonth(month);
      if (rows.length === 0) {
        setFeedbackMsg(`لا توجد سجلات لتصديرها لشهر ${month}.`);
        return;
      }
      const ws = XLSX.utils.json_to_sheet(
        rows.map((r) => ({
          'رقم السجل': r.id,
          'التوقيت': formatDateTime(r.occurredAt),
          'الشهر': r.logMonth,
          'المستخدم': r.actorName,
          'البريد الإلكتروني': r.actorEmail,
          'العملية': ACTION_META[r.action]?.label || r.action,
          'القسم': r.entityLabel,
          'الجدول': r.tableName,
          'الملخص': r.recordSummary,
          'التغييرات (JSON)': r.changedFields ? JSON.stringify(r.changedFields) : '',
        }))
      );
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, `Audit_${month}`);
      XLSX.writeFile(wb, `DressCode_Audit_Archive_${month}.xlsx`);
      setFeedbackMsg(`تم تصدير ${rows.length} سجل لشهر ${month} إلى ملف Excel بنجاح.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'فشل تصدير ملف Excel');
    } finally {
      setBusyMonth(null);
    }
  };

  const handleExportMonthJson = async (month: string) => {
    setBusyMonth(month);
    setErrorMsg(null);
    try {
      const rows = await erpDb.fetchAllAuditLogsForMonth(month);
      if (rows.length === 0) {
        setFeedbackMsg(`لا توجد سجلات لتصديرها لشهر ${month}.`);
        return;
      }
      const payload = JSON.stringify(
        {
          exportedAt: new Date().toISOString(),
          month,
          rowCount: rows.length,
          rows,
        },
        null,
        2
      );
      const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `DressCode_Audit_Archive_${month}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setFeedbackMsg(`تم تحميل أرشيف JSON لشهر ${month} (${rows.length} سجل).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'فشل تصدير ملف JSON');
    } finally {
      setBusyMonth(null);
    }
  };

  const handlePurgeMonth = async (month: string, rowCount: number) => {
    const ok = await confirmAction({
      title: `تأكيد تفريغ سجل شهر ${month}`,
      message: `هل قمت بتصدير أرشيف شهر ${month} (${rowCount} سجل) وترغب في حذفه من قاعدة البيانات لتوفير المساحة؟`,
      detail:
        'يُفضّل الضغط على «تصدير Excel» أو «تصدير JSON» أولاً قبل التفريغ. هذه العملية تحذف سجلات التدقيق لهذا الشهر فقط ولا تؤثر على الفواتير أو المخزون أو الحسابات.',
      confirmLabel: `نعم، تفريغ شهر ${month}`,
      tone: 'warning',
    });
    if (!ok) return;

    setBusyMonth(month);
    setErrorMsg(null);
    try {
      const deleted = await erpDb.purgeAuditLogsForMonth(month);
      setFeedbackMsg(`تم تفريغ ${deleted} سجل من شهر ${month} وتوفير المساحة بقاعدة البيانات.`);
      if (monthFilter === month) setMonthFilter('');
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'فشل تفريغ سجلات الشهر');
    } finally {
      setBusyMonth(null);
    }
  };

  const dbUsagePct = stats ? Math.min(100, (stats.dbTotalMb / Math.max(stats.dbLimitMb, 1)) * 100) : 0;
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));

  if (!cloudConnected) {
    return (
      <div className="bg-white rounded-2xl border border-[#E5E3DD] p-8 text-center space-y-3">
        <ShieldCheck className="w-10 h-10 text-[#A67C52] mx-auto" />
        <h2 className="text-base font-bold text-[#1A1A1E]">
          سجل التدقيق متاح عند الاتصال بالسحابة (PostgreSQL / Supabase)
        </h2>
        <p className="text-xs text-[#6E6C66] max-w-md mx-auto leading-relaxed">
          يعمل سجل التدقيق تلقائياً عبر مشغّلات قاعدة البيانات (PostgreSQL Triggers) لتسجيل اسم
          المستخدم المسجل والتوقيت الدقيق لكل عملية إضافة أو تعديل أو حذف. سجّل الدخول بحساب
          DressCode ERP لتفعيل المتابعة والأرشفة الشهرية.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Missing Migration 018 Banner */}
      {missingMigration && (
        <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 sm:p-5 space-y-2">
          <div className="flex items-center gap-2 text-sm font-bold text-amber-900">
            <Database className="w-4 h-4 text-amber-700 shrink-0" />
            <span>مطلوب تشغيل ملف تفعيل سجل التدقيق والأرشفة في Supabase</span>
          </div>
          <p className="text-xs text-amber-900/90 leading-relaxed">
            لتفعيل التسجيل التلقائي لجميع العمليات (من قام بالإضافة/التعديل/الحذف ومتى وما الذي
            تغيّر) ومراقبة مساحة الـ 500 MB والأرشفة الشهرية، نفّذ ملف التحديث{' '}
            <code className="font-mono bg-amber-100 px-1.5 py-0.5 rounded font-bold">
              supabase/migrations/018_audit_trail_and_archiving.sql
            </code>{' '}
            مرة واحدة في <strong>Supabase SQL Editor</strong> ثم اضغط «تحديث».
          </p>
          <button
            type="button"
            onClick={() => void loadData()}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#1A1A1E] text-white text-xs font-bold cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>إعادة الفحص الآن</span>
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-2.5 text-xs font-semibold text-red-800">
          {errorMsg}
        </div>
      )}

      {feedbackMsg && (
        <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-2.5 text-xs font-semibold text-emerald-800 flex items-center justify-between gap-2">
          <span>{feedbackMsg}</span>
          <button
            type="button"
            onClick={() => setFeedbackMsg(null)}
            className="text-emerald-700 underline text-[11px] cursor-pointer"
          >
            إغلاق
          </button>
        </div>
      )}

      {/* Storage Monitor (500 MB Limit) + Monthly Archive Controls */}
      {stats && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* DB Storage Gauge */}
          <div className="lg:col-span-5 bg-white rounded-2xl border border-[#E5E3DD] p-4 sm:p-5 space-y-3.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Database className="w-4 h-4 text-[#A67C52]" />
                <h2 className="text-sm font-bold text-[#1A1A1E]">
                  مساحة قاعدة البيانات (حد 500 MB)
                </h2>
              </div>
              <span
                className={`text-xs font-extrabold tabular-nums px-2 py-0.5 rounded-full ${
                  dbUsagePct >= 80
                    ? 'bg-red-100 text-red-700'
                    : dbUsagePct >= 60
                      ? 'bg-amber-100 text-amber-800'
                      : 'bg-emerald-50 text-emerald-700'
                }`}
              >
                {formatNumber(dbUsagePct, 1)}% مستخدم
              </span>
            </div>

            <div className="w-full h-3 rounded-full bg-[#F0EFEA] overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${
                  dbUsagePct >= 80
                    ? 'bg-red-600'
                    : dbUsagePct >= 60
                      ? 'bg-amber-500'
                      : 'bg-[#3D6B59]'
                }`}
                style={{ width: `${Math.max(2, dbUsagePct)}%` }}
              />
            </div>

            <div className="grid grid-cols-3 gap-2 pt-1 text-center">
              <div className="rounded-xl bg-[#FAF9F7] border border-[#EAE8E2] p-2.5">
                <div className="text-[10px] text-[#6E6C66]">حجم القاعدة الكلي</div>
                <div className="text-sm font-extrabold text-[#1A1A1E] tabular-nums mt-0.5">
                  {stats.dbTotalMb} MB
                </div>
              </div>
              <div className="rounded-xl bg-[#FAF9F7] border border-[#EAE8E2] p-2.5">
                <div className="text-[10px] text-[#6E6C66]">حجم سجل التدقيق</div>
                <div className="text-sm font-extrabold text-[#8E6742] tabular-nums mt-0.5">
                  {stats.auditTableMb} MB
                </div>
              </div>
              <div className="rounded-xl bg-[#FAF9F7] border border-[#EAE8E2] p-2.5">
                <div className="text-[10px] text-[#6E6C66]">إجمالي السجلات</div>
                <div className="text-sm font-extrabold text-[#1A1A1E] tabular-nums mt-0.5">
                  {formatNumber(stats.totalRows, 0)}
                </div>
              </div>
            </div>

            <p className="text-[11px] text-[#6E6C66] leading-relaxed">
              يتم حفظ الفروقات المتغيرة فقط (Diff-Only) لتقليل المساحة، مع أرشفة شهرية آلية في
              مستودع <code className="font-mono text-[#1A1A1E]">dresscode-erp-backups</code> أول
              كل شهر وتفريغ السجل المؤرشف للحفاظ على المساحة أقل من 500 MB.
            </p>
          </div>

          {/* Monthly Archive Table */}
          <div className="lg:col-span-7 bg-white rounded-2xl border border-[#E5E3DD] p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Archive className="w-4 h-4 text-[#A67C52]" />
                <h2 className="text-sm font-bold text-[#1A1A1E]">
                  الأرشفة الشهرية وتفريغ السجلات القديمة
                </h2>
              </div>
              <span className="text-[11px] text-[#6E6C66]">
                {stats.months.length} شهر متاح بالقاعدة
              </span>
            </div>

            {stats.months.length > 0 ? (
              <div className="overflow-x-auto max-h-52 overflow-y-auto rounded-xl border border-[#EAE8E2]">
                <table className="w-full text-xs text-right">
                  <thead className="bg-[#FAF9F7] text-[#6E6C66] border-b border-[#E5E3DD] sticky top-0">
                    <tr>
                      <th className="py-2 px-3">الشهر</th>
                      <th className="py-2 px-3 text-center">عدد الحركات</th>
                      <th className="py-2 px-3">إجراءات الأرشفة والتفريغ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F0EFEA]">
                    {stats.months.map((m) => {
                      const isBusy = busyMonth === m.month;
                      return (
                        <tr key={m.month} className="hover:bg-[#FAF9F7]">
                          <td className="py-2 px-3 font-mono font-bold text-[#1A1A1E]">
                            {m.month}
                          </td>
                          <td className="py-2 px-3 text-center font-bold tabular-nums">
                            {formatNumber(m.rowCount, 0)}
                          </td>
                          <td className="py-2 px-3">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleExportMonthExcel(m.month)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#F6EFE7] hover:bg-[#EDE0D1] text-[#8E6742] text-[11px] font-bold cursor-pointer disabled:opacity-50"
                              >
                                <FileSpreadsheet className="w-3 h-3" />
                                <span>Excel</span>
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleExportMonthJson(m.month)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#F3F2EE] hover:bg-[#E5E3DD] text-[#1A1A1E] text-[11px] font-bold cursor-pointer disabled:opacity-50"
                              >
                                <FileJson className="w-3 h-3" />
                                <span>JSON</span>
                              </button>
                              {userRole === 'admin' && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handlePurgeMonth(m.month, m.rowCount)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 text-[11px] font-bold cursor-pointer disabled:opacity-50"
                                >
                                  <Trash2 className="w-3 h-3" />
                                  <span>تفريغ الشهر</span>
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="rounded-xl bg-[#FAF9F7] border border-[#EAE8E2] p-6 text-center text-xs text-[#6E6C66]">
                لا توجد سجلات تدقيق مسجلة بعد — ستظهر هنا تلقائياً مع أول عملية إضافة أو تعديل أو
                حذف.
              </div>
            )}
          </div>
        </div>
      )}

      {/* User Role & Signup Approvals Management Panel (Admin Only) */}
      {userRole === 'admin' && (() => {
        const pendingRequests = roles.filter((r) => r.approvalStatus === 'pending');
        const managedUsers = roles.filter((r) => r.approvalStatus !== 'pending');
        return (
          <div className="bg-white rounded-2xl border border-[#E5E3DD] p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#F0EFEA]">
              <div className="flex items-center gap-2">
                <span className="w-8 h-8 rounded-xl bg-[#F6EFE7] text-[#A67C52] flex items-center justify-center shrink-0">
                  <UserCog className="w-4 h-4" />
                </span>
                <div>
                  <h2 className="text-sm font-bold text-[#1A1A1E]">
                    طلبات التسجيل الجديدة وإدارة صلاحيات المستخدمين
                  </h2>
                  <p className="text-[11px] text-[#6E6C66]">
                    أي عضو جديد يسجّل في النظام يظل معلّقاً حتى موافقة الأدمن مع إرسال إشعار بريدي
                    للإدارة. حساب «مدخل البيانات (Staff)» يُخفى عنه الحذف النهائي وتفريغ السجلات.
                  </p>
                </div>
              </div>
              {pendingRequests.length > 0 ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-amber-900 bg-amber-100 border border-amber-300 px-3 py-1 rounded-full">
                  <Clock className="w-3.5 h-3.5 text-amber-700" />
                  <span>{pendingRequests.length} طلب بانتظار موافقتك</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-full">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                  <span>لا توجد طلبات تسجيل معلّقة حالياً</span>
                </span>
              )}
            </div>

            {rolesMissingTable ? (
              <div className="rounded-xl bg-amber-50 border border-amber-200 p-3.5 text-xs text-amber-900 leading-relaxed">
                لتفعيل نظام الموافقة على التسجيل وإدارة الصلاحيات، نفّذ ملف التحديث{' '}
                <code className="font-mono bg-amber-100 px-1.5 py-0.5 rounded font-bold">
                  supabase/migrations/026_user_approval_and_signup_notifications.sql
                </code>{' '}
                مرة واحدة في <strong>Supabase SQL Editor</strong> ثم اضغط «تحديث».
              </div>
            ) : (
              <div className="space-y-4">
                {/* Pending Signup Requests Queue */}
                {pendingRequests.length > 0 && (
                  <div className="rounded-2xl border-2 border-amber-300 bg-amber-50/60 p-3.5 sm:p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-amber-950">
                        <UserCheck className="w-4 h-4 text-amber-700" />
                        <span>طلبات التسجيل المعلّقة (بانتظار موافقة الأدمن)</span>
                      </div>
                      <span className="text-[11px] text-amber-800">
                        لن يتمكن أي متقدم من الدخول إلا بعد الضغط على «اعتماد»
                      </span>
                    </div>

                    <div className="space-y-2.5">
                      {pendingRequests.map((req) => (
                        <div
                          key={req.email}
                          className="rounded-xl bg-white border border-amber-200 p-3 flex flex-col md:flex-row md:items-center md:justify-between gap-3"
                        >
                          <div className="space-y-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-bold text-[#1A1A1E]">
                                {req.displayName || formatDisplayIdentifier(req.email)}
                              </span>
                              <span
                                className="font-mono text-xs text-[#6E6C66] bg-[#FAF9F7] border border-[#EAE8E2] px-2 py-0.5 rounded-md"
                                dir="ltr"
                              >
                                {formatDisplayIdentifier(req.email)}
                              </span>
                              {req.notifiedAt && (
                                <span
                                  className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full"
                                  title={`تم إرسال إشعار بريدي في ${formatCairoDateTime(req.notifiedAt)}`}
                                >
                                  <MailCheck className="w-3 h-3" />
                                  <span>أُرسل إشعار بريدي</span>
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-[#6E6C66] flex flex-wrap items-center gap-x-3 gap-y-0.5">
                              {req.requestedAt && (
                                <span>
                                  توقيت الطلب (القاهرة):{' '}
                                  <strong className="text-[#1A1A1E] tabular-nums">
                                    {formatCairoDateTime(req.requestedAt)}
                                  </strong>
                                </span>
                              )}
                              {req.requestNotes && <span>ملاحظات: {req.requestNotes}</span>}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={roleSaving}
                              onClick={() => void handleApproveUser(req, 'staff')}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
                            >
                              <UserCheck className="w-3.5 h-3.5" />
                              <span>اعتماد (مدخل بيانات)</span>
                            </button>
                            <button
                              type="button"
                              disabled={roleSaving}
                              onClick={() => void handleApproveUser(req, 'admin')}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#1A1A1E] hover:bg-[#2E2E35] text-[#DFB88C] text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
                            >
                              <ShieldCheck className="w-3.5 h-3.5" />
                              <span>اعتماد (مدير)</span>
                            </button>
                            <button
                              type="button"
                              disabled={roleSaving}
                              onClick={() => void handleRejectUser(req)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
                            >
                              <UserX className="w-3.5 h-3.5" />
                              <span>رفض</span>
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <form
                  onSubmit={(e) => void handleSaveRole(e)}
                  className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 bg-[#FAF9F7] border border-[#EAE8E2] rounded-xl p-3"
                >
                  <input
                    type="text"
                    required
                    dir="ltr"
                    value={roleEmail}
                    onChange={(e) => setRoleEmail(e.target.value)}
                    placeholder="admin أو staff1 أو email@example.com"
                    className="sm:col-span-4 rounded-xl border border-[#E5E3DD] bg-white px-3 py-2 text-xs text-left focus:outline-none focus:border-[#A67C52]"
                  />
                  <input
                    type="text"
                    value={roleDisplayName}
                    onChange={(e) => setRoleDisplayName(e.target.value)}
                    placeholder="الاسم (اختياري — مثال: سارة / المبيعات)"
                    className="sm:col-span-3 rounded-xl border border-[#E5E3DD] bg-white px-3 py-2 text-xs focus:outline-none focus:border-[#A67C52]"
                  />
                  <select
                    value={roleValue}
                    onChange={(e) => setRoleValue(e.target.value as UserRole)}
                    className="sm:col-span-3 rounded-xl border border-[#E5E3DD] bg-white px-3 py-2 text-xs font-semibold focus:outline-none focus:border-[#A67C52]"
                  >
                    <option value="staff">مدخل بيانات (Staff — بدون حذف نهائي)</option>
                    <option value="admin">مدير (Admin — كامل الصلاحيات)</option>
                  </select>
                  <button
                    type="submit"
                    disabled={roleSaving}
                    className="sm:col-span-2 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#1A1A1E] hover:bg-[#2E2E35] text-white text-xs font-bold py-2 px-3 cursor-pointer disabled:opacity-50"
                  >
                    <UserPlus className="w-3.5 h-3.5 text-[#BD956D]" />
                    <span>{roleSaving ? 'حفظ...' : 'اعتماد وحفظ'}</span>
                  </button>
                </form>

                {managedUsers.length > 0 ? (
                  <div className="overflow-x-auto rounded-xl border border-[#EAE8E2]">
                    <table className="w-full text-xs text-right">
                      <thead className="bg-[#FAF9F7] text-[#6E6C66] border-b border-[#E5E3DD]">
                        <tr>
                          <th className="py-2.5 px-3">اسم المستخدم / البريد</th>
                          <th className="py-2.5 px-3">الاسم</th>
                          <th className="py-2.5 px-3">الحالة</th>
                          <th className="py-2.5 px-3">الصلاحية</th>
                          <th className="py-2.5 px-3">إجراء</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F0EFEA]">
                        {managedUsers.map((r) => {
                          const isPrimaryAdmin =
                            r.email.trim().toLowerCase() === 'admin@erp.dresscode-clothing.com';
                          const isRejected = r.approvalStatus === 'rejected';
                          return (
                            <tr key={r.email} className="hover:bg-[#FAF9F7]">
                              <td className="py-2.5 px-3 font-mono font-semibold text-[#1A1A1E]" dir="ltr">
                                {formatDisplayIdentifier(r.email)}
                              </td>
                              <td className="py-2.5 px-3 text-[#4B4A46]">{r.displayName || '—'}</td>
                              <td className="py-2.5 px-3">
                                {isRejected ? (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-red-50 text-red-700 border border-red-200">
                                    مرفوض / موقوف
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                    مفعّل ✓
                                  </span>
                                )}
                              </td>
                              <td className="py-2.5 px-3">
                                <span
                                  className={`inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                                    r.role === 'admin'
                                      ? 'bg-[#1A1A1E] text-[#DFB88C]'
                                      : 'bg-sky-50 text-sky-800 border border-sky-200'
                                  }`}
                                >
                                  {r.role === 'admin' ? 'مدير (Admin)' : 'مدخل بيانات (Staff)'}
                                </span>
                              </td>
                              <td className="py-2.5 px-3">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {isRejected ? (
                                    <button
                                      type="button"
                                      disabled={roleSaving}
                                      onClick={() => void handleApproveUser(r, 'staff')}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-[11px] font-bold cursor-pointer disabled:opacity-50"
                                    >
                                      <UserCheck className="w-3 h-3" />
                                      <span>إعادة تفعيل</span>
                                    </button>
                                  ) : (
                                    <>
                                      <button
                                        type="button"
                                        disabled={roleSaving}
                                        onClick={() => {
                                          setRoleEmail(formatDisplayIdentifier(r.email));
                                          setRoleDisplayName(r.displayName || '');
                                          setRoleValue(r.role === 'admin' ? 'staff' : 'admin');
                                        }}
                                        className="px-2 py-1 rounded-lg bg-[#F6EFE7] hover:bg-[#EDE0D1] text-[#8E6742] text-[11px] font-bold cursor-pointer disabled:opacity-50"
                                      >
                                        تبديل لـ {r.role === 'admin' ? 'Staff' : 'Admin'}
                                      </button>
                                      {!isPrimaryAdmin && (
                                        <button
                                          type="button"
                                          disabled={roleSaving}
                                          onClick={() => void handleRejectUser(r)}
                                          title="إيقاف تفعيل الحساب وإنهاء جلساته"
                                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 text-[11px] font-bold cursor-pointer disabled:opacity-50"
                                        >
                                          <UserX className="w-3 h-3" />
                                          <span>إيقاف</span>
                                        </button>
                                      )}
                                    </>
                                  )}
                                  {!isPrimaryAdmin && (
                                    <button
                                      type="button"
                                      disabled={roleSaving}
                                      onClick={() => void handleDeleteRole(r.email)}
                                      aria-label="إزالة السجل"
                                      className="p-1 text-[#9C9990] hover:text-red-600 cursor-pointer disabled:opacity-50"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="rounded-xl bg-[#FAF9F7] border border-[#EAE8E2] px-4 py-3 text-xs text-[#6E6C66]">
                    لا توجد حسابات مفعّلة مسجّلة في الجدول بعد. لإضافة واعتماد عضو مسبقاً، أدخل
                    بريده أعلاه واضغط «اعتماد وحفظ».
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })()}

      {/* Smart Search & Filters Bar */}
      {!missingMigration && (
        <div className="bg-white rounded-2xl border border-[#E5E3DD] p-4 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-[#A67C52]" />
              <h2 className="text-sm font-bold text-[#1A1A1E]">
                سجل حركات النظام ({formatNumber(totalCount, 0)} سجل)
              </h2>
              {hasAnyFilter && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#F6EFE7] text-[#8E6742] text-[10px] font-bold">
                  <Sparkles className="w-3 h-3" />
                  <span>بحث ذكي نشط</span>
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              {hasAnyFilter && (
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 text-xs font-bold cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>مسح الفلاتر</span>
                </button>
              )}
              {monthFilter && (
                <button
                  type="button"
                  onClick={() => void handleExportMonthExcel(monthFilter)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#A67C52] hover:bg-[#8E6742] text-white text-xs font-bold cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>تصدير {monthFilter}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => void loadData()}
                disabled={loading}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#F3F2EE] hover:bg-[#E5E3DD] text-[#1A1A1E] text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span>تحديث</span>
              </button>
            </div>
          </div>

          {/* Primary Smart Search Input (Multi-word + Arabic Normalized + Deep Diff Search) */}
          <div className="relative">
            <Search className="w-4 h-4 text-[#A67C52] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchFilter}
              onChange={(e) => {
                setSearchFilter(e.target.value);
                setPage(0);
              }}
              placeholder="بحث ذكي: اكتب أي كلمات بأي ترتيب — اسم موديل، عميل، رقم فاتورة (PO/SO)، مبلغ، حقل (مثل: السعر أو الرصيد)، أو مستخدم..."
              className="w-full rounded-xl border border-[#E5E3DD] bg-[#FAF9F7] focus:bg-white pr-10 pl-9 py-2.5 text-xs sm:text-sm font-medium text-[#1A1A1E] focus:outline-none focus:border-[#A67C52] transition-colors"
            />
            {searchFilter && (
              <button
                type="button"
                onClick={() => {
                  setSearchFilter('');
                  setDebouncedSearch('');
                  setPage(0);
                }}
                aria-label="مسح البحث"
                className="absolute left-3 top-1/2 -translate-y-1/2 p-1 rounded-lg text-[#9C9990] hover:text-[#1A1A1E] hover:bg-[#F3F2EE] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* One-Click Smart Filter Chips */}
          {(() => {
            const today = toIsoDateOffset(0);
            const weekAgo = toIsoDateOffset(6);
            const isToday = dateFrom === today && dateTo === today;
            const isLast7 = dateFrom === weekAgo && dateTo === today;
            const myEmail = user?.email?.trim().toLowerCase() || '';
            const isMine = Boolean(myEmail && actorFilter.toLowerCase() === myEmail);

            const chipClass = (active: boolean) =>
              `inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold transition-colors cursor-pointer border ${
                active
                  ? 'bg-[#1A1A1E] text-white border-[#1A1A1E]'
                  : 'bg-[#FAF9F7] text-[#4B4A46] border-[#E5E3DD] hover:border-[#A67C52] hover:text-[#8E6742]'
              }`;

            return (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-semibold text-[#6E6C66] ml-1">فلاتر سريعة:</span>
                <button
                  type="button"
                  onClick={() => {
                    if (isToday) {
                      setDateFrom('');
                      setDateTo('');
                    } else {
                      setDateFrom(today);
                      setDateTo(today);
                      setMonthFilter('');
                    }
                    setPage(0);
                  }}
                  className={chipClass(isToday)}
                >
                  <Calendar className="w-3 h-3" />
                  <span>اليوم</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (isLast7) {
                      setDateFrom('');
                      setDateTo('');
                    } else {
                      setDateFrom(weekAgo);
                      setDateTo(today);
                      setMonthFilter('');
                    }
                    setPage(0);
                  }}
                  className={chipClass(isLast7)}
                >
                  <span>آخر 7 أيام</span>
                </button>
                {myEmail && (
                  <button
                    type="button"
                    onClick={() => {
                      setActorFilter(isMine ? '' : myEmail);
                      setPage(0);
                    }}
                    className={chipClass(isMine)}
                  >
                    <UserIcon className="w-3 h-3" />
                    <span>حركاتي فقط</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setActionFilter(actionFilter === 'DELETE' ? '' : 'DELETE');
                    setPage(0);
                  }}
                  className={chipClass(actionFilter === 'DELETE')}
                >
                  <span>عمليات الحذف فقط</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFieldFocus(fieldFocus === 'stock' ? '' : 'stock');
                    setPage(0);
                  }}
                  className={chipClass(fieldFocus === 'stock')}
                >
                  <span>تغييرات المخزون والكميات</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFieldFocus(fieldFocus === 'money' ? '' : 'money');
                    setPage(0);
                  }}
                  className={chipClass(fieldFocus === 'money')}
                >
                  <span>تغييرات الأسعار والمبالغ</span>
                </button>
              </div>
            );
          })()}

          {/* Structured Filter Row (Month, Section, Action, User, Date Range) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2">
            <select
              value={monthFilter}
              onChange={(e) => {
                setMonthFilter(e.target.value);
                if (e.target.value) {
                  setDateFrom('');
                  setDateTo('');
                }
                setPage(0);
              }}
              className="rounded-xl border border-[#E5E3DD] bg-[#FAF9F7] px-2.5 py-2 text-xs font-semibold focus:outline-none focus:border-[#A67C52]"
            >
              <option value="">كل الأشهر</option>
              {(stats?.months || []).map((m) => (
                <option key={m.month} value={m.month}>
                  {m.month} ({m.rowCount} حركة)
                </option>
              ))}
            </select>

            <select
              value={tableFilter}
              onChange={(e) => {
                setTableFilter(e.target.value);
                setPage(0);
              }}
              className="rounded-xl border border-[#E5E3DD] bg-[#FAF9F7] px-2.5 py-2 text-xs font-semibold focus:outline-none focus:border-[#A67C52]"
            >
              {ENTITY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>

            <select
              value={actionFilter}
              onChange={(e) => {
                setActionFilter(e.target.value as AuditAction | '');
                setPage(0);
              }}
              className="rounded-xl border border-[#E5E3DD] bg-[#FAF9F7] px-2.5 py-2 text-xs font-semibold focus:outline-none focus:border-[#A67C52]"
            >
              <option value="">كل العمليات</option>
              <option value="INSERT">إضافة فقط</option>
              <option value="UPDATE">تعديل فقط</option>
              <option value="DELETE">حذف فقط</option>
            </select>

            <select
              value={actorFilter}
              onChange={(e) => {
                setActorFilter(e.target.value);
                setPage(0);
              }}
              className="rounded-xl border border-[#E5E3DD] bg-[#FAF9F7] px-2.5 py-2 text-xs font-semibold focus:outline-none focus:border-[#A67C52]"
            >
              <option value="">كل المستخدمين</option>
              {actors.map((a) => {
                const disp = formatDisplayIdentifier(a.email) || a.email;
                const label =
                  a.name && formatDisplayIdentifier(a.name) !== disp
                    ? `${formatDisplayIdentifier(a.name)} (${disp})`
                    : disp;
                return (
                  <option key={a.email} value={a.email}>
                    {label}
                  </option>
                );
              })}
            </select>

            <input
              type="date"
              value={dateFrom}
              onChange={(e) => {
                setDateFrom(e.target.value);
                if (e.target.value) setMonthFilter('');
                setPage(0);
              }}
              aria-label="من تاريخ"
              title="من تاريخ"
              className="rounded-xl border border-[#E5E3DD] bg-[#FAF9F7] px-2.5 py-2 text-xs font-semibold focus:outline-none focus:border-[#A67C52]"
            />

            <input
              type="date"
              value={dateTo}
              onChange={(e) => {
                setDateTo(e.target.value);
                if (e.target.value) setMonthFilter('');
                setPage(0);
              }}
              aria-label="إلى تاريخ"
              title="إلى تاريخ"
              className="rounded-xl border border-[#E5E3DD] bg-[#FAF9F7] px-2.5 py-2 text-xs font-semibold focus:outline-none focus:border-[#A67C52]"
            />
          </div>

          {/* Audit Log Entries List */}
          <div className="divide-y divide-[#F0EFEA] border border-[#E5E3DD] rounded-xl overflow-hidden">
            {logs.map((entry) => {
              const meta = ACTION_META[entry.action] || ACTION_META.UPDATE;
              const isExpanded = expandedId === entry.id;
              const matchedInDetails = detailMatchedIds.has(entry.id);
              const fieldEntries = entry.changedFields ? Object.entries(entry.changedFields) : [];

              return (
                <div key={entry.id} className="bg-white hover:bg-[#FAF9F7]/70 transition-colors">
                  <button
                    type="button"
                    onClick={() => setExpandedId(isExpanded ? null : entry.id)}
                    className="w-full text-right p-3.5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 cursor-pointer"
                  >
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      <span
                        className={`shrink-0 px-2 py-0.5 rounded-full text-[11px] font-bold ${meta.badgeClass}`}
                      >
                        {meta.label}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-bold text-[#1A1A1E]">
                            {entry.entityLabel}
                          </span>
                          <span className="text-xs text-[#4B4A46] truncate">
                            — {entry.recordSummary || entry.recordId || '—'}
                          </span>
                          {matchedInDetails && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-[#F6EFE7] text-[#8E6742] text-[10px] font-bold">
                              <Sparkles className="w-2.5 h-2.5" />
                              تطابق داخل التفاصيل
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-3 mt-1 text-[11px] text-[#6E6C66]">
                          <span className="inline-flex items-center gap-1 font-semibold text-[#8E6742]">
                            <UserIcon className="w-3 h-3" />
                            <span>{formatDisplayIdentifier(entry.actorName) || entry.actorName}</span>
                            {(() => {
                              const dispEmail = formatDisplayIdentifier(entry.actorEmail);
                              const dispName = formatDisplayIdentifier(entry.actorName) || entry.actorName;
                              if (!dispEmail || dispEmail === dispName) return null;
                              return (
                                <span className="text-[#6E6C66] font-normal">
                                  ({dispEmail})
                                </span>
                              );
                            })()}
                          </span>
                          <span className="tabular-nums">{formatDateTime(entry.occurredAt)}</span>
                          {fieldEntries.length > 0 && (
                            <span className="text-[10px] bg-[#F3F2EE] text-[#4B4A46] px-1.5 py-0.5 rounded">
                              {fieldEntries.length} حقل
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <span className="text-[#9C9990] shrink-0">
                      {isExpanded ? (
                        <ChevronUp className="w-4 h-4" />
                      ) : (
                        <ChevronDown className="w-4 h-4" />
                      )}
                    </span>
                  </button>

                  {isExpanded && fieldEntries.length > 0 && (
                    <div className="px-4 pb-3.5 pt-1 bg-[#FAF9F7] border-t border-[#EFECE6]">
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                        {fieldEntries.map(([key, val]) => {
                          const label = FIELD_LABELS[key] || key;
                          return (
                            <div
                              key={key}
                              className="rounded-lg bg-white border border-[#EAE8E2] px-2.5 py-2 text-[11px]"
                            >
                              <div className="font-bold text-[#6E6C66] mb-0.5">{label}</div>
                              {isDiffEntry(val) ? (
                                <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
                                  <span className="line-through text-red-600/90">
                                    {formatCellValue(val.old)}
                                  </span>
                                  <span className="text-[#9C9990]">←</span>
                                  <span className="font-bold text-emerald-700">
                                    {formatCellValue(val.new)}
                                  </span>
                                </div>
                              ) : (
                                <div className="font-semibold text-[#1A1A1E] break-all tabular-nums">
                                  {formatCellValue(val)}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}

            {!loading && logs.length === 0 && (
              <div className="p-10 text-center text-xs text-[#6E6C66]">
                لا توجد سجلات تدقيق مطابقة لمعايير البحث الحالية.
              </div>
            )}
          </div>

          {/* Pagination */}
          {totalCount > PAGE_SIZE && (
            <div className="flex items-center justify-between pt-2 text-xs">
              <span className="text-[#6E6C66] tabular-nums">
                صفحة {page + 1} من {totalPages}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={page === 0 || loading}
                  onClick={() => setPage((p) => Math.max(0, p - 1))}
                  className="px-3 py-1.5 rounded-lg border border-[#E5E3DD] bg-white hover:bg-[#FAF9F7] font-semibold cursor-pointer disabled:opacity-40"
                >
                  السابق
                </button>
                <button
                  type="button"
                  disabled={page + 1 >= totalPages || loading}
                  onClick={() => setPage((p) => p + 1)}
                  className="px-3 py-1.5 rounded-lg border border-[#E5E3DD] bg-white hover:bg-[#FAF9F7] font-semibold cursor-pointer disabled:opacity-40"
                >
                  التالي
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
