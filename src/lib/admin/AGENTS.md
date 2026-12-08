# src/lib/admin

- Quick status buttons and status groups on `/admin/orders` come from `orderWorkflow.ts`; every target must exist in `order_state_transitions` and go through `update_order_status` — why: the database rejects other transitions and keeps the audit history.
