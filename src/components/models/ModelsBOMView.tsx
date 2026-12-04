import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calculator,
  Copy,
  Download,
  ExternalLink,
  Factory,
  Hammer,
  ImagePlus,
  Layers,
  Maximize2,
  PackageOpen,
  Plus,
  Save,
  Scissors,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import { useERP } from '../../context/ERPContext';
import { getLookupLabels } from '../../data/defaultLookups';
import { erpDb, newUuid } from '../../lib/supabase';
import {
  compressDesignImage,
  extractGoogleDriveFileUrl,
  isGoogleDriveImageUrl,
} from '../../utils/aiDesignStudio';
import { getCairoTodayISO } from '../../utils/cairoTime';
import { useConfirm } from '../common/ConfirmDialog';
import { ModelSmartSelect } from '../common/ModelSmartSelect';
import { ModelDesignStudioModal } from './ModelDesignStudioModal';
import type {
  ModelFabricItem,
  ModelLaborItem,
  ModelStatus,
  ModelTrimItem,
  ProductModel,
} from '../../types/erp';
import {
  blockInvalidDecimalKey,
  blockNonIntegerKey,
  calculateModelCost,
  FABRIC_UNIT_LABELS,
  formatMoney,
  formatNumber,
  getAutoIncludedTrimsForModel,
  getFabricLineCost,
  getLaborStepUnitCost,
  getTrimLineCost,
  getTrimUnitCost,
  toDecimalQty,
  toWholeQty,
} from '../../utils/calculations';
import { matchesSmartQuery } from '../../utils/search';

const STATUS_LABELS: Record<ModelStatus, string> = {
  active: 'إنتاج نشط',
  sampling: 'مرحلة العينة',
  archived: 'مؤرشف',
};

function createBlankModel(existingCount: number): ProductModel {
  return {
    id: newUuid(),
    name: 'موديل جديد',
    sku: `DC-NEW-${String(existingCount + 1).padStart(3, '0')}`,
    category: 'عباية',
    season: '2026',
    status: 'sampling',
    targetMarginPct: 65,
    fabrics: [],
    trims: [],
    laborSteps: [],
    variants: [],
    notes: '',
    updatedAt: getCairoTodayISO(),
  };
}

export const ModelsBOMView: React.FC = () => {
  const {
    state,
    userRole,
    cloudConnected,
    selectedModelId,
    setSelectedModelId,
    saveModel,
    deleteModel,
    duplicateModel,
    openModelInCalculator,
    openProductionForModel,
  } = useERP();
  const confirmAction = useConfirm();

  const activeModel = useMemo(
    () => state.models.find((m) => m.id === selectedModelId) || state.models[0] || null,
    [state.models, selectedModelId]
  );

  const [draft, setDraft] = useState<ProductModel | null>(activeModel);
  const [savedToast, setSavedToast] = useState(false);
  const [modelListQuery, setModelListQuery] = useState('');
  const [designStudioOpen, setDesignStudioOpen] = useState(false);
  const [designUploading, setDesignUploading] = useState(false);
  const [designLightboxOpen, setDesignLightboxOpen] = useState(false);
  const [designError, setDesignError] = useState<string | null>(null);
  const designUploadInputRef = useRef<HTMLInputElement | null>(null);

  const filteredModels = useMemo(() => {
    if (!modelListQuery.trim()) return state.models;
    return state.models.filter((m) => {
      const variantText = m.variants.map((v) => `${v.color} ${v.size} ${v.variantSku}`).join(' ');
      return matchesSmartQuery(modelListQuery, [
        m.name,
        m.sku,
        m.category,
        m.season,
        m.notes,
        variantText,
      ]);
    });
  }, [state.models, modelListQuery]);

  useEffect(() => {
    setDraft(activeModel);
    setDesignError(null);
  }, [activeModel?.id]);

  const handleCreateNew = () => {
    const fresh = createBlankModel(state.models.length);
    saveModel(fresh);
    setDraft(fresh);
  };

  const handleSave = () => {
    if (!draft) return;
    saveModel(draft);
    setSavedToast(true);
    setTimeout(() => setSavedToast(false), 1800);
  };

  const handleSaveDesignFromStudio = (payload: { imageUrl: string; designPrompt: string }) => {
    if (!draft) return;
    const updated: ProductModel = {
      ...draft,
      designImageUrl: payload.imageUrl,
      designPrompt: payload.designPrompt || draft.designPrompt || null,
      designUpdatedAt: new Date().toISOString(),
    };
    setDraft(updated);
    saveModel(updated);
    setDesignError(null);
    setSavedToast(true);
    setTimeout(() => setSavedToast(false), 2000);
  };

  const handleDirectUploadDesign = async (file: File) => {
    if (!draft) return;
    setDesignUploading(true);
    setDesignError(null);
    try {
      const compressed = await compressDesignImage(file, 1024, 0.84);
      let finalUrl = compressed.dataUrl;
      const uploaded = await erpDb.uploadModelDesignImage({
        modelId: draft.id,
        sku: draft.sku,
        modelName: draft.name,
        blob: compressed.blob,
        base64: compressed.base64,
        mimeType: compressed.mimeType,
      });
      if (uploaded.url) {
        finalUrl = uploaded.url;
      }
      if (uploaded.provider !== 'google_drive' && uploaded.driveError) {
        setDesignError(
          `تم حفظ الصورة محلياً/على Supabase مؤقتاً لأن الرفع إلى Google Drive تعذّر: ${uploaded.driveError}`
        );
      }
      const updated: ProductModel = {
        ...draft,
        designImageUrl: finalUrl,
        designUpdatedAt: new Date().toISOString(),
      };
      setDraft(updated);
      saveModel(updated);
      setSavedToast(true);
      setTimeout(() => setSavedToast(false), 2000);
    } catch (err) {
      setDesignError(err instanceof Error ? err.message : 'تعذر رفع صورة التصميم.');
    } finally {
      setDesignUploading(false);
    }
  };

  const handleRemoveDesign = async () => {
    if (!draft || !draft.designImageUrl) return;
    const ok = await confirmAction({
      title: 'حذف صورة التصميم من الموديل',
      message: `هل تريد إزالة صورة التصميم المحفوظة للموديل «${draft.name}»؟`,
      detail: 'لن تظهر الصورة في إذن التسليم المطبوع حتى تضيف تصميماً جديداً.',
      confirmLabel: 'نعم، إزالة الصورة',
      tone: 'warning',
    });
    if (!ok) return;
    const updated: ProductModel = {
      ...draft,
      designImageUrl: null,
      designUpdatedAt: null,
    };
    setDraft(updated);
    saveModel(updated);
  };

  const designContext = useMemo(() => {
    if (!draft) {
      return {
        modelName: '',
        sku: '',
        category: '',
        season: '',
        fabrics: [] as string[],
        trims: [] as string[],
      };
    }
    return {
      modelName: draft.name,
      sku: draft.sku,
      category: draft.category,
      season: draft.season,
      fabrics: draft.fabrics
        .map((f) => state.fabrics.find((x) => x.id === f.fabricId)?.name)
        .filter((n): n is string => Boolean(n)),
      trims: draft.trims
        .map((t) => state.trims.find((x) => x.id === t.trimId)?.name)
        .filter((n): n is string => Boolean(n)),
      notes: draft.notes,
    };
  }, [draft, state.fabrics, state.trims]);

  // Fabric lines
  const addFabricLine = () => {
    if (!draft) return;
    const defaultFab = state.fabrics[0];
    if (!defaultFab) return;
    const item: ModelFabricItem = {
      id: newUuid(),
      fabricId: defaultFab.id,
      consumption: 2.5,
      wastePct: defaultFab.defaultWastePct,
    };
    setDraft({ ...draft, fabrics: [...draft.fabrics, item] });
  };

  const updateFabricLine = (
    id: string,
    patch: Partial<ModelFabricItem>
  ) => {
    if (!draft) return;
    setDraft({
      ...draft,
      fabrics: draft.fabrics.map((item) => {
        if (item.id !== id) return item;
        const updated = { ...item, ...patch };
        if (patch.fabricId) {
          const fab = state.fabrics.find((f) => f.id === patch.fabricId);
          if (fab) updated.wastePct = fab.defaultWastePct;
        }
        return updated;
      }),
    });
  };

  const removeFabricLine = async (id: string) => {
    if (!draft) return;
    const line = draft.fabrics.find((f) => f.id === id);
    const fab = state.fabrics.find((f) => f.id === line?.fabricId);
    const ok = await confirmAction({
      title: 'تأكيد حذف سطر القماش',
      message: `هل أنت متأكد من حذف القماش «${fab?.name || 'هذا السطر'}» من بطاقة الموديل؟`,
      confirmLabel: 'نعم، احذف السطر',
    });
    if (!ok) return;
    setDraft((prev) =>
      prev ? { ...prev, fabrics: prev.fabrics.filter((f) => f.id !== id) } : prev
    );
  };

  // Trim lines (prefer non-auto trims when adding manually)
  const addTrimLine = () => {
    if (!draft) return;
    const usedIds = new Set(draft.trims.map((t) => t.trimId));
    const defaultTrim =
      state.trims.find((t) => !t.autoIncludeInBom && !usedIds.has(t.id)) ||
      state.trims.find((t) => !t.autoIncludeInBom) ||
      state.trims[0];
    if (!defaultTrim) return;
    const item: ModelTrimItem = {
      id: newUuid(),
      trimId: defaultTrim.id,
      quantity: defaultTrim.defaultQtyPerPiece ?? 1,
    };
    setDraft({ ...draft, trims: [...draft.trims, item] });
  };

  const overrideAutoTrim = (trimId: string, defaultQty: number) => {
    if (!draft) return;
    if (draft.trims.some((t) => t.trimId === trimId)) return;
    const item: ModelTrimItem = {
      id: newUuid(),
      trimId,
      quantity: defaultQty,
    };
    setDraft({ ...draft, trims: [...draft.trims, item] });
  };

  const updateTrimLine = (id: string, patch: Partial<ModelTrimItem>) => {
    if (!draft) return;
    setDraft({
      ...draft,
      trims: draft.trims.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    });
  };

  const removeTrimLine = async (id: string) => {
    if (!draft) return;
    const line = draft.trims.find((t) => t.id === id);
    const trim = state.trims.find((t) => t.id === line?.trimId);
    const ok = await confirmAction({
      title: 'تأكيد حذف الكلفة / الإكسسوار',
      message: `هل أنت متأكد من حذف «${trim?.name || 'هذا البند'}» من بطاقة الموديل؟`,
      detail: trim?.autoIncludeInBom
        ? 'هذا البند مفعّل كـ «تلقائي» — عند حذف التخصيص سيعود تلقائياً للاحتساب بالكمية الافتراضية.'
        : undefined,
      confirmLabel: 'نعم، احذف السطر',
    });
    if (!ok) return;
    setDraft((prev) =>
      prev ? { ...prev, trims: prev.trims.filter((t) => t.id !== id) } : prev
    );
  };

  // Labor lines
  const addLaborFromCatalog = (opId: string) => {
    if (!draft) return;
    const op = state.operations.find((o) => o.id === opId);
    const step: ModelLaborItem = op
      ? {
          id: newUuid(),
          operationId: op.id,
          workshopId: op.workshopId,
          name: op.name,
          workshopName: op.workshopName,
          billingType: op.billingType,
          cost: op.cost,
          batchSize: op.batchSize,
        }
      : {
          id: newUuid(),
          name: 'مرحلة تشغيل جديدة',
          workshopName: 'ورشة خارجية',
          billingType: 'per_piece',
          cost: 30,
          batchSize: 1,
        };
    setDraft({ ...draft, laborSteps: [...draft.laborSteps, step] });
  };

  const updateLaborLine = (id: string, patch: Partial<ModelLaborItem>) => {
    if (!draft) return;
    setDraft({
      ...draft,
      laborSteps: draft.laborSteps.map((step) =>
        step.id === id ? { ...step, ...patch } : step
      ),
    });
  };

  const removeLaborLine = async (id: string) => {
    if (!draft) return;
    const step = draft.laborSteps.find((l) => l.id === id);
    const ok = await confirmAction({
      title: 'تأكيد حذف مرحلة التشغيل',
      message: `هل أنت متأكد من حذف مرحلة «${step?.name || 'هذه المرحلة'}» من بطاقة الموديل؟`,
      confirmLabel: 'نعم، احذف المرحلة',
    });
    if (!ok) return;
    setDraft((prev) =>
      prev ? { ...prev, laborSteps: prev.laborSteps.filter((l) => l.id !== id) } : prev
    );
  };

  const liveCost = useMemo(() => {
    if (!draft) return null;
    return calculateModelCost(draft, state.fabrics, state.trims, state.overhead);
  }, [draft, state.fabrics, state.trims, state.overhead]);

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
      {/* Mobile/Tablet Model Picker Bar */}
      <div className="xl:hidden bg-white rounded-2xl border border-[#E5E3DD] p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold text-[#1A1A1E]">
            اختر الموديل ({state.models.length})
          </span>
          <button
            type="button"
            onClick={handleCreateNew}
            className="inline-flex items-center gap-1 rounded-xl bg-[#A67C52] hover:bg-[#8E6742] text-white text-xs font-bold px-3 py-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>موديل جديد</span>
          </button>
        </div>
        <ModelSmartSelect
          models={state.models}
          value={draft?.id || ''}
          onChange={setSelectedModelId}
          size="md"
          showVariantCount
        />
      </div>

      {/* Desktop Models Sidebar List */}
      <div className="hidden xl:block xl:col-span-4 bg-white rounded-2xl border border-[#E5E3DD] overflow-hidden">
        <div className="p-4 border-b border-[#E5E3DD] space-y-3 bg-[#FAF9F7]">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-[#1A1A1E]">
                قائمة الموديلات ({filteredModels.length}
                {modelListQuery.trim() ? ` / ${state.models.length}` : ''})
              </h2>
              <p className="text-[11px] text-[#6E6C66]">ابحث أو اختر موديلاً لتعديل بطاقة التكلفة</p>
            </div>
            <button
              id="btn-new-model"
              type="button"
              onClick={handleCreateNew}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#A67C52] hover:bg-[#8E6742] text-white text-xs font-semibold px-3 py-2 transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>موديل جديد</span>
            </button>
          </div>
          <div className="relative flex items-center">
            <Search className="w-3.5 h-3.5 text-[#A67C52] absolute right-3 pointer-events-none" />
            <input
              type="text"
              value={modelListQuery}
              onChange={(e) => setModelListQuery(e.target.value)}
              placeholder="بحث ذكي بالاسم أو الكود SKU أو الفئة..."
              className="w-full rounded-xl border border-[#E5E3DD] bg-white pr-8 pl-8 py-2 text-xs text-[#1A1A1E] focus:outline-none focus:border-[#A67C52]"
            />
            {modelListQuery && (
              <button
                type="button"
                onClick={() => setModelListQuery('')}
                aria-label="مسح البحث"
                className="absolute left-2.5 p-0.5 text-[#9C9990] hover:text-[#1A1A1E] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="divide-y divide-[#F0EFEA] max-h-[650px] overflow-y-auto">
          {filteredModels.map((m) => {
            const c = calculateModelCost(m, state.fabrics, state.trims, state.overhead);
            const isSelected = draft?.id === m.id;
            return (
              <div
                key={m.id}
                onClick={() => setSelectedModelId(m.id)}
                className={`p-4 cursor-pointer transition-colors ${
                  isSelected
                    ? 'bg-[#FBF8F4] border-r-4 border-r-[#A67C52]'
                    : 'hover:bg-[#FAF9F7]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {m.designImageUrl && (
                      <img
                        src={m.designImageUrl}
                        referrerPolicy="no-referrer"
                        alt={m.name}
                        className="w-9 h-9 rounded-lg object-contain bg-white border border-[#E5E3DD] shrink-0"
                      />
                    )}
                    <div className="min-w-0">
                      <div className="font-bold text-sm text-[#1A1A1E] truncate">
                        {m.name}
                      </div>
                      <div className="text-[11px] text-[#6E6C66] flex items-center gap-1.5 mt-0.5">
                        <span className="font-mono">{m.sku}</span>
                        <span>•</span>
                        <span>{m.category}</span>
                      </div>
                    </div>
                  </div>
                  <span
                    className={`text-[10px] font-semibold px-2 py-0.5 rounded-full shrink-0 ${
                      m.status === 'active'
                        ? 'bg-[#1A1A1E] text-white'
                        : m.status === 'sampling'
                        ? 'bg-[#F6EFE7] text-[#8E6742]'
                        : 'bg-[#E5E3DD] text-[#6E6C66]'
                    }`}
                  >
                    {STATUS_LABELS[m.status]}
                  </span>
                </div>

                <div className="mt-3 flex items-center justify-between text-xs pt-2 border-t border-[#F0EFEA]">
                  <div>
                    <span className="text-[#6E6C66]">التكلفة: </span>
                    <span className="font-bold text-[#1A1A1E] tabular-nums">
                      {formatMoney(c.totalUnitCost, state.currency)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[#6E6C66]">المقترح: </span>
                    <span className="font-bold text-[#8E6742] tabular-nums">
                      {formatMoney(c.suggestedRetailPrice, state.currency)}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
          {filteredModels.length === 0 && (
            <div className="p-8 text-center text-xs text-[#6E6C66]">
              {modelListQuery.trim()
                ? `لا يوجد موديل مطابق لعبارة البحث «${modelListQuery}».`
                : 'لا توجد موديلات بعد. اضغط على «موديل جديد» للبدء.'}
            </div>
          )}
        </div>
      </div>

      {/* Model BOM Editor */}
      <div className="xl:col-span-8 min-w-0 space-y-5">
        {!draft ? (
          <div className="bg-white rounded-2xl border border-[#E5E3DD] p-12 text-center">
            <Scissors className="w-10 h-10 text-[#A67C52] mx-auto mb-3" />
            <h3 className="text-base font-bold text-[#1A1A1E]">
              اختر موديلاً أو أنشئ بطاقة تكلفة جديدة
            </h3>
            <p className="text-xs text-[#6E6C66] mt-1">
              يمكنك إضافة عدة أقمشة مع نسبة الهالك، الكلف والإكسسوارات، ومراحل التشغيل الخارجي
            </p>
          </div>
        ) : (
          <>
            {/* Header Actions & Basic Info */}
            <div className="bg-white rounded-2xl border border-[#E5E3DD] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#F0EFEA]">
                <div>
                  <h2 className="text-base font-bold text-[#1A1A1E]">
                    بطاقة تكلفة الموديل (BOM)
                  </h2>
                  <p className="text-xs text-[#6E6C66]">
                    آخر تحديث: {draft.updatedAt}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setDesignStudioOpen(true)}
                    className="inline-flex items-center gap-1.5 text-xs font-bold px-3.5 py-2 rounded-xl bg-gradient-to-l from-[#A67C52] to-[#8E6742] hover:from-[#8E6742] hover:to-[#7B5836] text-white shadow-xs transition-all cursor-pointer"
                    title="تصميم الموديل أو الباترون بالمحادثة مع Gemini AI وحفظ الصورة للطباعة في إذن التسليم"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{draft.designImageUrl ? 'تعديل التصميم (AI)' : 'تصميم بالذكاء الاصطناعي'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openModelInCalculator(draft.id)}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-xl border border-[#E5E3DD] text-[#1A1A1E] hover:border-[#A67C52] hover:text-[#8E6742] transition-colors cursor-pointer"
                  >
                    <Calculator className="w-3.5 h-3.5" />
                    <span>حاسبة التسعير</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => duplicateModel(draft.id)}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-xl border border-[#E5E3DD] text-[#4B4A46] hover:bg-[#F3F2EE] transition-colors cursor-pointer"
                    title="نسخ الموديل"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>نسخ</span>
                  </button>
                  {userRole === 'admin' && (
                    <button
                      type="button"
                      onClick={() => deleteModel(draft.id)}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-xl border border-red-200 text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                      title="حذف الموديل"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    id="btn-save-model"
                    type="button"
                    onClick={handleSave}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold px-4 py-2 rounded-xl bg-[#1A1A1E] hover:bg-[#2E2E35] text-white transition-colors cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5 text-[#BD956D]" />
                    <span>{savedToast ? 'تم الحفظ ✓' : 'حفظ البطاقة'}</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-[#1A1A1E] mb-1">
                    اسم الموديل
                  </label>
                  <input
                    type="text"
                    value={draft.name}
                    onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                    className="w-full rounded-xl border border-[#E5E3DD] px-3 py-2 text-sm focus:outline-none focus:border-[#A67C52]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#1A1A1E] mb-1">
                    كود الموديل (SKU)
                  </label>
                  <input
                    type="text"
                    value={draft.sku}
                    onChange={(e) => setDraft({ ...draft, sku: e.target.value })}
                    className="w-full rounded-xl border border-[#E5E3DD] px-3 py-2 text-sm font-mono focus:outline-none focus:border-[#A67C52]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#1A1A1E] mb-1">
                    الفئة
                  </label>
                  <select
                    value={draft.category}
                    onChange={(e) => setDraft({ ...draft, category: e.target.value })}
                    className="w-full rounded-xl border border-[#E5E3DD] px-3 py-2 text-sm bg-white focus:outline-none focus:border-[#A67C52]"
                  >
                    {getLookupLabels(state.lookups, 'model_categories').map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#1A1A1E] mb-1">
                    الموسم
                  </label>
                  <input
                    type="text"
                    value={draft.season}
                    onChange={(e) => setDraft({ ...draft, season: e.target.value })}
                    className="w-full rounded-xl border border-[#E5E3DD] px-3 py-2 text-sm focus:outline-none focus:border-[#A67C52]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#1A1A1E] mb-1">
                    الحالة
                  </label>
                  <select
                    value={draft.status}
                    onChange={(e) =>
                      setDraft({ ...draft, status: e.target.value as ModelStatus })
                    }
                    className="w-full rounded-xl border border-[#E5E3DD] px-3 py-2 text-sm bg-white focus:outline-none focus:border-[#A67C52]"
                  >
                    <option value="active">إنتاج نشط</option>
                    <option value="sampling">مرحلة العينة</option>
                    <option value="archived">مؤرشف</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#1A1A1E] mb-1">
                    نسبة الربح المستهدفة (%)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="400"
                    value={draft.targetMarginPct}
                    onChange={(e) =>
                      setDraft({ ...draft, targetMarginPct: Number(e.target.value) })
                    }
                    className="w-full rounded-xl border border-[#E5E3DD] px-3 py-2 text-sm tabular-nums focus:outline-none focus:border-[#A67C52]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#1A1A1E] mb-1">
                    سعر البيع الفعلي
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={draft.actualRetailPrice ?? 0}
                    onChange={(e) =>
                      setDraft({ ...draft, actualRetailPrice: Number(e.target.value) })
                    }
                    className="w-full rounded-xl border border-[#E5E3DD] px-3 py-2 text-sm tabular-nums font-bold text-[#8E6742] focus:outline-none focus:border-[#A67C52]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#1A1A1E] mb-1">
                    السعر قبل الخصم (اختياري)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={draft.compareAtPrice ?? 0}
                    onChange={(e) =>
                      setDraft({ ...draft, compareAtPrice: Number(e.target.value) })
                    }
                    className="w-full rounded-xl border border-[#E5E3DD] px-3 py-2 text-sm tabular-nums focus:outline-none focus:border-[#A67C52]"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-[#1A1A1E] mb-1">
                    ملاحظات الباترون
                  </label>
                  <input
                    type="text"
                    value={draft.notes || ''}
                    onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
                    placeholder="ملاحظات اختيارية..."
                    className="w-full rounded-xl border border-[#E5E3DD] px-3 py-2 text-sm focus:outline-none focus:border-[#A67C52]"
                  />
                </div>
              </div>

              {(draft.compareAtPrice ?? 0) > 0 && (draft.actualRetailPrice ?? 0) > 0 && (
                (draft.compareAtPrice ?? 0) > (draft.actualRetailPrice ?? 0) ? (
                  <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-900">
                    <span className="font-bold">
                      خصم نشط على الموديل: السعر الرسمي{' '}
                      <span className="line-through text-[#6E6C66] tabular-nums">
                        {formatMoney(draft.compareAtPrice ?? 0, state.currency)}
                      </span>{' '}
                      ←{' '}
                      <span className="tabular-nums">
                        {formatMoney(draft.actualRetailPrice ?? 0, state.currency)}
                      </span>{' '}
                      (خصم{' '}
                      {Math.round(
                        (((draft.compareAtPrice ?? 0) - (draft.actualRetailPrice ?? 0)) /
                          (draft.compareAtPrice ?? 1)) *
                          100
                      )}
                      %)
                    </span>
                    <span className="text-[11px] text-emerald-700 font-semibold">
                      يُطبَّق تلقائياً في طلبات العملاء ✓
                    </span>
                  </div>
                ) : (draft.compareAtPrice ?? 0) < (draft.actualRetailPrice ?? 0) ? (
                  <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-900 font-semibold">
                    تنبيه: «السعر قبل الخصم» أقل من «سعر البيع الفعلي». لتطبيق خصم للعملاء اجعل
                    «سعر البيع الفعلي» هو السعر بعد الخصم و«السعر قبل الخصم» هو السعر الرسمي.
                  </div>
                ) : null
              )}

              {/* Quick Direct Costing (mirrors تكلفة المنتجات sheet — includes خياطة بره properly!) */}
              {draft.fabrics.length === 0 && draft.laborSteps.length === 0 && (
                <div className="pt-3 border-t border-[#F0EFEA] space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[#7B5836]">
                      التكلفة المباشرة السريعة (للموديلات الفردية — يشمل خياطة بره تلقائياً)
                    </span>
                    <span className="text-xs font-bold text-[#1A1A1E] tabular-nums">
                      الإجمالي المباشر:{' '}
                      {formatMoney(
                        (draft.quickFabricCost || 0) +
                          (draft.quickShippingCost || 0) +
                          (draft.quickOverlockCost || 0) +
                          (draft.quickPackagingCost || 0) +
                          (draft.quickSewingCost || 0) +
                          (draft.quickAccessoriesCost || 0),
                        state.currency
                      )}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5">
                    {(
                      [
                        ['quickFabricCost', 'القماش'],
                        ['quickShippingCost', 'الشحن'],
                        ['quickOverlockCost', 'السرفلة'],
                        ['quickPackagingCost', 'الباكيدج'],
                        ['quickSewingCost', 'خياطة بره'],
                        ['quickAccessoriesCost', 'إكسسوارات'],
                      ] as const
                    ).map(([key, label]) => (
                      <div key={key}>
                        <label className="block text-[10px] font-semibold text-[#6E6C66] mb-1">
                          {label}
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="0.5"
                          value={draft[key] ?? 0}
                          onChange={(e) =>
                            setDraft({ ...draft, [key]: Number(e.target.value) })
                          }
                          className="w-full rounded-lg border border-[#E5E3DD] bg-[#FAF9F7] px-2 py-1.5 text-xs tabular-nums focus:outline-none focus:border-[#A67C52]"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* 0. Model Design & Pattern Studio (Gemini AI + Print on Dispatch Slip) */}
            <div className="bg-white rounded-2xl border border-[#E5E3DD] p-4 sm:p-5 space-y-3.5">
              <input
                ref={designUploadInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleDirectUploadDesign(file);
                  e.target.value = '';
                }}
              />

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="flex items-start sm:items-center gap-2 min-w-0">
                  <span className="w-7 h-7 rounded-xl bg-gradient-to-br from-[#F6EFE7] to-[#EDE0D1] border border-[#E6D5C3] text-[#8E6742] flex items-center justify-center shrink-0 mt-0.5 sm:mt-0">
                    <Wand2 className="w-3.5 h-3.5" />
                  </span>
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-[#1A1A1E]">
                      تصميم الموديل والباترون المعتمد (Gemini AI)
                    </h3>
                    <p className="text-[11px] text-[#6E6C66] leading-relaxed">
                      صمّم الموديل بالمحادثة مع الذكاء الاصطناعي أو ارفع صورة التصميم لتُحفظ في
                      الموديل وتُطبع تلقائياً مع إذن التسليم للورشة
                    </p>
                  </div>
                </div>

                <div className="flex flex-col xs:flex-row sm:flex-row items-stretch sm:items-center gap-1.5 w-full sm:w-auto shrink-0">
                  <button
                    type="button"
                    onClick={() => setDesignStudioOpen(true)}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 text-xs font-bold px-3.5 py-2.5 sm:py-1.5 rounded-xl bg-[#1A1A1E] hover:bg-[#2E2E35] text-white transition-colors cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-[#DFB88C] shrink-0" />
                    <span>{draft.designImageUrl ? 'فتح استوديو Gemini للتعديل' : 'فتح استوديو التصميم AI'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={designUploading}
                    onClick={() => designUploadInputRef.current?.click()}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 text-xs font-semibold px-3.5 py-2.5 sm:py-1.5 rounded-xl border border-[#E5E3DD] bg-[#FAF9F7] hover:bg-[#F3EFE8] text-[#4B4A46] transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <Upload className="w-3.5 h-3.5 text-[#A67C52] shrink-0" />
                    <span>{designUploading ? 'جاري الرفع...' : 'رفع صورة جاهزة'}</span>
                  </button>
                </div>
              </div>

              {designError && (
                <div className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs font-semibold text-red-700 break-words">
                  {designError}
                </div>
              )}

              {draft.designImageUrl ? (
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-start bg-[#FAF9F7] border border-[#EAE8E2] rounded-2xl p-3 sm:p-3.5">
                  <div className="sm:col-span-5 md:col-span-4 space-y-2 min-w-0">
                    <div className="relative group rounded-xl overflow-hidden border border-[#E5E3DD] bg-white aspect-[4/3]">
                      <img
                        src={draft.designImageUrl}
                        referrerPolicy="no-referrer"
                        alt={`تصميم ${draft.name}`}
                        onClick={() => setDesignLightboxOpen(true)}
                        className="w-full h-full object-contain bg-white cursor-zoom-in"
                      />
                      <button
                        type="button"
                        onClick={() => setDesignLightboxOpen(true)}
                        aria-label="تكبير التصميم"
                        className="absolute top-2 left-2 p-1.5 rounded-lg bg-[#1A1A1E]/75 hover:bg-[#1A1A1E] text-white opacity-90 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity cursor-pointer"
                      >
                        <Maximize2 className="w-3.5 h-3.5" />
                      </button>
                      <span className="absolute bottom-2 right-2 text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-600/90 text-white">
                        {isGoogleDriveImageUrl(draft.designImageUrl)
                          ? 'Google Drive • يُطبع في الإذن ✓'
                          : 'يُطبع في إذن التسليم ✓'}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {extractGoogleDriveFileUrl(draft.designImageUrl) && (
                        <a
                          href={extractGoogleDriveFileUrl(draft.designImageUrl)!}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center justify-center gap-1 text-[11px] font-semibold px-2.5 py-2 sm:py-1.5 rounded-lg border border-[#E5E3DD] bg-white hover:bg-[#F6EFE7] text-[#8E6742]"
                        >
                          <ExternalLink className="w-3 h-3" />
                          <span>Drive</span>
                        </a>
                      )}
                      <a
                        href={draft.designImageUrl}
                        download={`${(draft.sku || 'DressCode').replace(/[^A-Za-z0-9_-]/g, '_')}_design.webp`}
                        target="_blank"
                        rel="noreferrer"
                        className="flex-1 inline-flex items-center justify-center gap-1 text-[11px] font-semibold px-2.5 py-2 sm:py-1.5 rounded-lg border border-[#E5E3DD] bg-white hover:bg-[#F6EFE7] text-[#4B4A46]"
                      >
                        <Download className="w-3 h-3" />
                        <span>تحميل</span>
                      </a>
                      <button
                        type="button"
                        onClick={() => void handleRemoveDesign()}
                        className="inline-flex items-center justify-center gap-1 text-[11px] font-semibold px-2.5 py-2 sm:py-1.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>إزالة</span>
                      </button>
                    </div>
                  </div>

                  <div className="sm:col-span-7 md:col-span-8 space-y-2 min-w-0">
                    <label className="block text-xs font-bold text-[#1A1A1E]">
                      تفاصيل التصميم وملاحظات الباترون للورشة (تُطبع بجانب الصورة في إذن التسليم)
                    </label>
                    <textarea
                      rows={4}
                      value={draft.designPrompt || ''}
                      onChange={(e) => setDraft({ ...draft, designPrompt: e.target.value })}
                      placeholder="مثال: قصة A-line واسعة، ياقة شال، أكمام بأسورة أزرار مخفية، جيوب جانبية مخفية..."
                      className="w-full rounded-xl border border-[#E5E3DD] bg-white px-3 py-2 text-base sm:text-xs leading-relaxed focus:outline-none focus:border-[#A67C52]"
                    />
                    <p className="text-[11px] text-[#7B5836]">
                      اضغط «حفظ البطاقة» بعد تعديل الملاحظات، وعند إصدار «إذن تسليم» من شاشة أوامر
                      التصنيع ستظهر هذه الصورة والملاحظات تلقائياً داخل الإذن المطبوع.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="rounded-2xl border border-dashed border-[#D9C3AA] bg-[#FBF8F4]/70 px-4 py-5 flex flex-col sm:flex-row items-center justify-between gap-4">
                  <div className="flex items-center gap-3 text-right">
                    <div className="w-11 h-11 rounded-2xl bg-white border border-[#E6D5C3] flex items-center justify-center shrink-0 text-[#A67C52]">
                      <ImagePlus className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="text-xs sm:text-sm font-bold text-[#1A1A1E]">
                        لا يوجد تصميم محفوظ لهذا الموديل بعد
                      </div>
                      <p className="text-[11px] text-[#6E6C66] mt-0.5 leading-relaxed">
                        تحدث مع <strong>Gemini AI</strong> مباشرة داخل الموديل لتصميم القطعة أو رسم
                        الباترون الفني، واحفظ الصورة بنقرة واحدة لتظهر في إذن التسليم للورشة.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDesignStudioOpen(true)}
                    className="shrink-0 inline-flex items-center gap-1.5 text-xs font-bold px-4 py-2.5 rounded-xl bg-[#A67C52] hover:bg-[#8E6742] text-white shadow-xs transition-colors cursor-pointer"
                  >
                    <Sparkles className="w-4 h-4" />
                    <span>ابدأ التصميم الآن مع Gemini</span>
                  </button>
                </div>
              )}
            </div>

            {/* 1. Fabrics Section */}
            <div className="bg-white rounded-2xl border border-[#E5E3DD] p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Layers className="w-4 h-4 text-[#A67C52]" />
                  <h3 className="text-sm font-bold text-[#1A1A1E]">
                    1. استهلاك الأقمشة والهالك
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={addFabricLine}
                  disabled={state.fabrics.length === 0}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#8E6742] bg-[#F6EFE7] hover:bg-[#EDE0D1] px-3 py-1.5 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" />
                  إضافة قماش
                </button>
              </div>

              <div className="space-y-2.5">
                {draft.fabrics.map((line) => {
                  const fabric = state.fabrics.find((f) => f.id === line.fabricId);
                  const lineCost = getFabricLineCost(line, state.fabrics);
                  return (
                    <div
                      key={line.id}
                      className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center bg-[#FAF9F7] border border-[#EAE8E2] rounded-xl p-3"
                    >
                      <div className="sm:col-span-5">
                        <label className="block text-[10px] text-[#6E6C66] mb-1">
                          القماش
                        </label>
                        <select
                          value={line.fabricId}
                          onChange={(e) =>
                            updateFabricLine(line.id, { fabricId: e.target.value })
                          }
                          className="w-full rounded-lg border border-[#E5E3DD] bg-white px-2.5 py-1.5 text-xs focus:outline-none focus:border-[#A67C52]"
                        >
                          {state.fabrics.map((f) => (
                            <option key={f.id} value={f.id}>
                              {f.name} ({formatMoney(f.pricePerUnit, state.currency)}/
                              {FABRIC_UNIT_LABELS[f.unit]})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="sm:col-span-2">
                        <label className="block text-[10px] text-[#6E6C66] mb-1">
                          الاستهلاك ({fabric ? FABRIC_UNIT_LABELS[fabric.unit] : 'متر'})
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="0.05"
                          value={line.consumption}
                          onChange={(e) =>
                            updateFabricLine(line.id, {
                              consumption: Number(e.target.value),
                            })
                          }
                          className="w-full rounded-lg border border-[#E5E3DD] bg-white px-2.5 py-1.5 text-xs tabular-nums focus:outline-none focus:border-[#A67C52]"
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <label className="block text-[10px] text-[#6E6C66] mb-1">
                          الهالك (%)
                        </label>
                        <input
                          type="number"
                          min="0"
                          max="50"
                          step="0.5"
                          value={line.wastePct}
                          onChange={(e) =>
                            updateFabricLine(line.id, {
                              wastePct: Number(e.target.value),
                            })
                          }
                          className="w-full rounded-lg border border-[#E5E3DD] bg-white px-2.5 py-1.5 text-xs tabular-nums focus:outline-none focus:border-[#A67C52]"
                        />
                      </div>

                      <div className="sm:col-span-2 text-left sm:text-center">
                        <div className="text-[10px] text-[#6E6C66]">التكلفة بالهالك</div>
                        <div className="text-xs font-bold text-[#8E6742] tabular-nums mt-0.5">
                          {formatMoney(lineCost, state.currency)}
                        </div>
                      </div>

                      <div className="sm:col-span-1 flex justify-end">
                        <button
                          type="button"
                          onClick={() => removeFabricLine(line.id)}
                          aria-label="حذف سطر القماش"
                          className="p-1.5 rounded-lg text-[#9C9990] hover:text-red-600 hover:bg-red-50 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
                {draft.fabrics.length === 0 && (
                  <p className="text-xs text-[#6E6C66] py-3 text-center bg-[#FAF9F7] rounded-xl">
                    لم يتم إضافة أقمشة لهذا الموديل بعد.
                  </p>
                )}
              </div>
            </div>

            {/* 2. Trims & Accessories Section */}
            {(() => {
              const autoTrims = getAutoIncludedTrimsForModel(draft, state.trims);
              const autoTrimsTotal = autoTrims.reduce(
                (sum, item) => sum + getTrimLineCost(item, state.trims),
                0
              );
              return (
                <div className="bg-white rounded-2xl border border-[#E5E3DD] p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <PackageOpen className="w-4 h-4 text-[#A67C52]" />
                      <h3 className="text-sm font-bold text-[#1A1A1E]">
                        2. الكلف والإكسسوارات والتغليف
                      </h3>
                    </div>
                    <button
                      type="button"
                      onClick={addTrimLine}
                      disabled={state.trims.length === 0}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#8E6742] bg-[#F6EFE7] hover:bg-[#EDE0D1] px-3 py-1.5 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      إضافة كلفة / إكسسوار
                    </button>
                  </div>

                  {/* Auto-Included Standard Trims Card */}
                  {autoTrims.length > 0 && (
                    <div className="rounded-xl border border-[#E6D5C3] bg-[#FBF8F4] p-3.5 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 text-xs font-bold text-[#7B5836]">
                          <Sparkles className="w-3.5 h-3.5 text-[#A67C52] shrink-0" />
                          <span>
                            بنود أساسية مُحتسبة تلقائياً في التكلفة ({autoTrims.length}{' '}
                            {autoTrims.length === 1 ? 'بند' : 'بنود'})
                          </span>
                        </div>
                        <span className="text-xs font-extrabold text-[#8E6742] bg-white border border-[#E6D5C3] px-2.5 py-0.5 rounded-full tabular-nums">
                          +{formatMoney(autoTrimsTotal, state.currency)} / قطعة
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {autoTrims.map((item) => {
                          const trim = state.trims.find((t) => t.id === item.trimId);
                          if (!trim) return null;
                          const lineCost = getTrimLineCost(item, state.trims);
                          return (
                            <div
                              key={item.id}
                              className="flex items-center justify-between gap-2 bg-white border border-[#EDE3D7] rounded-lg px-3 py-2 text-xs"
                            >
                              <div className="min-w-0">
                                <div className="font-semibold text-[#1A1A1E] truncate">
                                  {trim.name}
                                </div>
                                <div className="text-[11px] text-[#6E6C66] tabular-nums">
                                  {formatNumber(item.quantity, 2)} {trim.unitLabel} ×{' '}
                                  {formatMoney(getTrimUnitCost(trim), state.currency)}
                                </div>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <span className="font-bold text-[#8E6742] tabular-nums">
                                  {formatMoney(lineCost, state.currency)}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => overrideAutoTrim(trim.id, item.quantity)}
                                  title="تخصيص الكمية أو استثناء هذا البند لهذا الموديل فقط (ضع 0 للاستثناء)"
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-semibold text-[#6E6C66] bg-[#FAF9F7] border border-[#E5E3DD] hover:border-[#A67C52] hover:text-[#8E6742] transition-colors cursor-pointer"
                                >
                                  <SlidersHorizontal className="w-3 h-3" />
                                  <span>تخصيص</span>
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      <p className="text-[11px] text-[#7B5836]/80">
                        تُدار البنود التلقائية من شاشة <strong>الخامات والكلف ← الكلف والإكسسوارات</strong>. اضغط «تخصيص» إذا أردت تعديل كمية بند أو استثناءه (بوضع 0) لهذا الموديل فقط.
                      </p>
                    </div>
                  )}

                  {/* Explicit / Model-Specific Trims */}
                  <div className="space-y-2.5">
                    {draft.trims.map((line) => {
                      const trim = state.trims.find((t) => t.id === line.trimId);
                      const lineCost = getTrimLineCost(line, state.trims);
                      const isOverridingAuto = Boolean(trim?.autoIncludeInBom);
                      return (
                        <div
                          key={line.id}
                          className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center bg-[#FAF9F7] border border-[#EAE8E2] rounded-xl p-3"
                        >
                          <div className="sm:col-span-6">
                            <div className="flex items-center justify-between gap-2 mb-1">
                              <label className="block text-[10px] text-[#6E6C66]">
                                الكلفة / الإكسسوار
                              </label>
                              {isOverridingAuto && (
                                <span className="text-[10px] font-semibold text-[#8E6742] bg-[#F6EFE7] px-1.5 py-0.5 rounded">
                                  {line.quantity === 0
                                    ? 'مُستثنى لهذا الموديل'
                                    : 'تخصيص لبند تلقائي'}
                                </span>
                              )}
                            </div>
                            <select
                              value={line.trimId}
                              onChange={(e) =>
                                updateTrimLine(line.id, { trimId: e.target.value })
                              }
                              className="w-full rounded-lg border border-[#E5E3DD] bg-white px-2.5 py-1.5 text-xs focus:outline-none focus:border-[#A67C52]"
                            >
                              {state.trims.map((t) => (
                                <option key={t.id} value={t.id}>
                                  {t.name}
                                  {t.autoIncludeInBom ? ' (تلقائي)' : ''} (
                                  {formatMoney(getTrimUnitCost(t), state.currency)}/
                                  {t.unitLabel})
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="sm:col-span-3">
                            {(() => {
                              const isMeterTrim =
                                trim?.purchaseUnit === 'meter' || trim?.unitLabel === 'متر';
                              return (
                                <>
                                  <label className="block text-[10px] text-[#6E6C66] mb-1">
                                    الكمية للقطعة ({trim?.unitLabel || 'وحدة'})
                                  </label>
                                  <input
                                    type="number"
                                    min="0"
                                    step={isMeterTrim ? 'any' : '1'}
                                    inputMode={isMeterTrim ? 'decimal' : 'numeric'}
                                    pattern={isMeterTrim ? undefined : '[0-9]*'}
                                    value={line.quantity}
                                    onKeyDown={
                                      isMeterTrim ? blockInvalidDecimalKey : blockNonIntegerKey
                                    }
                                    onChange={(e) =>
                                      updateTrimLine(line.id, {
                                        quantity: isMeterTrim
                                          ? toDecimalQty(e.target.value, 0, 3)
                                          : toWholeQty(e.target.value, 0),
                                      })
                                    }
                                    className="w-full rounded-lg border border-[#E5E3DD] bg-white px-2.5 py-1.5 text-xs tabular-nums focus:outline-none focus:border-[#A67C52]"
                                  />
                                </>
                              );
                            })()}
                          </div>

                          <div className="sm:col-span-2 text-left sm:text-center">
                            <div className="text-[10px] text-[#6E6C66]">الإجمالي</div>
                            <div className="text-xs font-bold text-[#8E6742] tabular-nums mt-0.5">
                              {formatMoney(lineCost, state.currency)}
                            </div>
                          </div>

                          <div className="sm:col-span-1 flex justify-end">
                            <button
                              type="button"
                              onClick={() => removeTrimLine(line.id)}
                              aria-label="حذف سطر الكلفة"
                              className="p-1.5 rounded-lg text-[#9C9990] hover:text-red-600 hover:bg-red-50 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                    {draft.trims.length === 0 && (
                      <p className="text-xs text-[#6E6C66] py-3 text-center bg-[#FAF9F7] rounded-xl">
                        {autoTrims.length > 0
                          ? 'لا توجد كلف إضافية خاصة بهذا الموديل (مثل الزراير أو السوست) — البنود التلقائية أعلاه مُحتسبة بالفعل.'
                          : 'لم يتم إضافة كلف أو تيكت DressCode لهذا الموديل بعد.'}
                      </p>
                    )}
                  </div>
                </div>
              );
            })()}

            {/* 3. Outsourced Labor Steps Section */}
            <div className="bg-white rounded-2xl border border-[#E5E3DD] p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Hammer className="w-4 h-4 text-[#A67C52]" />
                  <h3 className="text-sm font-bold text-[#1A1A1E]">
                    3. مراحل التشغيل والعمالة الخارجية
                  </h3>
                </div>

                <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                  <select
                    defaultValue=""
                    onChange={(e) => {
                      if (e.target.value) {
                        addLaborFromCatalog(e.target.value);
                        e.target.value = '';
                      }
                    }}
                    className="w-full sm:w-auto max-w-full min-w-0 flex-1 sm:flex-initial rounded-lg border border-[#E5E3DD] bg-[#FAF9F7] px-2.5 py-2 sm:py-1.5 text-xs text-[#1A1A1E] focus:outline-none focus:border-[#A67C52]"
                  >
                    <option value="">+ إضافة من دليل الورش...</option>
                    {state.operations.map((op) => (
                      <option key={op.id} value={op.id}>
                        {op.name}
                        {op.suppliedMaterials && op.suppliedMaterials.length > 0
                          ? ` [+ ${op.suppliedMaterials.length} خامات من الورشة]`
                          : ''}{' '}
                        — {op.workshopName} (
                        {formatMoney(getLaborStepUnitCost(op), state.currency)})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => addLaborFromCatalog('')}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-1 text-xs font-semibold text-[#8E6742] bg-[#F6EFE7] hover:bg-[#EDE0D1] px-3 py-2 sm:py-1.5 rounded-lg transition-colors cursor-pointer shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    مرحلة مخصصة
                  </button>
                </div>
              </div>

              <div className="space-y-2.5">
                {draft.laborSteps.map((step) => {
                  const unitCost = getLaborStepUnitCost(step);
                  return (
                    <div
                      key={step.id}
                      className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center bg-[#FAF9F7] border border-[#EAE8E2] rounded-xl p-3"
                    >
                      <div className="sm:col-span-3">
                        <label className="block text-[10px] text-[#6E6C66] mb-1">
                          المرحلة
                        </label>
                        <input
                          type="text"
                          value={step.name}
                          onChange={(e) =>
                            updateLaborLine(step.id, { name: e.target.value })
                          }
                          className="w-full rounded-lg border border-[#E5E3DD] bg-white px-2.5 py-1.5 text-xs focus:outline-none focus:border-[#A67C52]"
                        />
                      </div>

                      <div className="sm:col-span-3">
                        <label className="block text-[10px] text-[#6E6C66] mb-1">
                          الورشة / العامل
                        </label>
                        <input
                          type="text"
                          value={step.workshopName}
                          onChange={(e) =>
                            updateLaborLine(step.id, { workshopName: e.target.value })
                          }
                          className="w-full rounded-lg border border-[#E5E3DD] bg-white px-2.5 py-1.5 text-xs focus:outline-none focus:border-[#A67C52]"
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <label className="block text-[10px] text-[#6E6C66] mb-1">
                          {step.billingType === 'per_batch' ? 'تكلفة الباتش' : 'تكلفة القطعة'}
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="0.5"
                          value={step.cost}
                          onChange={(e) =>
                            updateLaborLine(step.id, { cost: Number(e.target.value) })
                          }
                          className="w-full rounded-lg border border-[#E5E3DD] bg-white px-2.5 py-1.5 text-xs tabular-nums focus:outline-none focus:border-[#A67C52]"
                        />
                      </div>

                      <div className="sm:col-span-1">
                        <label className="block text-[10px] text-[#6E6C66] mb-1">
                          العدد
                        </label>
                        <input
                          type="number"
                          min="1"
                          step="1"
                          inputMode="numeric"
                          pattern="[0-9]*"
                          disabled={step.billingType === 'per_piece'}
                          value={step.billingType === 'per_batch' ? step.batchSize : 1}
                          onKeyDown={blockNonIntegerKey}
                          onChange={(e) =>
                            updateLaborLine(step.id, {
                              batchSize: toWholeQty(e.target.value, 1),
                            })
                          }
                          className="w-full rounded-lg border border-[#E5E3DD] bg-white px-2 py-1.5 text-xs tabular-nums disabled:bg-[#F0EFEA] disabled:text-[#9C9990]"
                        />
                      </div>

                      <div className="sm:col-span-2 text-left sm:text-center">
                        <div className="text-[10px] text-[#6E6C66]">للقطعة</div>
                        <div className="text-xs font-bold text-[#8E6742] tabular-nums mt-0.5">
                          {formatMoney(unitCost, state.currency)}
                        </div>
                      </div>

                      <div className="sm:col-span-1 flex justify-end">
                        <button
                          type="button"
                          onClick={() => removeLaborLine(step.id)}
                          aria-label="حذف مرحلة التشغيل"
                          className="p-1.5 rounded-lg text-[#9C9990] hover:text-red-600 hover:bg-red-50 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
                {draft.laborSteps.length === 0 && (
                  <p className="text-xs text-[#6E6C66] py-3 text-center bg-[#FAF9F7] rounded-xl">
                    لم يتم إضافة مراحل تشغيل خارجي لهذا الموديل بعد.
                  </p>
                )}
              </div>
            </div>

            {/* Live Cost Card Summary */}
            {liveCost && (
              <div className="bg-[#1A1A1E] text-white rounded-2xl p-4 sm:p-6 shadow-md">
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 sm:gap-4 items-center">
                  <div>
                    <div className="text-[11px] text-[#B4B2AA]">الخامات والكلف</div>
                    <div className="text-sm sm:text-base font-bold tabular-nums mt-0.5">
                      {formatMoney(liveCost.directMaterialCost, state.currency)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[#B4B2AA]">التشغيل الخارجي</div>
                    <div className="text-sm sm:text-base font-bold tabular-nums mt-0.5">
                      {formatMoney(liveCost.directLaborCost, state.currency)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[#B4B2AA]">غير المباشرة</div>
                    <div className="text-sm sm:text-base font-bold tabular-nums mt-0.5">
                      {formatMoney(liveCost.indirectOverheadCost, state.currency)}
                    </div>
                  </div>
                  <div className="sm:border-r sm:border-white/15 sm:pr-4">
                    <div className="text-[11px] text-[#D4B896]">التكلفة الإجمالية</div>
                    <div className="text-base sm:text-lg font-extrabold tabular-nums mt-0.5 text-white">
                      {formatMoney(liveCost.totalUnitCost, state.currency)}
                    </div>
                  </div>
                  <div className="col-span-2 sm:col-span-1 bg-[#A67C52] rounded-xl p-3 text-center">
                    <div className="text-[11px] text-white/90">
                      سعر البيع المقترح (+{formatNumber(draft.targetMarginPct, 0)}%)
                    </div>
                    <div className="text-lg font-extrabold tabular-nums mt-0.5">
                      {formatMoney(liveCost.suggestedRetailPrice, state.currency)}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Bottom Save Bar */}
            <div className="bg-white rounded-2xl border border-[#E5E3DD] px-4 sm:px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-[#6E6C66]">
                الموديل: <span className="font-bold text-[#1A1A1E]">{draft.name || 'موديل جديد'}</span>
                {draft.sku && <span className="font-mono mr-1.5">({draft.sku})</span>}
              </div>
              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto justify-end">
                <button
                  type="button"
                  onClick={() => openModelInCalculator(draft.id)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold px-3.5 py-2.5 rounded-xl bg-[#FAF9F7] hover:bg-[#F3F2EE] text-[#1A1A1E] border border-[#E5E3DD] cursor-pointer"
                >
                  <Calculator className="w-3.5 h-3.5 text-[#A67C52]" />
                  <span>حاسبة التسعير</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    saveModel(draft);
                    openProductionForModel(draft.id);
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-bold px-3.5 py-2.5 rounded-xl bg-[#F6EFE7] hover:bg-[#EDE0D1] text-[#8E6742] border border-[#E6D5C3] cursor-pointer transition-colors"
                >
                  <Factory className="w-3.5 h-3.5" />
                  <span>إصدار أمر تصنيع لهذا الموديل ←</span>
                </button>
                <button
                  id="btn-save-model-bottom"
                  type="button"
                  onClick={handleSave}
                  className="inline-flex items-center justify-center gap-1.5 text-xs font-bold px-5 py-2.5 rounded-xl bg-[#1A1A1E] hover:bg-[#2E2E35] text-white transition-colors cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5 text-[#BD956D]" />
                  <span>{savedToast ? 'تم الحفظ ✓' : 'حفظ البطاقة'}</span>
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      {draft && (
        <ModelDesignStudioModal
          key={draft.id}
          open={designStudioOpen}
          onClose={() => setDesignStudioOpen(false)}
          modelId={draft.id}
          modelContext={designContext}
          currentDesignImageUrl={draft.designImageUrl}
          currentDesignPrompt={draft.designPrompt}
          cloudConnected={cloudConnected}
          onSaveDesignToModel={handleSaveDesignFromStudio}
        />
      )}

      {designLightboxOpen && draft?.designImageUrl && (
        <div
          className="fixed inset-0 z-[75] bg-black/90 flex items-center justify-center p-3 sm:p-4 overscroll-none touch-none"
          onClick={() => setDesignLightboxOpen(false)}
        >
          <button
            type="button"
            onClick={() => setDesignLightboxOpen(false)}
            aria-label="إغلاق المعاينة"
            className="absolute top-[max(1rem,env(safe-area-inset-top))] left-4 p-2.5 rounded-full bg-white/15 hover:bg-white/25 text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={draft.designImageUrl}
            referrerPolicy="no-referrer"
            alt={`تصميم ${draft.name}`}
            className="max-w-full max-h-[85dvh] rounded-2xl bg-white shadow-2xl object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
};
