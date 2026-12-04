import { CURRENCIES } from '../types/erp';
import type {
  CurrencyCode,
  Fabric,
  ModelCostBreakdown,
  ModelFabricItem,
  ModelLaborItem,
  ModelTrimItem,
  ModelVariant,
  OverheadConfig,
  ProductModel,
  TrimAccessory,
  TrimPurchaseUnit,
} from '../types/erp';

export function getTrimUnitCost(trim: TrimAccessory): number {
  const divisor = trim.unitsPerPack > 0 ? trim.unitsPerPack : 1;
  return trim.packPrice / divisor;
}

export function getLaborStepUnitCost(step: {
  billingType: 'per_piece' | 'per_batch';
  cost: number;
  batchSize: number;
}): number {
  if (step.billingType === 'per_batch') {
    const batch = step.batchSize > 0 ? step.batchSize : 1;
    return step.cost / batch;
  }
  return step.cost;
}

export function getFabricLineCost(
  item: ModelFabricItem,
  fabrics: Fabric[]
): number {
  const fabric = fabrics.find((f) => f.id === item.fabricId);
  if (!fabric) return 0;
  const effectiveQty = item.consumption * (1 + (item.wastePct || 0) / 100);
  return effectiveQty * fabric.pricePerUnit;
}

export interface EffectiveModelTrimItem extends ModelTrimItem {
  isAuto: boolean;
}

/**
 * Returns trims flagged as `autoIncludeInBom` that are not already explicitly
 * listed (or overridden) in `model.trims`.
 */
export function getAutoIncludedTrimsForModel(
  model: ProductModel,
  trims: TrimAccessory[]
): EffectiveModelTrimItem[] {
  const explicitIds = new Set(model.trims.map((item) => item.trimId));
  return trims
    .filter((t) => Boolean(t.autoIncludeInBom) && !explicitIds.has(t.id))
    .map((t) => ({
      id: `auto-${t.id}`,
      trimId: t.id,
      quantity: t.defaultQtyPerPiece != null ? Number(t.defaultQtyPerPiece) : 1,
      isAuto: true,
    }));
}

/**
 * Combines explicit model trims with auto-included standard trims (no double counting).
 */
export function getEffectiveModelTrims(
  model: ProductModel,
  trims: TrimAccessory[]
): EffectiveModelTrimItem[] {
  const explicit: EffectiveModelTrimItem[] = model.trims.map((item) => ({
    ...item,
    isAuto: false,
  }));
  return [...explicit, ...getAutoIncludedTrimsForModel(model, trims)];
}

export function getTrimLineCost(
  item: ModelTrimItem,
  trims: TrimAccessory[]
): number {
  const trim = trims.find((t) => t.id === item.trimId);
  if (!trim) return 0;
  return item.quantity * getTrimUnitCost(trim);
}

export function getTotalMonthlyOverhead(overhead: OverheadConfig): number {
  return overhead.items.reduce((sum, item) => sum + (Number(item.monthlyAmount) || 0), 0);
}

export function getOverheadPerPiece(overhead: OverheadConfig): number {
  const total = getTotalMonthlyOverhead(overhead);
  const volume = overhead.estimatedMonthlyVolume > 0 ? overhead.estimatedMonthlyVolume : 1;
  return total / volume;
}

/**
 * Calculates full cost breakdown for a ProductModel.
 * targetMarginPct is applied as Profit Margin on Retail Price when pricingMode === 'margin',
 * or Markup on Cost when pricingMode === 'markup'. Default is markup-on-cost for apparel ERP clarity,
 * with effective margin on retail price also returned.
 */
export function getQuickDirectMaterialCost(model: ProductModel): number {
  return (
    (Number(model.quickFabricCost) || 0) +
    (Number(model.quickShippingCost) || 0) +
    (Number(model.quickPackagingCost) || 0) +
    (Number(model.quickAccessoriesCost) || 0)
  );
}

export function getQuickDirectLaborCost(model: ProductModel): number {
  return (
    (Number(model.quickOverlockCost) || 0) +
    (Number(model.quickSewingCost) || 0)
  );
}

export function calculateModelCost(
  model: ProductModel,
  fabrics: Fabric[],
  trims: TrimAccessory[],
  overhead: OverheadConfig,
  overrideMarginPct?: number,
  pricingMode: 'markup' | 'margin' = 'markup'
): ModelCostBreakdown {
  const hasBomMaterials = model.fabrics.length > 0 || model.trims.length > 0;
  const useQuickMaterials = !hasBomMaterials && getQuickDirectMaterialCost(model) > 0;

  const fabricCost = useQuickMaterials
    ? (Number(model.quickFabricCost) || 0) + (Number(model.quickShippingCost) || 0)
    : model.fabrics.reduce((sum, item) => sum + getFabricLineCost(item, fabrics), 0);

  const effectiveTrims = getEffectiveModelTrims(model, trims);
  const trimCost = useQuickMaterials
    ? (Number(model.quickPackagingCost) || 0) + (Number(model.quickAccessoriesCost) || 0)
    : effectiveTrims.reduce((sum, item) => sum + getTrimLineCost(item, trims), 0);

  const directMaterialCost = fabricCost + trimCost;

  const hasBomLabor = model.laborSteps.length > 0;
  const directLaborCost = hasBomLabor
    ? model.laborSteps.reduce(
        (sum, step: ModelLaborItem) => sum + getLaborStepUnitCost(step),
        0
      )
    : getQuickDirectLaborCost(model);

  const indirectOverheadCost = getOverheadPerPiece(overhead);
  const totalUnitCost = directMaterialCost + directLaborCost + indirectOverheadCost;

  const marginPct =
    overrideMarginPct !== undefined ? overrideMarginPct : model.targetMarginPct;

  let suggestedRetailPrice = totalUnitCost;
  if (pricingMode === 'margin') {
    const safePct = Math.min(Math.max(marginPct, 0), 95);
    suggestedRetailPrice = totalUnitCost / (1 - safePct / 100);
  } else {
    suggestedRetailPrice = totalUnitCost * (1 + Math.max(marginPct, 0) / 100);
  }

  const profitPerPiece = suggestedRetailPrice - totalUnitCost;
  const effectiveMarginOnPricePct =
    suggestedRetailPrice > 0 ? (profitPerPiece / suggestedRetailPrice) * 100 : 0;

  return {
    fabricCost,
    trimCost,
    directMaterialCost,
    directLaborCost,
    indirectOverheadCost,
    totalUnitCost,
    suggestedRetailPrice,
    profitPerPiece,
    effectiveMarginOnPricePct,
  };
}

/**
 * Resolves the active customer-facing selling price and discount metadata for a
 * model variant. Always prefers the model's `actualRetailPrice` when set (> 0)
 * so price changes / discounts saved on the model card immediately propagate
 * into Sales Orders, Finished Goods, and Reports without stale variant prices.
 */
export function getEffectiveVariantPrice(
  model: Pick<ProductModel, 'actualRetailPrice' | 'compareAtPrice'>,
  variant?: Pick<ModelVariant, 'retailPrice'> | null
): {
  sellingPrice: number;
  compareAtPrice: number;
  hasDiscount: boolean;
  discountAmount: number;
  discountPct: number;
} {
  const modelActual = Math.max(0, Number(model.actualRetailPrice) || 0);
  const variantPrice = Math.max(0, Number(variant?.retailPrice) || 0);
  const sellingPrice = modelActual > 0 ? modelActual : variantPrice;
  const compareAtPrice = Math.max(0, Number(model.compareAtPrice) || 0);
  const hasDiscount = sellingPrice > 0 && compareAtPrice > sellingPrice;
  const discountAmount = hasDiscount
    ? Math.round((compareAtPrice - sellingPrice) * 100) / 100
    : 0;
  const discountPct = hasDiscount
    ? Math.round((discountAmount / compareAtPrice) * 100)
    : 0;

  return {
    sellingPrice,
    compareAtPrice,
    hasDiscount,
    discountAmount,
    discountPct,
  };
}

export function formatMoney(amount: number, currency: CurrencyCode): string {
  const cfg = CURRENCIES[currency] || CURRENCIES.EGP;
  const safe = Number.isFinite(amount) ? amount : 0;
  const rounded = Math.round(safe * 100) / 100;
  const normalized = Object.is(rounded, -0) ? 0 : rounded;
  const formatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(normalized);
  return `${formatted} ${cfg.symbol}`;
}

export function formatNumber(value: number, decimals = 2): string {
  const safe = Number.isFinite(value) ? value : 0;
  const factor = Math.pow(10, Math.max(0, decimals));
  const rounded = Math.round(safe * factor) / factor;
  const normalized = Object.is(rounded, -0) ? 0 : rounded;
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: decimals,
  }).format(normalized);
}

export const PURCHASE_UNIT_LABELS: Record<TrimPurchaseUnit, string> = {
  piece: 'قطعة',
  meter: 'متر',
  dozen: 'دستة (12)',
  roll: 'لفة / رول',
  pack: 'عبوة / باكت',
  box: 'علبة / كرتونة',
  cone: 'بكرة / كون',
  weight: 'بالوزن',
};

export const FABRIC_UNIT_LABELS = {
  meter: 'متر',
  kg: 'كيلو',
} as const;

export const OVERHEAD_CATEGORY_LABELS = {
  rent: 'إيجار ومقر',
  utilities: 'كهرباء ومرافق',
  maintenance: 'صيانة ماكينات',
  marketing: 'تسويق وإعلانات',
  shipping: 'خامات شحن وتغليف',
  other: 'مصاريف إدارية أخرى',
} as const;

/** Block decimal point, comma, exponent, and sign keys on integer-only quantity inputs */
export function blockNonIntegerKey(e: { key: string; preventDefault: () => void }): void {
  if (e.key === '.' || e.key === ',' || e.key === 'e' || e.key === 'E' || e.key === '+' || e.key === '-') {
    e.preventDefault();
  }
}

/** Block exponent, sign, and comma keys while allowing decimal point '.' for fabric quantities (e.g. 4.5m) */
export function blockInvalidDecimalKey(e: { key: string; preventDefault: () => void }): void {
  if (e.key === 'e' || e.key === 'E' || e.key === '+' || e.key === '-' || e.key === ',') {
    e.preventDefault();
  }
}

/** Sanitize any pasted or typed quantity into a non-negative whole integer */
export function toWholeQty(value: string | number, min = 0): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.trunc(n));
}

/** Sanitize any pasted or typed fabric quantity into a non-negative decimal (up to 3 decimal places) */
export function toDecimalQty(value: string | number, min = 0, decimals = 3): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return min;
  const factor = Math.pow(10, decimals);
  const rounded = Math.round(n * factor) / factor;
  return Math.max(min, rounded);
}
