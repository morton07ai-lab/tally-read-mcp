# Tool verification report

Live MCP test run: 2026-12-20T10:12:00.805Z

38 / 38 tools exercised. Raw company responses remain in ignored `.local/`; this report contains no business records. Execution success alone does not prove all analytical edge cases.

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
| sync_voucher_items_to_sql | fixed / working | Executed through MCP; response schema checked |
| sync_voucher_ledger_entries_to_sql | fixed / working | Executed through MCP; response schema checked |
| query_sql | working | Executed through MCP; response schema checked |
| get_audit_log | working | Executed through MCP; response schema checked |
| get_voucher_detail | fixed / working | Simulated Sales invoice GUID, item and amount verified against posted fixture |
| get_outstanding_bills_detail | fixed / working | Normalized simulated outstanding bills total 420 = net sales 620 less receipts 200 |
| get_mis_extract_status | working | Executed through MCP; response schema checked |
| get_voucher_links | fixed / working | Simulated order reference MCP-ORDER-1 found in source batch allocations |
| get_stock_batch_position | fixed / working | Batch closing quantity equals 10 purchased - 5 sold + 1 returned = 6 |
| get_mis_reconciliation | working | Executed through MCP; response schema checked |

## Additional verification

- Clean `npm ci` install and TypeScript build passed.
- Six automated safety/native-shape tests passed.
- HTTP bearer rejection, discovery of 38 tools and an authenticated live read passed.
- Exact simulated net sales: 780 gross less 160 Credit Note = 620; SQL result matched.
- Exact pending receivables: 620 less 200 receipt = 420; normalized bill rows matched.
- Test batch: 10 purchased less 5 sold plus 1 returned = 6; reconstructed batch and item master closing quantity matched.
- Native Sales voucher GUID, stock item and amount 300 matched the posted fixture. Tally reassigned voucher numbers, so verification uses GUID/narration rather than assuming the requested number.
- Order allocation MCP-ORDER-1 was found. A narrow single-day native read returned only its requested voucher after a date-encoding/filter fix.
- Company-filtered connector audit entries verified after adding active-company tagging.
- Original server tracked files remain unchanged; simulated records were posted through a separate instance of its existing writer at the user’s request.

## Fixture and edge-case scope

Nine explicitly authorized simulated vouchers were posted: two Sales, one Purchase, one Credit Note, two Receipts, one Payment, one Journal and one Sales Order. All voucher dates were first-of-month dates from April through August 2026. Supporting test ledgers, a unit and a batch-tracked item were created. These remain in the test company. No seed/write script is bundled in this server.

Empty cost-centre/reorder/tax results were checked as valid empty responses, not certified as populated allocations/statutory tax cases. Batch expiry, Physical Stock sequencing, multi-currency and all custom voucher classifications remain subject to the explicit limits in [LIMITATIONS.md](LIMITATIONS.md). The current stock tool refuses unsupported Physical Stock reconstruction. Item-cost/margin extraction remains deferred pending a verified source.
