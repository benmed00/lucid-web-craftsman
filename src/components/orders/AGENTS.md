# Customer order progress

- Both customer histories use `CustomerOrderProgress` and `src/lib/customerOrderStatus.ts` for lifecycle explanations and confirmation eligibility, to prevent contradictory customer messages.
- Confirmation eligibility mirrors `sign-order-token/status.ts`; server-side ownership checks remain authoritative.
- Explain only public lifecycle fields, never internal audit notes; unknown reasons must remain explicit rather than imply unpaid online payment.
- `/suivi-commande` (`src/pages/OrderTracking.tsx`) builds its steps with `src/lib/orderJourney.ts`, which mirrors the admin next-step buttons in `src/lib/admin/orderWorkflow.ts`; change both when a step is added, so customers and admins read the same `order_status`.
