import assert from 'node:assert/strict'
import { test } from 'node:test'
import { formatBusinessDate } from '@/lib/dates'

test('a timestamp shows the Jamaican calendar date, whatever the server clock', () => {
  // 1:30 AM UTC on Dec 28 is 8:30 PM on Dec 27 in Jamaica.
  assert.equal(formatBusinessDate('2026-12-28T01:30:00.000Z'), 'December 27, 2026')
  assert.equal(formatBusinessDate('2026-12-28T05:00:00.000Z', 'short'), 'Dec 28, 2026')
})

test('a date-only value is never shifted', () => {
  assert.equal(formatBusinessDate('2026-12-01'), 'December 1, 2026')
})
