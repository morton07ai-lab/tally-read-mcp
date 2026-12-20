# ChatGPT Tally MCP: explicit audit of all 87 tools

Audited 19 December 2026 against the **87 tools actually exposed by the connected `mcp__tally_morton` server**, plus the connector's [tool reference](../tally-morton/docs/TOOLS.md) and [SQL cache reference](../tally-morton/docs/SQL_CACHE.md). This is the Tally MCP connected to ChatGPT; the audit does not describe Morton's application features. A read-only health check found the Tally gateway reachable at `127.0.0.1:9000`, company `[test company]` open, read-only mode on, and no disabled tools. No business records were extracted or changed for this audit.

## What the toolset can do

- **Write vouchers:** Yes, when read-only mode is off. `create_voucher` supports accounting entries for the exact configured voucher type, including Payment, Receipt, Contra, Journal, and ledger-only Sales or Purchase. `create_sales_invoice` and `create_purchase_invoice` handle item invoices. Dedicated tools also create Credit Note, Debit Note, Delivery Note, Receipt Note, Sales/Purchase Order, Sales Quotation, Job Work In/Out Order, Material In/Out, Rejections In/Out, Physical Stock, and Stock Journal. `get_voucher_types` lists actual company voucher types; a custom type can be created with `create_voucher_type`. This is broad coverage, **not a guarantee that every Tally voucher type or entry mode has a dedicated writer**. Payroll and other specialized types are not evidenced by these schemas. Current read-only mode prevents confirming a write.
- **Read vouchers:** Yes. `get_vouchers` lists date-filtered voucher headers; `get_ledger_vouchers` shows vouchers posted to one ledger. The three voucher sync tools expose header, inventory-line, and ledger-line tables for analysis. `get_vouchers` alone does not expose the full invoice/stock/ledger-line record, and there is no generic `get_voucher_by_id` tool in the 87.
- **Reports:** Yes. Balance Sheet, Profit & Loss, Trial Balance, Stock Summary, cash/funds flow, ratios, receivables/payables, Sales/Purchase/Journal/Payment registers, receipts/payments, reorder status, and reconstructed VAT/GST liability summaries are exposed. Report availability is specifically the list below; it is not every report in Tally's UI.
- **MIS extraction:** Yes, for analysis in the active MCP session. `sync_to_sql` loads masters; `sync_vouchers_to_sql`, `sync_voucher_items_to_sql`, and `sync_voucher_ledger_entries_to_sql` load raw historical rows by date range; `query_sql` aggregates them with read-only SELECTs. The cache is in memory and disappears on restart. There is no general export-to-file or durable data warehouse tool among the 87.

## Tool-by-tool inventory

The number is the inventory position, not a Tally voucher number. “Create” and “update” tools are currently blocked by the live connector's read-only mode. The descriptions below state each tool's specific use; see the linked connector reference for complete argument schemas.

| # | Tool | Specific capability and use |
|---:|---|---|
| 1 | `confirm_write` | Posts the exact XML from a prior `preview_write` using its single-use `previewId`; this is the actual write step for previewed changes. |
| 2 | `create_cost_category` | Creates a cost category, such as Branch or Project, to group cost centres. |
| 3 | `create_cost_centre` | Creates a department, branch, or project cost centre, optionally under a category and parent, for voucher-line allocations. |
| 4 | `create_credit_note` | Posts an item-invoice Sales return against a customer, reversing revenue and bringing returned stock in; supports item lines and optional VAT fields. |
| 5 | `create_debit_note` | Posts an item-invoice Purchase return against a supplier, reversing purchase expense and sending returned stock out. |
| 6 | `create_delivery_note` | Records goods dispatched to a customer before or apart from billing; item lines and party/reference, with stock moving out but no VAT invoice line. |
| 7 | `create_godown` | Creates a warehouse/location, optionally below an existing parent; item lines can then allocate to it. |
| 8 | `create_group` | Creates an account group or renames/reparents one when `oldName` is supplied. |
| 9 | `create_job_work_in_order` | Books an order received as a job worker: finished item expected to go to the customer and nested customer-supplied components. Requires order number and item due dates. |
| 10 | `create_job_work_out_order` | Books an order given to a job worker: finished item expected back and nested raw materials to send out. Requires order number and due dates. |
| 11 | `create_ledger` | Creates or alters/renames a ledger with group, balances, party contact/tax fields, bill-wise settings, and optional native extra fields. |
| 12 | `create_material_in` | Records material received back from a job worker, with party and stock lines; memorandum tracking rather than a purchase accounting posting. |
| 13 | `create_material_out` | Records material sent to a job worker, with party and stock lines; memorandum tracking rather than a sale. |
| 14 | `create_physical_stock` | Posts a physical count that sets the item's book quantity to the counted quantity; does not itself post a monetary write-off. |
| 15 | `create_purchase_invoice` | Posts a Purchase item invoice with supplier, stock quantities/rates, purchase ledgers, and optional VAT; both stock and accounting are affected. |
| 16 | `create_purchase_order` | Records a future purchase commitment, before goods receipt or invoicing; requires order number and item due dates. |
| 17 | `create_receipt_note` | Records goods received from a supplier before or apart from the Purchase invoice; stock moves in without a VAT invoice line. |
| 18 | `create_rejections_in` | Records rejected goods arriving back as inventory-only lines, such as a customer return before the accounting note. |
| 19 | `create_rejections_out` | Records rejected goods leaving as inventory-only lines, such as a return to a supplier. |
| 20 | `create_sales_invoice` | Posts a Sales item invoice with customer, stock quantities/rates, sales ledgers, and optional VAT; both stock and accounting are affected. |
| 21 | `create_sales_order` | Records a future sales commitment, before dispatch or invoicing; requires order number and item due dates. |
| 22 | `create_sales_quotation` | Records a pre-order item price quotation for a prospective customer; requires order number and per-item due/validity dates. |
| 23 | `create_stock_group` | Creates an inventory category for stock items, separate from accounting groups. |
| 24 | `create_stock_item` | Creates an inventory master with unit/group, opening quantity/rate, description, tax and valuation metadata. |
| 25 | `create_stock_journal` | Posts source and destination stock lines for transfers or manufacturing-style consumption/production, with optional additional costs. |
| 26 | `create_unit` | Creates a simple unit of measure or a compound unit based on existing simple units. |
| 27 | `create_voucher` | Posts a ledger-only accounting voucher of a configured type. Supports a two-leg debit/credit amount or balanced multi-leg `entries`, bill references, cost centres, and Accounting Invoice mode; no stock-item lines. |
| 28 | `create_voucher_type` | Creates or reconfigures a custom voucher type derived from an existing base type, including numbering method and manufacturing-journal option. |
| 29 | `create_vouchers_batch` | Posts many ledger-only vouchers in chunks, then queries Tally to identify which actually landed; requires unique nonempty narration per type for verification. |
| 30 | `delete_master` | Deletes named masters such as ledgers, groups, units, godowns, voucher types, or cost centres, possibly more than one. |
| 31 | `delete_stock_item` | Deletes a stock item master if Tally allows it; fails when transactions still depend on it. |
| 32 | `delete_voucher` | Permanently removes a voucher identified by type, date, and number, after ambiguity checks; distinct from cancellation. |
| 33 | `get_audit_log` | Reads this connector's last 90 days of tool-call audit entries, filterable by tool, date, company, or writes only; useful for reviewing actions, not Tally's complete native audit history. |
| 34 | `get_balance_sheet` | Reads assets, liabilities, and equity group values as of a chosen date; also refreshes the session `balance_sheet` table. |
| 35 | `get_bills_payable` | Reads supplier bills outstanding as of a chosen date. |
| 36 | `get_bills_receivable` | Reads customer bills outstanding as of a chosen date. |
| 37 | `get_cash_flow` | Reads Tally's native cash-flow report for a date range, with monthly period breakdown. |
| 38 | `get_company_info` | Reads details of the currently open Tally company; use to confirm analysis scope. |
| 39 | `get_cost_centres` | Lists cost-centre masters and hierarchy for allocating and analyzing costs. |
| 40 | `get_funds_flow` | Reads Tally's native funds-flow report for a date range, with monthly period breakdown. |
| 41 | `get_groups` | Lists accounting groups and their parent hierarchy for classification. |
| 42 | `get_gst_liability_summary` | Reconstructs India GST input/output/reverse-charge liability by ledger for a period; uses structural tax tags plus ledger-name patterns, not a native GST return. |
| 43 | `get_health_check` | Checks gateway reachability, open company, Tally URL, read-only mode, disabled tools, and connector error state. |
| 44 | `get_journal_register` | Reads month-by-month Journal voucher totals for a date range. |
| 45 | `get_ledger_vouchers` | Reads vouchers posted to one exact ledger within a date range; use to inspect one party, cash/bank, expense, or tax ledger's history. Inventory-only vouchers are excluded. |
| 46 | `get_ledgers` | Lists ledgers with balances and tax/party metadata, or returns a ranked shortlist for a fuzzy name query. |
| 47 | `get_payment_register` | Reads month-by-month Payment voucher totals for a date range. |
| 48 | `get_profit_and_loss` | Reads income and expense results for a period; refreshes the session `profit_and_loss` table. |
| 49 | `get_purchase_register` | Reads month-by-month Purchase voucher totals for a date range. |
| 50 | `get_ratio_analysis` | Reads Tally's ratio report, including liquidity and turnover measures, in Tally's native structure. |
| 51 | `get_receipts_and_payments` | Reads combined cash/bank receipt and payment activity for a period; use `get_ledger_vouchers` for one bank/cash account's transactions. |
| 52 | `get_reorder_status` | Shows stock items with configured reorder levels and current/on-order quantities, shortfall, and required quantity; an empty list can mean no levels are set. |
| 53 | `get_sales_register` | Reads month-by-month Sales voucher totals for a date range, not individual invoice lines. |
| 54 | `get_stock_items` | Lists inventory masters with group, balance, description, part number, costing method, and latest applicable GST detail, not the whole GST change history. |
| 55 | `get_stock_summary` | Reads stock quantities and values as of a date; refreshes the session `stock_summary` table. |
| 56 | `get_trial_balance` | Reads ledger debit/credit balances for a period; refreshes the session `trial_balance` table. |
| 57 | `get_vat_liability_summary` | Reconstructs UAE VAT input/output/reverse-charge balances from tax-tagged or name-matched ledgers; not the native VAT return. |
| 58 | `get_voucher_types` | Lists configured voucher types and parent types; the first check for which types a company can post. |
| 59 | `get_vouchers` | Reads date-filtered Day Book voucher headers: GUID, date, type, number, reference, party, amount, narration. Does not return item or ledger lines. |
| 60 | `preview_write` | Builds a write tool's exact XML and gives a 15-minute single-use preview ID without writing; updates/deletes may run read-only ambiguity checks. |
| 61 | `query_sql` | Runs one read-only SELECT over the current session's synced masters/voucher tables and latest cached financial reports; supports grouped MIS calculations. |
| 62 | `set_bill_of_materials` | Attaches a recipe to a finished stock item; does not post stock movement or automatically calculate a later production voucher. |
| 63 | `set_company` | Switches Tally's active company for subsequent calls; affects global connector context. |
| 64 | `set_period` | Switches Tally's active reporting period, which influences subsequent report requests. |
| 65 | `sync_to_sql` | Pulls ledger, account-group, and stock-item masters into the in-memory SQL cache; no vouchers. |
| 66 | `sync_voucher_items_to_sql` | Pulls date-scoped voucher stock lines, including item, unsigned quantity/amount, rate, godown, batch, and direction flag; basis for movement and stock MIS. |
| 67 | `sync_voucher_ledger_entries_to_sql` | Pulls date-scoped voucher ledger legs, including signed amount, cost centre, bill reference, and description; basis for revenue, tax, and party reconciliations. |
| 68 | `sync_vouchers_to_sql` | Pulls date-scoped voucher headers into the in-memory cache, additive across chunks and refreshable for the same range; no line detail. |
| 69 | `update_credit_note` | Replaces an existing item Credit Note's party, stock return lines, and narration, matched by date/number with collision checks. |
| 70 | `update_debit_note` | Replaces an existing item Debit Note's supplier, returned item lines, and narration with collision checks. |
| 71 | `update_delivery_note` | Replaces an existing Delivery Note's party, dispatched item lines, and narration with collision checks. |
| 72 | `update_job_work_in_order` | Replaces a Job Work In Order's party, finished item lines, nested components, order number, and narration. |
| 73 | `update_job_work_out_order` | Replaces a Job Work Out Order's party, finished item lines, nested components, order number, and narration. |
| 74 | `update_material_in` | Replaces a Material In voucher's received item lines and narration. |
| 75 | `update_material_out` | Replaces a Material Out voucher's dispatched item lines and narration. |
| 76 | `update_physical_stock` | Replaces the counted item lines and narration of an existing Physical Stock voucher. |
| 77 | `update_purchase_invoice` | Replaces an existing item Purchase invoice's supplier, item lines, and narration. |
| 78 | `update_purchase_order` | Replaces a Purchase Order's party, ordered item lines, order number, and narration. |
| 79 | `update_receipt_note` | Replaces a Receipt Note's supplier, received item lines, and narration. |
| 80 | `update_rejections_in` | Replaces a Rejections In voucher's item lines and narration. |
| 81 | `update_rejections_out` | Replaces a Rejections Out voucher's item lines and narration. |
| 82 | `update_sales_invoice` | Replaces an existing item Sales invoice's customer, item lines, and narration. |
| 83 | `update_sales_order` | Replaces a Sales Order's party, ordered item lines, order number, and narration. |
| 84 | `update_sales_quotation` | Replaces a Sales Quotation's party, quoted item lines, order number, and narration. |
| 85 | `update_stock_item` | Alters an existing stock item's group, unit, descriptive, valuation, and tax fields. |
| 86 | `update_stock_journal` | Replaces a Stock Journal's source/destination item lines, added costs, and narration. |
| 87 | `update_voucher` | Replaces an existing ledger-only voucher's balanced ledger legs, references, allocations, and narration; matched by type/date/number with collision checks. |

## Operational qualifications

An exposed write schema does not mean the voucher type is active in the open company. Order, Delivery Note, and Receipt Note types can require activation; Tally may assign or require a voucher number despite the one requested. The connector's update/delete tools refuse ambiguous date/number collisions across types. Some job-work and rejection writers are based on exported shapes or analogies, with less validation than common Sales/Purchase tools. Check the [tool reference](../tally-morton/docs/TOOLS.md) before operational use.

`preview_write` works under read-only mode, but `confirm_write` cannot post while read-only mode is on. The tool list is also not a general Tally XML console: it exposes the named operations above. Report tools may reconstruct a result from underlying ledgers rather than export Tally's own screen report.
