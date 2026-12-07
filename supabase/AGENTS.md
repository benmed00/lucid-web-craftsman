# supabase — security rules (keep when editing functions or migrations)

- **Guest identity:** a guest id is trusted only with a valid server signature (`<expiry>.<hmac>`, checked by `validate_guest_token`); edge functions use `_shared/guest-auth.ts`, never the raw `x-guest-id` header. Why: unsigned ids let anyone read another guest's checkout or order.
- **Order access:** a browser-callable function that reads or changes one order checks the caller with `_shared/order-access.ts` (buyer account, signed guest session, signed link token, admin or service). Why: an order id or Stripe session id alone must never open someone's order.
- **Checkout creation** (`create-payment`) requires an account or a signed guest session and takes `guest_id` from the verified headers, never the body; return URLs carry a signed `access` link token. Why: orders must be bound to a server-verified identity.
- **Edge CORS:** every function's `Access-Control-Allow-Headers` must list `x-guest-id` and `x-guest-signature`. Why: the browser client sends both on every call and the preflight fails otherwise.
- **Admin/automation-only functions** call `requireAdminOrService` from `_shared/require-admin.ts`. Why: `verify_jwt = false` leaves them public unless the code checks the caller.
- **Admin-triggered order emails** go only to the order's stored customer email or the admin's own address (`_shared/email-recipient.ts`). Why: prevents using the store as an open mail relay.
- **Email HTML and logs:** escape interpolated values with `escapeHtml`, log addresses with `maskEmail` (`_shared/email-safety.ts`).
- **Privileged DB functions** live in schema `private`; `public` keeps thin wrappers that check `auth.uid()` / admin role. Server-only functions are granted to `service_role` only. Why: `SECURITY DEFINER` functions in `public` are callable by anyone through the API.
- **Local/LAN checkout return origins** need `CHECKOUT_ALLOW_LOCAL_ORIGINS=true`. Why: production must never redirect shoppers to a private-network address.
