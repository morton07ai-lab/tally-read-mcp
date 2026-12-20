# Supported scope and remaining edges

All 39 exposed tools were executed through MCP against Tally. Company selection and cache separation were also tested across two loaded companies. This is verification on the documented datasets, not proof for every Tally edition, localization, custom TDL or accounting configuration. See [MULTI_COMPANY.md](MULTI_COMPANY.md) for selection and isolation rules.

- The full-voucher reader returns normalized source fields plus native detail. Missing buyer, currency, bill or tracking fields remain absent/null. It does not manufacture identity or document matches.
- Outstanding bills normalize parallel BILLFIXED/BILLCL/BILLDUE/BILLOVERDUE arrays with length checks. Amounts remain signed alongside an absolute pending amount. Empty results need a bill-wise configuration check. Bill due dates are Tally's reported dates; a master credit period is not substituted.
- Batch positions reconstruct opening batch allocations plus posted inventory movements from books-from. Order/quotation movements are excluded. Physical Stock adjustments are refused rather than guessed. Expiry, manufacturing dates and FIFO cost/margin are not inferred. Large histories may exceed the gateway timeout; this reader needs further chunking for large companies.
- The experimental native Batch collection was rejected after it timed out and stalled the educational Tally gateway. It is not used by the shipped reader. The successful implementation uses nested stock-opening and voucher batch allocations.
- Ledger and stock allocation amounts/quantities are taken from the allocation where present, avoiding repetition of the entire parent amount across split bills/batches. Multiple cost-centre allocations still need a richer cache schema; full native voucher detail preserves them.
- `get_mis_reconciliation` checks up to 100 voucher balances from cached ledger entries. It reports evidence, not a universal financial certification. Inventory/memorandum vouchers may not have balanced accounting legs. A missing extract is not a zero business balance.
- VAT/GST summaries are ledger-based, partly name-classified. They are not statutory returns. No populated statutory tax-return or multi-currency case was created or certified.
- Reorder status can legitimately be empty when reorder levels are not configured. Ratio results can be undefined for a zero denominator.
- Each company's report cache retains its latest call; each company's date-slice syncs accumulate inside that company's database in one running process. These are not durable warehouses or user-access boundaries. Closed companies must first be loaded in Tally.

## Audited additions mapped to this release

| Audit proposal | Implementation / boundary |
|---|---|
| Full voucher detail | `get_voucher_detail`, exact GUID, normalized lines plus native fields. |
| Outstanding bill detail | `get_outstanding_bills_detail`, normalized source bills and due dates. |
| Extract coverage | `get_mis_extract_status`, company, successful slices/timestamps and exclusions. Failure-history and consolidated gap detection are future enrichments. |
| Richer voucher headers | Rich source fields are in detail; existing cache remains backward compatible. |
| Split bill/batch fidelity | Source allocation amount/quantity replaces repeated parent totals where present. Stable detail-line IDs are provided by the detail reader. |
| Voucher links | `get_voucher_links`, source allocations; no inferred fulfillment join. |
| Batch position | `get_stock_batch_position`, reconstruction with explicit restrictions above. |
| Reconciliation | `get_mis_reconciliation`, cached voucher leg balance evidence. Register-to-ledger definition-specific reconciliation is done with existing reports and SQL. |
| Item cost/margin | Deferred as the audit recommended until a trustworthy Tally valuation/COGS source is validated. Sales line value alone cannot prove margin. No misleading margin tool is exposed. |
