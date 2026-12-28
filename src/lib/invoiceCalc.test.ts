import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  clientInvoiceStatus, computeStatus, computeTotals, discountAmountFor, effectiveInvoiceStatus,
  isInvoiceSharedWithClient, lineSubtotal, round2,
  type StatusFields,
} from '@/lib/invoiceCalc'

describe('money', () => {
  test('round2 clears floating-point noise and rounds half a cent up', () => {
    assert.equal(round2(0.1 + 0.2), 0.3)
    assert.equal(round2(1.005), 1.01)
  })

  test('lineSubtotal rounds each line before adding, and treats blanks as 0', () => {
    assert.equal(lineSubtotal([]), 0)
    assert.equal(lineSubtotal([{ quantity: 2, unit_price: 1500 }, { quantity: 1.5, unit_price: 99.9 }]), 3149.85)
    // 0.335 rounds to 0.34 on each line; rounding only the sum would give 0.67.
    assert.equal(lineSubtotal([{ quantity: 0.5, unit_price: 0.67 }, { quantity: 0.5, unit_price: 0.67 }]), 0.68)
    assert.equal(lineSubtotal([{ quantity: NaN, unit_price: 100 }]), 0)
  })

  const base = { subtotal: 1000, discountType: 'none' as const, discountValue: 0, gctRate: 0, additionsAmount: 0 }

  test('no extras: the total is the subtotal, and a stray discount value is ignored', () => {
    assert.deepEqual(computeTotals({ ...base, discountValue: 50 }), { discountAmount: 0, afterDiscount: 1000, gctAmount: 0, total: 1000 })
  })

  test('GCT is charged after the discount, and additions are not taxed', () => {
    assert.deepEqual(
      computeTotals({ ...base, discountType: 'percentage', discountValue: 10, gctRate: 0.15, additionsAmount: 200 }),
      { discountAmount: 100, afterDiscount: 900, gctAmount: 135, total: 1235 },
    )
    assert.deepEqual(
      computeTotals({ ...base, discountType: 'fixed', discountValue: 250, gctRate: 0.15 }),
      { discountAmount: 250, afterDiscount: 750, gctAmount: 112.5, total: 862.5 },
    )
  })

  test('the discount printed on the PDF matches the one in the total', () => {
    for (const discountType of ['none', 'percentage', 'fixed'] as const) {
      const { discountAmount } = computeTotals({ ...base, subtotal: 3333.33, discountType, discountValue: 12.5 })
      assert.equal(discountAmountFor(3333.33, discountType, 12.5), discountAmount)
    }
  })
})

describe('status', () => {
  test('stored status follows the money, then whether it was sent', () => {
    assert.equal(computeStatus({ amountPaid: 0, total: 100, wasSent: false }), 'draft')
    assert.equal(computeStatus({ amountPaid: 0, total: 100, wasSent: true }), 'sent')
    assert.equal(computeStatus({ amountPaid: 40, total: 100, wasSent: false }), 'partial')
    assert.equal(computeStatus({ amountPaid: 100, total: 100, wasSent: true }), 'paid')
    assert.equal(computeStatus({ amountPaid: 0, total: 0, wasSent: false }), 'draft')
  })

  const today = '2026-12-28'
  const inv = (o: Partial<StatusFields>): StatusFields => ({ status: 'sent', due_date: '2026-12-27', total: 100, amount_paid: 0, ...o })

  test('an unpaid invoice is overdue from the day after its due date', () => {
    assert.equal(effectiveInvoiceStatus(inv({}), today), 'overdue')
    assert.equal(effectiveInvoiceStatus(inv({ due_date: today }), today), 'sent')
    assert.equal(effectiveInvoiceStatus(inv({ due_date: null }), today), 'sent')
    assert.equal(effectiveInvoiceStatus(inv({ status: 'draft' }), today), 'overdue')
    assert.equal(effectiveInvoiceStatus(inv({ total: 0 }), today), 'sent')
  })

  test('partial and paid are kept past the due date', () => {
    assert.equal(effectiveInvoiceStatus(inv({ status: 'partial', amount_paid: 40 }), today), 'partial')
    assert.equal(effectiveInvoiceStatus(inv({ status: 'paid', amount_paid: 100 }), today), 'paid')
  })

  test('a client is never told a draft is overdue', () => {
    assert.equal(clientInvoiceStatus(inv({ status: 'draft' }), today), 'draft')
    assert.equal(clientInvoiceStatus(inv({}), today), 'overdue')
  })

  test('drafts stay off the client summary unless the client already has the PDF', () => {
    const saved = new Set(['b', null])
    assert.equal(isInvoiceSharedWithClient({ id: 'a', status: 'draft' }, saved), false)
    assert.equal(isInvoiceSharedWithClient({ id: 'b', status: 'draft' }, saved), true)
    assert.equal(isInvoiceSharedWithClient({ id: 'a', status: 'sent' }, saved), true)
  })
})
