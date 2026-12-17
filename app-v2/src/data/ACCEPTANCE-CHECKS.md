# Database acceptance checks (phase 1)

1. Foreign keys are enabled and invalid references are rejected.
2. Product variants and unique barcodes are supported.
3. Vehicle stock is isolated by location; movement and balance changes share one transaction.
4. Money is stored as integer centimes; invalid/negative amounts are rejected.
5. Historical invoice and line snapshots are immutable through application services.
6. New owner sales support cash, partial collection, and credit; overpayment is rejected and configured customer credit limits are enforced.
7. Returns record sellable/damaged/expired/shortage condition; only approved sellable returns enter saleable stock.
8. Legacy cash-handover records remain intact; the current single-owner workflow uses vehicle-day cash reconciliation instead of staff handover.
9. Re-import of identical source fingerprint is idempotent.
10. Offline writes remain local. Multi-device sync is explicitly unavailable until a backend, outbox worker, retry policy, and conflict-resolution protocol are implemented and tested.
11. Close/reopen and backup/restore preserve records and totals.
12. Failed multi-table transactions leave no partial financial or stock records.
13. Legacy JSON validation flags malformed collections, duplicate IDs, and unresolved payment/return invoice references without changing source data.

These are acceptance requirements, not claims that every item has passed on a physical device. In the personal single-user branch, owner vehicle-day settlement, customer credit limits, supplier payments, and supplier returns have UI and repository workflows. Legacy route/driver and proof-of-delivery structures are retained for historical compatibility but are intentionally not part of the owner-only workflow.


## Phase 2 field workflow additions

14. Products support up to five ordered local photos in `product_images` (migration 013), with the first photo mirrored to `products.image_local_uri` for compatibility. The editor supports multi-select from the gallery and a separate camera capture action; images are resized/compressed before SQLite storage; cards open the photo gallery. Sale-card availability must reflect the selected warehouse/car source, and unavailable items cannot be selected.
15. Driver route proof is a preserved legacy capability and is not exposed in the single-owner workspace; no owner workflow may require staff or driver accounts.
16. Arabic, French, and English can be selected; the current language pack translates the main navigation, role labels, and shared shell. Full translation of every workflow label is still a release task.
17. Backup/restore exports the SQLite database, including product photo rows, and encrypts the external backup with AES-256-GCM and a password-derived key. Restore validates the backup and captures a safety export before replacing current data.
18. Cross-device synchronization is not enabled. A server endpoint, authenticated device identity, durable outbox, retry/backoff, idempotency keys, conflict rules, and security review are required before enabling it. Do not point devices at a shared database file or claim sync from local backup/export.
19. Physical Android verification is mandatory for camera/gallery permissions, signature touch handling, large-photo storage, restore/reopen, print-to-PDF, and offline operation. CI build success is not a substitute for a real-device test.

20. Personal mode authenticates only the seeded local owner; legacy team/user/vehicle records and their historical references remain in the database and are not deleted.
21. Vehicle sales require an open vehicle-day session; the invoice, stock deduction, cash-session update, and live expected-cash total commit or roll back together. Cash sessions use the device-local business date and are reconciled when the vehicle day closes; sales after day close are rejected.
22. Personal stock, transfers, and sale-source selectors expose the owner's depot plus one eligible `van_sales` vehicle only; legacy delivery vehicles and other users' assigned vehicles remain preserved but are not selectable in personal mode.
23. Vehicle business dates use the device-local calendar date; sales, opening cash totals, and day-close reconciliation must use the same local date across midnight boundaries.
25. Cash collected later against an old invoice and cash expenses paid from the car update the same open vehicle-day ledger atomically; car cash expenses cannot exceed the expected available cash, and day close reconciles the live ledger rather than re-summing inflows only.
26. Expired batches are excluded from the selected-location availability label and cannot be allocated to a new sale; non-expiring and unexpired batches remain available under FEFO ordering.
27. Cash customer refunds can be assigned to the personal car; a refund from the car requires an open day and sufficient expected cash, and the refund, invoice adjustment, return stock movement, and cash-ledger deduction commit or roll back together.
