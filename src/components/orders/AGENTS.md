# Customer order progress

- Both customer histories use `CustomerOrderProgress` and `src/lib/customerOrderStatus.ts` for lifecycle explanations and confirmation eligibility, to prevent contradictory customer messages.
- Confirmation eligibility mirrors `sign-order-token/status.ts`; server-side ownership checks remain authoritative.
- Explain only public lifecycle fields, never internal audit notes; unknown reasons must remain explicit rather than imply unpaid online payment.
