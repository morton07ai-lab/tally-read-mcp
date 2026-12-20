# Tool verification report

Live MCP test run: 2026-12-20T10:40:16.525Z

39 / 39 tools exercised. Raw company responses remain in ignored `.local/`; this report contains no business records. Execution success alone does not prove all analytical edge cases.

| Tool | Status | Evidence / limit |
|---|---|---|
| get_health_check | working | Executed through MCP; response schema checked |
| get_company_info | working | Executed through MCP; response schema checked |
| get_ledgers | working | Executed through MCP; response schema checked |
| get_vouchers | working | 15 voucher headers; actual GUID selected for detail test |
| get_stock_items | working | Executed through MCP; response schema checked |
| get_profit_and_loss | working | Executed through MCP; response schema checked |
| get_balance_sheet | working | Executed through MCP; response schema checked |
| get_trial_balance | working | Executed through MCP; response schema checked |
| get_groups | working | Executed through MCP; response schema checked |
| get_voucher_types | working | Executed through MCP; response schema checked |
| get_cost_centres | working | Executed through MCP; response schema checked |
| get_stock_summary | working | Executed through MCP; response schema checked |
| get_bills_receivable | working | Executed through MCP; response schema checked |
| get_bills_payable | working | Executed through MCP; response schema checked |
| get_cash_flow | working | Executed through MCP; response schema checked |
| get_funds_flow | working | Executed through MCP; response schema checked |
| get_ratio_analysis | working | Executed through MCP; response schema checked |
| get_sales_register | working | Executed through MCP; response schema checked |
| get_purchase_register | working | Executed through MCP; response schema checked |
| get_journal_register | working | Executed through MCP; response schema checked |
| get_payment_register | working | Executed through MCP; response schema checked |
| get_receipts_and_payments | working | Executed through MCP; response schema checked |
| get_reorder_status | working | Executed through MCP; response schema checked |
| get_vat_liability_summary | working | Executed through MCP; response schema checked |
| get_gst_liability_summary | working | Executed through MCP; response schema checked |
| get_ledger_vouchers | working | Executed through MCP; response schema checked |
| sync_to_sql | working | Executed through MCP; response schema checked |
| sync_vouchers_to_sql | working | Executed through MCP; response schema checked |
| sync_voucher_items_to_sql | working | Executed through MCP; response schema checked |
| sync_voucher_ledger_entries_to_sql | working | Executed through MCP; response schema checked |
| query_sql | working | Executed through MCP; response schema checked |
| get_audit_log | working | Executed through MCP; response schema checked |
| get_voucher_detail | working | Simulated Sales invoice GUID, item and amount verified against posted fixture |
| get_outstanding_bills_detail | working | Normalized simulated outstanding bills total 420 = net sales 620 less receipts 200 |
| get_mis_extract_status | working | Executed through MCP; response schema checked |
| get_voucher_links | working | Simulated order reference MCP-ORDER-1 found in source batch allocations |
| get_stock_batch_position | working | Batch closing quantity equals 10 purchased - 5 sold + 1 returned = 6 |
| get_mis_reconciliation | working | Executed through MCP; response schema checked |
| get_companies | working | Executed through MCP; response schema checked |

## Multi-company verification — version 0.2.0

- All 39 tools executed successfully through MCP after company scoping was introduced.
- Eight automated tests passed, including two companies with identical voucher GUIDs and distinct values, queued A/B/A/B reads, isolated extraction histories, XML escaping and unknown-company rejection.
- Live tests used two already-loaded Tally companies. Each returned the requested company information; separate master and voucher syncs succeeded. Voucher totals and cached P&L rows survived reading the other company and matched their earlier company-specific snapshots.
- Each company retained only its own extraction history. Unknown names returned an error. The UI-current company before and after testing was identical. No company, master or voucher was created/altered.
- HTTP bearer authentication, discovery of 39 tools and an authenticated live read passed.
- The earlier synthetic-fixture sales, bills and batch assertions passed in the all-tool regression. All prior edge limits in [LIMITATIONS.md](LIMITATIONS.md) still apply.
- Company identities and raw accounting evidence are retained only in ignored `.local/`; this public report contains no company records.
