import { assertEquals } from '@std/assert';
import { canIssueOrderConfirmationToken } from './status.ts';

Deno.test(
  'validated COD orders can open their confirmation without being paid',
  () => {
    assertEquals(
      canIssueOrderConfirmationToken('validated', 'validated'),
      true
    );
    assertEquals(
      canIssueOrderConfirmationToken('confirmed', 'validated'),
      true
    );
  }
);

Deno.test('unpaid pending orders still cannot open their confirmation', () => {
  assertEquals(
    canIssueOrderConfirmationToken('pending', 'payment_pending'),
    false
  );
});
