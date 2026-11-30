-- ============================================================================
-- DressCode ERP — Migration 025: Egypt Timezone (Africa/Cairo) Date Defaults
-- Target: PostgreSQL 15+ / Supabase (100% idempotent)
-- ============================================================================
-- Supabase PostgreSQL runs in UTC by default, so `CURRENT_DATE` rolls over at
-- 02:00 / 03:00 AM Egypt time (Africa/Cairo, UTC+2 / UTC+3 DST).
--
-- This migration:
-- 1) Adds helper function `cairo_today()` returning `(NOW() AT TIME ZONE 'Africa/Cairo')::DATE`.
-- 2) Updates all DATE column defaults across ERP tables to use Africa/Cairo:
--    - purchase_orders.order_date
--    - sales_orders.order_date
--    - financial_transactions.tx_date
--    - expenses.expense_date
--    - partner_contributions.contribution_date
-- 3) Updates RPC functions that previously inserted UTC `CURRENT_DATE`
--    (`record_workshop_payment`, `update_production_order`, `record_supplier_payment`)
--    to record Egypt local calendar dates instead.
-- ============================================================================

-- 1) Helper function: current calendar date in Africa/Cairo
CREATE OR REPLACE FUNCTION cairo_today()
RETURNS DATE
LANGUAGE sql
STABLE
AS $$
  SELECT (NOW() AT TIME ZONE 'Africa/Cairo')::DATE;
$$;

-- 2) Update DATE column defaults on all ERP tables (idempotent & existence-checked)
DO $$
BEGIN
  IF to_regclass('public.purchase_orders') IS NOT NULL THEN
    ALTER TABLE purchase_orders
      ALTER COLUMN order_date SET DEFAULT (NOW() AT TIME ZONE 'Africa/Cairo')::DATE;
  END IF;

  IF to_regclass('public.sales_orders') IS NOT NULL THEN
    ALTER TABLE sales_orders
      ALTER COLUMN order_date SET DEFAULT (NOW() AT TIME ZONE 'Africa/Cairo')::DATE;
  END IF;

  IF to_regclass('public.financial_transactions') IS NOT NULL THEN
    ALTER TABLE financial_transactions
      ALTER COLUMN tx_date SET DEFAULT (NOW() AT TIME ZONE 'Africa/Cairo')::DATE;
  END IF;

  IF to_regclass('public.expenses') IS NOT NULL THEN
    ALTER TABLE expenses
      ALTER COLUMN expense_date SET DEFAULT (NOW() AT TIME ZONE 'Africa/Cairo')::DATE;
  END IF;

  IF to_regclass('public.partner_contributions') IS NOT NULL THEN
    ALTER TABLE partner_contributions
      ALTER COLUMN contribution_date SET DEFAULT (NOW() AT TIME ZONE 'Africa/Cairo')::DATE;
  END IF;
END;
$$;

-- 3a) Update record_workshop_payment to stamp Cairo date on cashbox outflow
CREATE OR REPLACE FUNCTION record_workshop_payment(
  p_prod_id UUID,
  p_amount NUMERIC,
  p_payment_method TEXT DEFAULT 'كاش',
  p_notes TEXT DEFAULT NULL
)
RETURNS VOID AS $$
DECLARE
  v_prod production_orders%ROWTYPE;
  v_label TEXT;
BEGIN
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'مبلغ الدفعة للورشة يجب أن يكون أكبر من صفر';
  END IF;

  SELECT * INTO v_prod FROM production_orders WHERE id = p_prod_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'أمر التصنيع % غير موجود', p_prod_id;
  END IF;

  -- Increment paid_to_workshop on the production batch
  UPDATE production_orders
  SET paid_to_workshop = paid_to_workshop + ROUND(p_amount, 2)
  WHERE id = p_prod_id;

  -- If the batch was already completed and accrued to workshop balance_payable, reduce the payable
  IF v_prod.status = 'completed' AND v_prod.workshop_id IS NOT NULL THEN
    UPDATE workshops
    SET balance_payable = GREATEST(balance_payable - ROUND(p_amount, 2), 0)
    WHERE id = v_prod.workshop_id;
  END IF;

  v_label := COALESCE(
    NULLIF(TRIM(p_notes), ''),
    CASE
      WHEN v_prod.status = 'completed' THEN 'سداد مستحقات الورشة — '
      ELSE 'دفعة تحت الحساب للورشة — '
    END || COALESCE(NULLIF(v_prod.workshop_name, ''), 'ورشة خارجية') || ' (' || v_prod.batch_number || ')'
  );

  -- Log in financial_transactions ledger
  INSERT INTO financial_transactions (
    tx_type, amount, workshop_id, reference_type, reference_id, payment_method, notes
  ) VALUES (
    'workshop_payout',
    ROUND(p_amount, 2),
    v_prod.workshop_id,
    'production_order',
    p_prod_id,
    COALESCE(NULLIF(p_payment_method, ''), 'كاش'),
    v_label
  );

  -- Deduct from live Cashbox (expenses table with is_raw_material_purchase = TRUE so P&L does NOT double-count COGS)
  IF to_regclass('public.expenses') IS NOT NULL THEN
    INSERT INTO expenses (
      expense_date, title, category, is_raw_material_purchase, amount, payment_method, notes
    ) VALUES (
      (NOW() AT TIME ZONE 'Africa/Cairo')::DATE,
      v_label,
      'خامات',
      TRUE,
      ROUND(p_amount, 2),
      COALESCE(NULLIF(p_payment_method, ''), 'كاش'),
      'تشغيلة ' || v_prod.batch_number
    );
  END IF;
END;
$$ LANGUAGE plpgsql;

-- 3b) Update update_production_order to stamp Cairo date when re-logging workshop payout in cashbox
CREATE OR REPLACE FUNCTION update_production_order(
  p_prod_id UUID,
  p_model_id UUID DEFAULT NULL,
  p_workshop_id UUID DEFAULT NULL,
  p_workshop_name TEXT DEFAULT '',
  p_agreed_labor_total NUMERIC DEFAULT 0,
  p_notes TEXT DEFAULT NULL,
  p_variants JSONB DEFAULT NULL,
  p_paid_to_workshop NUMERIC DEFAULT NULL
)
RETURNS VOID AS $$
DECLARE
  v_prod production_orders%ROWTYPE;
  v_target_model_id UUID;
  v_new_workshop_name TEXT;
  v_new_labor NUMERIC(14, 2);
  v_old_labor NUMERIC(14, 2);
  v_old_paid NUMERIC(14, 2);
  v_new_paid NUMERIC(14, 2);
  v_old_unpaid NUMERIC(14, 2);
  v_new_unpaid NUMERIC(14, 2);
  v_new_planned_qty INTEGER := 0;
  v_new_cogs NUMERIC(12, 2);
  v_pay_method TEXT := 'كاش';
  v_payout_label TEXT;
  v_item JSONB;
  v_var_id UUID;
  v_qty INTEGER;
  v_valid_var BOOLEAN;
BEGIN
  SELECT * INTO v_prod FROM production_orders WHERE id = p_prod_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'أمر التصنيع غير موجود';
  END IF;

  IF v_prod.status = 'cancelled' THEN
    RAISE EXCEPTION 'لا يمكن تعديل أمر تصنيع ملغي';
  END IF;

  v_new_labor := GREATEST(0, ROUND(COALESCE(p_agreed_labor_total, 0), 2));
  v_new_workshop_name := COALESCE(NULLIF(TRIM(p_workshop_name), ''), '');
  v_old_paid := COALESCE(v_prod.paid_to_workshop, 0);
  v_new_paid := CASE
    WHEN p_paid_to_workshop IS NOT NULL THEN GREATEST(0, ROUND(p_paid_to_workshop, 2))
    ELSE v_old_paid
  END;

  -- Enforce model immutability once materials are issued or batch is completed
  IF v_prod.status <> 'planned' AND p_model_id IS NOT NULL AND p_model_id <> v_prod.model_id THEN
    RAISE EXCEPTION 'لا يمكن تغيير الموديل بعد صرف الخامات أو اكتمال أمر التصنيع';
  END IF;

  v_target_model_id := CASE
    WHEN v_prod.status = 'planned' AND p_model_id IS NOT NULL THEN p_model_id
    ELSE v_prod.model_id
  END;

  -- Reconcile financial_transactions & cashbox (expenses) if paid_to_workshop changed
  IF v_new_paid <> v_old_paid THEN
    SELECT COALESCE(NULLIF(payment_method, ''), 'كاش')
    INTO v_pay_method
    FROM financial_transactions
    WHERE reference_type = 'production_order'
      AND reference_id = p_prod_id
      AND tx_type = 'workshop_payout'
    ORDER BY created_at DESC
    LIMIT 1;

    IF v_pay_method IS NULL THEN
      v_pay_method := 'كاش';
    END IF;

    DELETE FROM financial_transactions
    WHERE reference_type = 'production_order'
      AND reference_id = p_prod_id
      AND tx_type = 'workshop_payout';

    IF to_regclass('public.expenses') IS NOT NULL THEN
      DELETE FROM expenses
      WHERE is_raw_material_purchase = TRUE
        AND category = 'خامات'
        AND notes = 'تشغيلة ' || v_prod.batch_number;
    END IF;

    IF v_new_paid > 0 THEN
      v_payout_label :=
        CASE
          WHEN v_prod.status = 'completed' THEN 'مدفوعات الورشة — '
          ELSE 'دفعة تحت الحساب للورشة — '
        END || COALESCE(NULLIF(v_new_workshop_name, ''), 'ورشة خارجية') || ' (' || v_prod.batch_number || ')';

      INSERT INTO financial_transactions (
        tx_type, amount, workshop_id, reference_type, reference_id, payment_method, notes
      ) VALUES (
        'workshop_payout',
        v_new_paid,
        p_workshop_id,
        'production_order',
        p_prod_id,
        v_pay_method,
        v_payout_label
      );

      IF to_regclass('public.expenses') IS NOT NULL THEN
        INSERT INTO expenses (
          expense_date, title, category, is_raw_material_purchase, amount, payment_method, notes
        ) VALUES (
          (NOW() AT TIME ZONE 'Africa/Cairo')::DATE,
          v_payout_label,
          'خامات',
          TRUE,
          v_new_paid,
          v_pay_method,
          'تشغيلة ' || v_prod.batch_number
        );
      END IF;
    END IF;
  ELSIF p_workshop_id IS DISTINCT FROM v_prod.workshop_id THEN
    UPDATE financial_transactions
    SET workshop_id = p_workshop_id
    WHERE reference_type = 'production_order'
      AND reference_id = p_prod_id;
  END IF;

  -- A) Planned or In-Progress
  IF v_prod.status IN ('planned', 'in_progress') THEN
    v_new_planned_qty := v_prod.planned_qty;

    IF p_variants IS NOT NULL THEN
      IF jsonb_typeof(p_variants) <> 'array' THEN
        RAISE EXCEPTION 'صيغة قائمة المقاسات والألوان غير صالحة';
      END IF;

      DELETE FROM production_order_variants WHERE production_order_id = p_prod_id;
      v_new_planned_qty := 0;

      FOR v_item IN SELECT * FROM jsonb_array_elements(p_variants)
      LOOP
        v_var_id := (v_item->>'variant_id')::UUID;
        v_qty := COALESCE((v_item->>'planned_qty')::INTEGER, 0);

        IF v_qty <= 0 THEN
          CONTINUE;
        END IF;

        SELECT EXISTS (
          SELECT 1 FROM model_variants
          WHERE id = v_var_id AND model_id = v_target_model_id
        ) INTO v_valid_var;

        IF NOT v_valid_var THEN
          RAISE EXCEPTION 'أحد المقاسات/الألوان المحددة لا يتبع الموديل المختار';
        END IF;

        INSERT INTO production_order_variants (
          production_order_id, variant_id, planned_qty, completed_qty
        ) VALUES (
          p_prod_id, v_var_id, v_qty, 0
        )
        ON CONFLICT (production_order_id, variant_id)
        DO UPDATE SET planned_qty = EXCLUDED.planned_qty;

        v_new_planned_qty := v_new_planned_qty + v_qty;
      END LOOP;

      IF v_new_planned_qty <= 0 THEN
        RAISE EXCEPTION 'يجب إدخال كمية واحدة على الأقل لأمر التصنيع';
      END IF;
    END IF;

    UPDATE production_orders
    SET
      model_id = v_target_model_id,
      workshop_id = p_workshop_id,
      workshop_name = v_new_workshop_name,
      agreed_labor_total = v_new_labor,
      paid_to_workshop = v_new_paid,
      planned_qty = v_new_planned_qty,
      notes = NULLIF(TRIM(COALESCE(p_notes, '')), '')
    WHERE id = p_prod_id;

    RETURN;
  END IF;

  -- B) Completed: reconcile workshop balance_payable & recalculate actual_unit_cogs
  IF v_prod.status = 'completed' THEN
    v_old_labor := COALESCE(NULLIF(v_prod.actual_labor_cost, 0), v_prod.agreed_labor_total, 0);
    v_old_unpaid := GREATEST(v_old_labor - v_old_paid, 0);
    v_new_unpaid := GREATEST(v_new_labor - v_new_paid, 0);

    IF v_prod.workshop_id IS NOT DISTINCT FROM p_workshop_id THEN
      IF p_workshop_id IS NOT NULL AND v_new_unpaid <> v_old_unpaid THEN
        UPDATE workshops
        SET balance_payable = GREATEST(0, balance_payable + ROUND(v_new_unpaid - v_old_unpaid, 2))
        WHERE id = p_workshop_id;
      END IF;
    ELSE
      IF v_prod.workshop_id IS NOT NULL AND v_old_unpaid > 0 THEN
        UPDATE workshops
        SET balance_payable = GREATEST(0, balance_payable - ROUND(v_old_unpaid, 2))
        WHERE id = v_prod.workshop_id;
      END IF;

      IF p_workshop_id IS NOT NULL AND v_new_unpaid > 0 THEN
        UPDATE workshops
        SET balance_payable = balance_payable + ROUND(v_new_unpaid, 2)
        WHERE id = p_workshop_id;
      END IF;
    END IF;

    v_new_cogs := CASE
      WHEN COALESCE(v_prod.completed_qty, 0) > 0 THEN
        ROUND(
          (COALESCE(v_prod.actual_material_cost, 0) + v_new_labor + COALESCE(v_prod.allocated_overhead_cost, 0))
          / v_prod.completed_qty,
          2
        )
      ELSE v_prod.actual_unit_cogs
    END;

    UPDATE production_orders
    SET
      workshop_id = p_workshop_id,
      workshop_name = v_new_workshop_name,
      agreed_labor_total = v_new_labor,
      actual_labor_cost = v_new_labor,
      paid_to_workshop = v_new_paid,
      actual_unit_cogs = v_new_cogs,
      notes = NULLIF(TRIM(COALESCE(p_notes, '')), '')
    WHERE id = p_prod_id;
  END IF;
END;
$$ LANGUAGE plpgsql;

-- 3c) Update record_supplier_payment to stamp Cairo date on cashbox outflow
CREATE OR REPLACE FUNCTION record_supplier_payment(
  p_po_id UUID,
  p_amount NUMERIC,
  p_payment_method TEXT DEFAULT 'كاش',
  p_notes TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_po purchase_orders%ROWTYPE;
  v_remaining NUMERIC(14, 2);
  v_safe_amt NUMERIC(14, 2);
  v_method TEXT := COALESCE(NULLIF(TRIM(p_payment_method), ''), 'كاش');
  v_title TEXT;
BEGIN
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'يجب أن يكون مبلغ الدفعة للمورد أكبر من صفر';
  END IF;

  SELECT * INTO v_po FROM purchase_orders WHERE id = p_po_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'أمر الشراء غير موجود';
  END IF;

  IF v_po.status = 'cancelled' THEN
    RAISE EXCEPTION 'لا يمكن تسجيل دفعة لأمر شراء ملغي (%)', v_po.po_number;
  END IF;

  v_remaining := GREATEST(0, COALESCE(v_po.total_amount, 0) - COALESCE(v_po.paid_amount, 0));
  v_safe_amt := ROUND(p_amount, 2);

  IF v_safe_amt > v_remaining + 0.01 THEN
    RAISE EXCEPTION 'مبلغ الدفعة (%) أكبر من المتبقي المستحق على أمر الشراء (%)', v_safe_amt, v_remaining;
  END IF;

  UPDATE purchase_orders
  SET paid_amount = ROUND(COALESCE(paid_amount, 0) + v_safe_amt, 2)
  WHERE id = p_po_id;

  IF v_po.supplier_id IS NOT NULL THEN
    UPDATE suppliers
    SET balance_payable = GREATEST(0, ROUND(COALESCE(balance_payable, 0) - v_safe_amt, 2))
    WHERE id = v_po.supplier_id;
  END IF;

  v_title := 'دفعة لمورد (' || COALESCE(v_po.supplier_name, 'مورد') || ') — أمر شراء ' || v_po.po_number;

  -- Record cashbox outflow in expenses (if table exists)
  IF to_regclass('public.expenses') IS NOT NULL THEN
    INSERT INTO expenses (
      expense_date,
      title,
      category,
      is_raw_material_purchase,
      amount,
      payment_method,
      notes
    ) VALUES (
      (NOW() AT TIME ZONE 'Africa/Cairo')::DATE,
      v_title,
      'خامات',
      TRUE,
      v_safe_amt,
      v_method,
      COALESCE(NULLIF(TRIM(p_notes), ''), 'سداد تلقائي من شاشة المشتريات — ' || v_po.po_number)
    );
  END IF;

  -- Record in financial_transactions ledger
  INSERT INTO financial_transactions (
    tx_type,
    category,
    amount,
    reference_type,
    reference_id,
    description
  ) VALUES (
    'expense',
    'supplier_payment',
    v_safe_amt,
    'purchase_order',
    p_po_id,
    v_title || CASE WHEN NULLIF(TRIM(p_notes), '') IS NOT NULL THEN ' • ' || TRIM(p_notes) ELSE '' END
  );
END;
$$;
