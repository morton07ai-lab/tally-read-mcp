import { tallyRequest, buildCollectionXml, TallyConnectionError, TALLY_URL, CollectionField } from "./tally.js";
import { cleanTallyResult, extractRecords } from "./clean.js";
import { render } from "./templates.js";
import { syncAll, syncVouchers, syncVoucherItems, syncVoucherLedgerEntries, runSql, cacheProfitAndLoss, cacheStockSummary, cacheBalanceSheet, cacheTrialBalance, cacheVatSummary, cacheGstSummary, clearCache, setKnownCompany } from "./db.js";
import { readAuditLog, summarizeAuditLog, auditLogPath } from "./audit.js";
import { getPermissionStatus } from "./permissions.js";
import { normalizeDateArgs } from "./dates.js";
export const tools = [
    {
        name: "get_ledgers",
        description: "Get ledgers (accounts) from TallyPrime. Omit query to get every ledger. Pass query to instead get a " +
            "fuzzy-ranked shortlist of the closest-matching ledger names — useful when you have a rough or partial " +
            "name (e.g. from a client document) and need Tally's exact spelling before creating a voucher or a new " +
            "ledger, without pulling and scanning the entire ledger list yourself. Matches on exact/prefix/substring, " +
            "then falls back to a loose in-order character match for abbreviations and typos (e.g. 'vro' finds 'VRO " +
            "Technology'). Returns at most the top 20 matches, ranked best first; an empty result means create the " +
            "ledger — nothing close enough exists yet. Each ledger includes VATTINNUMBER, VATDEALERTYPE, STATE, and " +
            "COUNTRY (the values set via create_ledger's trn/vatDealerType/state/country fields, blank if never set), " +
            "plus GSTIN, PAN, GSTREGISTRATIONTYPE, GSTTYPEOFSUPPLY, and CONTACTPERSON (set via create_ledger's " +
            "gstin/pan/gstRegistrationType/gstTypeOfSupply/contactPerson fields — GSTIN/PAN/GSTREGISTRATIONTYPE are " +
            "India's fields, distinct from trn/VATDEALERTYPE which are UAE-specific; a company only uses one country's " +
            "set or the other, not both) — check the relevant ones before creating a " +
            "Sales/Purchase invoice (or Credit/Debit Note, Delivery/Receipt Note) for that party: Tally itself defaults " +
            "a new invoice's Buyer/Place-of-Supply details from the party ledger's own master data, so use these same " +
            "values for buyerTrn/buyerState/buyerCountry rather than leaving them blank or guessing. Only ask the user " +
            "to confirm instead of defaulting when the party has multiple registered delivery locations/addresses and " +
            "it's genuinely unclear which one applies to this specific transaction (confirmed live: a real customer " +
            "ledger can carry dozens of named addresses, and one invoice's Buyer address and Consignee/Ship-to address " +
            "can legitimately differ from both the ledger's default and each other).",
        inputSchema: {
            type: "object",
            properties: {
                query: {
                    type: "string",
                    description: "Rough or partial ledger name to fuzzy-match against. Omit to get the full ledger list instead.",
                },
            },
            required: [],
        },
    },
    {
        name: "get_stock_items",
        description: "Get all stock items from TallyPrime. Each item includes NAME, PARENT, CLOSINGBALANCE, plus DESCRIPTION, " +
            "PARTNUMBER, COSTINGMETHOD (e.g. 'Avg. Cost', 'FIFO'), GSTTYPEOFSUPPLY ('Goods'/'Services') — blank/empty " +
            "if never set on that item — and GSTAPPLICABLE (read-only: Tally computes this from the item's own GST " +
            "configuration, it cannot be set directly). Also includes GSTDETAILS: {hsnCode, taxability, applicableFrom, " +
            "isReverseChargeApplicable, gstIneligibleItc} (or null if no GST Details entry exists at all), taken from " +
            "Tally's own date-versioned GST Details list — set via create_stock_item's/update_stock_item's " +
            "hsnCode/taxability/isReverseChargeApplicable/gstIneligibleItc fields. When an item has more than one dated " +
            "entry (a rate/HSN change over time), this shows only the one with the latest applicableFrom, not the full " +
            "history.",
        inputSchema: { type: "object", properties: {}, required: [] },
    },
    {
        name: "get_vouchers",
        description: "Get vouchers (Day Book) from TallyPrime filtered by date range. Returns a flat array of rows (guid, date, " +
            "voucher_type, voucher_number, reference, party_ledger, amount, narration) — headers only, no stock item or ledger " +
            "line detail (use get_ledger_vouchers or query_sql for that). Rebuilt on the same Voucher collection query " +
            "sync_vouchers_to_sql already uses: an earlier version called Tally's canned 'Day Book' report directly, " +
            "which was confirmed live to silently ignore the date range entirely (returning the same fixed set " +
            "regardless of what was requested, even for a year before the company's books start) — this version " +
            "correctly scopes to the requested range.",
        inputSchema: {
            type: "object",
            properties: {
                from: { type: "string", description: "Start date in DD-MM-YYYY format" },
                to: { type: "string", description: "End date in DD-MM-YYYY format" },
            },
            required: ["from", "to"],
        },
    },
    {
        name: "get_company_info",
        description: "Get the currently open company info from TallyPrime",
        inputSchema: { type: "object", properties: {}, required: [] },
    },
    {
        name: "get_profit_and_loss",
        description: "Get the Profit & Loss statement from TallyPrime for a date range",
        inputSchema: {
            type: "object",
            properties: {
                from: { type: "string", description: "Start date in DD-MM-YYYY format" },
                to: { type: "string", description: "End date in DD-MM-YYYY format" },
            },
            required: ["from", "to"],
        },
    },
    {
        name: "get_balance_sheet",
        description: "Get the Balance Sheet from TallyPrime as of a given date",
        inputSchema: {
            type: "object",
            properties: {
                asOf: { type: "string", description: "As-of date in DD-MM-YYYY format" },
            },
            required: ["asOf"],
        },
    },
    {
        name: "get_trial_balance",
        description: "Get the Trial Balance from TallyPrime for a date range",
        inputSchema: {
            type: "object",
            properties: {
                from: { type: "string", description: "Start date in DD-MM-YYYY format" },
                to: { type: "string", description: "End date in DD-MM-YYYY format" },
            },
            required: ["from", "to"],
        },
    },
    {
        name: "get_groups",
        description: "Get all account groups (e.g. Sundry Debtors, Fixed Assets) from TallyPrime",
        inputSchema: { type: "object", properties: {}, required: [] },
    },
    {
        name: "get_voucher_types",
        description: "Get all voucher types configured in TallyPrime (e.g. Payment, Sales, Journal)",
        inputSchema: { type: "object", properties: {}, required: [] },
    },
    {
        name: "get_cost_centres",
        description: "Get all cost centres from TallyPrime",
        inputSchema: { type: "object", properties: {}, required: [] },
    },
    {
        name: "get_stock_summary",
        description: "Get the Stock Summary report from TallyPrime as of a given date",
        inputSchema: {
            type: "object",
            properties: {
                asOf: { type: "string", description: "As-of date in DD-MM-YYYY format" },
            },
            required: ["asOf"],
        },
    },
    {
        name: "get_bills_receivable",
        description: "Get outstanding Bills Receivable from TallyPrime as of a given date",
        inputSchema: {
            type: "object",
            properties: {
                asOf: { type: "string", description: "As-of date in DD-MM-YYYY format" },
            },
            required: ["asOf"],
        },
    },
    {
        name: "get_bills_payable",
        description: "Get outstanding Bills Payable from TallyPrime as of a given date",
        inputSchema: {
            type: "object",
            properties: {
                asOf: { type: "string", description: "As-of date in DD-MM-YYYY format" },
            },
            required: ["asOf"],
        },
    },
    {
        name: "get_cash_flow",
        description: "Get the Cash Flow statement from TallyPrime for a date range — Tally's own canned report, reachable " +
            "directly via a plain Export Data request (confirmed live, unlike the VAT/GST return reports). Returns " +
            "Tally's native monthly-period breakdown shape (DSPPERIOD/DSPACCINFO arrays) as-is.",
        inputSchema: {
            type: "object",
            properties: {
                from: { type: "string", description: "Start date, DD-MM-YYYY" },
                to: { type: "string", description: "End date, DD-MM-YYYY" },
            },
            required: ["from", "to"],
        },
    },
    {
        name: "get_funds_flow",
        description: "Get the Funds Flow statement from TallyPrime for a date range — Tally's own canned report, reachable " +
            "directly via a plain Export Data request. Returns Tally's native monthly-period breakdown shape as-is.",
        inputSchema: {
            type: "object",
            properties: {
                from: { type: "string", description: "Start date, DD-MM-YYYY" },
                to: { type: "string", description: "End date, DD-MM-YYYY" },
            },
            required: ["from", "to"],
        },
    },
    {
        name: "get_ratio_analysis",
        description: "Get the Ratio Analysis report from TallyPrime for a date range (Working Capital, Current Ratio, Quick " +
            "Ratio, Inventory Turnover, Debtors/Creditors Turnover, and similar standard ratios) — Tally's own canned " +
            "report, reachable directly via a plain Export Data request. Returns Tally's native RATIONAME/value array " +
            "shape as-is.",
        inputSchema: {
            type: "object",
            properties: {
                from: { type: "string", description: "Start date, DD-MM-YYYY" },
                to: { type: "string", description: "End date, DD-MM-YYYY" },
            },
            required: ["from", "to"],
        },
    },
    {
        name: "get_sales_register",
        description: "Get the Sales Register from TallyPrime for a date range — a month-by-month summary of Sales voucher " +
            "activity, Tally's own canned report reachable directly via a plain Export Data request. For individual " +
            "Sales voucher line detail (not just monthly totals), use get_vouchers or get_ledger_vouchers instead.",
        inputSchema: {
            type: "object",
            properties: {
                from: { type: "string", description: "Start date, DD-MM-YYYY" },
                to: { type: "string", description: "End date, DD-MM-YYYY" },
            },
            required: ["from", "to"],
        },
    },
    {
        name: "get_purchase_register",
        description: "Get the Purchase Register from TallyPrime for a date range — a month-by-month summary of Purchase " +
            "voucher activity, same design as get_sales_register.",
        inputSchema: {
            type: "object",
            properties: {
                from: { type: "string", description: "Start date, DD-MM-YYYY" },
                to: { type: "string", description: "End date, DD-MM-YYYY" },
            },
            required: ["from", "to"],
        },
    },
    {
        name: "get_journal_register",
        description: "Get the Journal Register from TallyPrime for a date range — a month-by-month summary of Journal voucher " +
            "activity, same design as get_sales_register.",
        inputSchema: {
            type: "object",
            properties: {
                from: { type: "string", description: "Start date, DD-MM-YYYY" },
                to: { type: "string", description: "End date, DD-MM-YYYY" },
            },
            required: ["from", "to"],
        },
    },
    {
        name: "get_payment_register",
        description: "Get the Payment Register from TallyPrime for a date range — a month-by-month summary of Payment voucher " +
            "activity, same design as get_sales_register. For Receipt vouchers specifically, use " +
            "get_receipts_and_payments instead — Tally has no separate standalone 'Receipt Register' report reachable " +
            "this way (confirmed live: 'Could not find Report').",
        inputSchema: {
            type: "object",
            properties: {
                from: { type: "string", description: "Start date, DD-MM-YYYY" },
                to: { type: "string", description: "End date, DD-MM-YYYY" },
            },
            required: ["from", "to"],
        },
    },
    {
        name: "get_receipts_and_payments",
        description: "Get the Receipts and Payments report from TallyPrime for a date range — a cash/bank-ledger-wise view " +
            "combining Receipt and Payment activity, Tally's own canned report. This is the closest reachable " +
            "equivalent to a standalone Cash Book/Bank Book — Tally's actual 'Cash Book'/'Bank Book' menu reports are " +
            "not reachable via a plain Export Data request (confirmed live: 'Could not find Report'), even though " +
            "they're registered report names — for a single cash or bank ledger's own transaction history instead, " +
            "use get_ledger_vouchers with that ledger's name.",
        inputSchema: {
            type: "object",
            properties: {
                from: { type: "string", description: "Start date, DD-MM-YYYY" },
                to: { type: "string", description: "End date, DD-MM-YYYY" },
            },
            required: ["from", "to"],
        },
    },
    {
        name: "get_reorder_status",
        description: "Get the Reorder Status report from TallyPrime for a date range — stock items with a reorder level " +
            "configured, and where their current quantity stands against it (closingStock, onPurchaseOrder, " +
            "onSaleOrder, reorderLevel, shortfall, minimumQty, requiredQty per row). Tally's own report returns every " +
            "stock item regardless of reorder setup (confirmed live: a 10,770-item company with no reorder levels " +
            "configured returned a ~1.4MB all-null dump) — this tool filters that down to only rows that actually have " +
            "a reorder level set, since that's the only subset the report can say anything useful about. An empty " +
            "rows array with a note means no items have a reorder level configured at all, not an error — use " +
            "get_stock_summary for a plain quantity view of every item regardless of reorder setup.",
        inputSchema: {
            type: "object",
            properties: {
                from: { type: "string", description: "Start date, DD-MM-YYYY" },
                to: { type: "string", description: "End date, DD-MM-YYYY" },
            },
            required: ["from", "to"],
        },
    },
    {
        name: "get_vat_liability_summary",
        description: "Get a UAE VAT liability summary for a date range. Each row is a VAT ledger with its closing balance for " +
            "the period, classified as input/output/rcm/other — 'rcm' (reverse charge) is kept separate from plain " +
            "input/output because reverse-charge liability is the thing that's easily missed manually, even though it " +
            "nets to a wash for most businesses — tagged with how it was found — 'structural' (Tally's own " +
            "Type-of-duty/tax field is set to VAT on that ledger) or 'name_pattern' (matched Input/Output/Payable/" +
            "Receivable VAT naming). Both signals are used together, not one alone — confirmed live on real company " +
            "data that Tally's structural tag is precise but has near-zero recall: every properly-tagged ledger had a " +
            "zero balance, while the ledgers actually carrying real money were created without that tag set at all. " +
            "Not filtered by any particular parent group — real companies were confirmed to scatter these ledgers " +
            "across many different groups, not one standard group. netTotal sums all rows using Tally's own debit/" +
            "credit sign convention. Not Tally's canned VAT return report (confirmed live it isn't reachable via a " +
            "plain Export Data request) — reconstructed from ledger balances the same way get_profit_and_loss is. If " +
            "no matching ledgers exist, returns an explicit note instead of a bare zero — a company with no VAT " +
            "ledgers (not registered, or unrecognizable naming) is a different fact from a real zero liability period.",
        inputSchema: {
            type: "object",
            properties: {
                from: { type: "string", description: "Start date, DD-MM-YYYY" },
                to: { type: "string", description: "End date, DD-MM-YYYY" },
            },
            required: ["from", "to"],
        },
    },
    {
        name: "get_gst_liability_summary",
        description: "Get an India GST liability summary for a date range. Same design as get_vat_liability_summary — each row " +
            "is a GST ledger (CGST/SGST/IGST, input/output/payable/receivable/RCM) with its closing balance for the " +
            "period, classified as input/output/rcm/other ('rcm' kept separate from input/output — reverse-charge " +
            "liability is the thing that's easily missed manually), tagged 'structural' (Tally's Type-of-duty/tax field = GST) or " +
            "'name_pattern' (matched Input/Output CGST/SGST/IGST or GST Payable/Receivable/RCM naming) — both signals " +
            "used together for the same reason: confirmed live that Tally's structural tag alone misses every ledger " +
            "with real activity in a real company file. Deliberately excludes generic expense ledgers that merely " +
            "mention GST in their name (a freight ledger, a GST write-off/ineligible-ITC ledger) — those aren't tax " +
            "liability lines and including them would misstate the position. netTotal sums all rows using Tally's own " +
            "debit/credit sign convention. Not a canned GSTR export — reconstructed from ledger balances. If no " +
            "matching ledgers exist, returns an explicit note instead of a bare zero.",
        inputSchema: {
            type: "object",
            properties: {
                from: { type: "string", description: "Start date, DD-MM-YYYY" },
                to: { type: "string", description: "End date, DD-MM-YYYY" },
            },
            required: ["from", "to"],
        },
    },
    {
        name: "get_ledger_vouchers",
        description: "Get all voucher entries posted to a specific ledger within a date range",
        inputSchema: {
            type: "object",
            properties: {
                ledgerName: { type: "string", description: "Exact ledger name" },
                from: { type: "string", description: "Start date in DD-MM-YYYY format" },
                to: { type: "string", description: "End date in DD-MM-YYYY format" },
            },
            required: ["ledgerName", "from", "to"],
        },
    },
    {
        name: "sync_to_sql",
        description: "Pull ledgers, groups, and stock items from TallyPrime into this session's SQL cache (in-memory — gone when " +
            "this session ends), so query_sql can run fast arbitrary queries without hitting Tally each time. Every " +
            "sync/query tool checks which company is actually open in Tally right before touching the cache and clears " +
            "it if that's changed since the last one — however the switch happened (set_company, Tally's own UI, or a " +
            "connector restart) — so a stale company's rows never silently answer under a new company's name; the " +
            "return message says so when it happens. Does NOT sync vouchers — use sync_vouchers_to_sql for those, one " +
            "date range at a time.",
        inputSchema: { type: "object", properties: {}, required: [] },
    },
    {
        name: "sync_vouchers_to_sql",
        description: "Pull voucher HEADERS (date, type, number, party ledger, amount, narration — not line items) for one date " +
            "range into this session's SQL cache (in-memory, gone when the session ends), so query_sql can " +
            "aggregate/report on them (e.g. sales by customer by month) without re-fetching from Tally. Call this once " +
            "per chunk to build up full multi-year history for the CURRENTLY OPEN company within this session — " +
            "re-running for the SAME range just refreshes it (safe to re-run), and each call only touches vouchers " +
            "within its own date range, so calling it for 2024 then 2025 gives you both, not just the latest. Checks " +
            "which company is actually open in Tally first and clears the whole cache if it's changed since the last " +
            "sync/query — however that happened, not just via set_company — so a prior company's vouchers never " +
            "silently mix into this one's results. " +
            "IMPORTANT: pick a chunk size that won't " +
            "time out — a full year (~7,500 vouchers here) took ~6s against the 10s request timeout; prefer quarterly " +
            "or monthly chunks for a busy company, and back off further if a call times out. Does not include stock " +
            "item / ledger line detail (see get_ledger_vouchers/get_vouchers for that).",
        inputSchema: {
            type: "object",
            properties: {
                from: { type: "string", description: "Start date in DD-MM-YYYY format" },
                to: { type: "string", description: "End date in DD-MM-YYYY format" },
            },
            required: ["from", "to"],
        },
    },
    {
        name: "sync_voucher_items_to_sql",
        description: "Pull voucher INVENTORY LINE ITEMS (stock item, qty, rate, amount, godown, batch — one row per item per " +
            "batch allocation) for one date range into this session's SQL cache, so query_sql can compute movement " +
            "analysis, godown-wise stock, or batch detail directly. This is the raw data those analyses need — Tally " +
            "has no exportable 'Movement Analysis'/'Stock Ageing Analysis'/'Godown Summary' report reachable over the " +
            "gateway (confirmed live against all 138 registered report names, and confirmed live that per-godown " +
            "$ClosingBalance/SVGODOWNNAME scoping doesn't work either), so this connector doesn't try to replicate " +
            "those as report tools — pull the line items with this, then write the aggregation as SQL. qty/amount are " +
            "UNSIGNED as Tally stores them on the inventory entry; use is_deemed_positive together with voucher_type " +
            "to work out inward vs outward direction. A voucher with no stock items (Payment, Journal, etc.) " +
            "contributes zero rows, not an empty one. Same chunked, additive-by-date-range model and same timeout " +
            "caution as sync_vouchers_to_sql — quarterly/monthly chunks for a busy company. Checks which company is " +
            "actually open in Tally first and clears the whole cache if it's changed since the last sync/query — " +
            "however that happened, not just via set_company.",
        inputSchema: {
            type: "object",
            properties: {
                from: { type: "string", description: "Start date in DD-MM-YYYY format" },
                to: { type: "string", description: "End date in DD-MM-YYYY format" },
            },
            required: ["from", "to"],
        },
    },
    {
        name: "sync_voucher_ledger_entries_to_sql",
        description: "Pull voucher LEDGER LINES (which ledger each voucher posted to, the amount, cost centre, and bill " +
            "allocation — one row per ledger line per bill allocation) for one date range into this session's SQL " +
            "cache. This is the piece get_vouchers/sync_vouchers_to_sql can't give you — those return only each " +
            "voucher's single overall total, not which ledgers it actually posted to and for how much. Use this " +
            "whenever a ledger's balance needs to be broken down by the vouchers that make it up — e.g. a combined " +
            "VAT ledger split into Output vs Input (GROUP BY ledger, voucher_type), or reconciling a party ledger's " +
            "movements voucher by voucher. amount is SIGNED (negative for a debit line, positive for a credit line — " +
            "confirmed live: a Sales invoice's party ledger line comes back negative while its Sales/VAT lines come " +
            "back positive, summing to zero across the voucher) — sum it directly. description carries a ledger line's " +
            "'Additional Descriptions for Ledgers' text (several lines joined with ' | ', null where none). Same chunked, additive-by-date-" +
            "range model and same timeout caution as sync_vouchers_to_sql/sync_voucher_items_to_sql — quarterly/" +
            "monthly chunks for a busy company. Checks which company is actually open in Tally first and clears the " +
            "whole cache if it's changed since the last sync/query — however that happened, not just via set_company.",
        inputSchema: {
            type: "object",
            properties: {
                from: { type: "string", description: "Start date in DD-MM-YYYY format" },
                to: { type: "string", description: "End date in DD-MM-YYYY format" },
            },
            required: ["from", "to"],
        },
    },
    {
        name: "query_sql",
        description: "Run a read-only SQL SELECT query against this session's in-memory cache (gone when the session ends). " +
            "Tables: ledgers(name, parent, closing_balance, trn, state, country), groups(name, parent), stock_items(name, parent, " +
            "closing_balance), vouchers(guid, date, voucher_type, voucher_number, party_ledger, amount, narration), " +
            "voucher_items(voucher_guid, date, voucher_type, voucher_number, stock_item, qty, rate, amount, " +
            "is_deemed_positive, godown, batch), voucher_ledger_entries(voucher_guid, date, voucher_type, " +
            "voucher_number, ledger, amount, is_deemed_positive, cost_centre, bill_name, bill_type, description) — all six populated " +
            "only by explicitly calling sync_to_sql/sync_vouchers_to_sql/sync_voucher_items_to_sql/" +
            "sync_voucher_ledger_entries_to_sql first. Movement analysis, godown-wise stock, and batch/ageing detail " +
            "are just SELECTs over voucher_items — there is no separate report tool for them. Splitting a ledger's " +
            "balance apart by voucher (e.g. a combined VAT ledger into Output vs Input), or reconciling a party " +
            "ledger's movements voucher by voucher, is just a SELECT over voucher_ledger_entries the same way — " +
            "voucher_ledger_entries.amount is signed (negative debit, positive credit), so GROUP BY ledger, " +
            "voucher_type with SUM(amount) is the natural query. " +
            "profit_and_loss(ledger_name, group_name, closing_balance, period_from, period_to), " +
            "stock_summary(name, parent, opening_qty, closing_qty, opening_value, closing_value, as_of_date), " +
            "balance_sheet(group_name, amount, as_of_date), trial_balance(name, debit_amount, credit_amount, " +
            "period_from, period_to), vat_summary(ledger_name, category, closing_balance, period_from, period_to), and " +
            "gst_summary(ledger_name, category, closing_balance, period_from, period_to) are populated automatically, " +
            "no separate sync step — every get_profit_and_loss/get_stock_summary/get_balance_sheet/get_trial_balance/" +
            "get_vat_liability_summary/get_gst_liability_summary call refreshes its table with that call's result, so a " +
            "follow-up question about the same report can query it here instead of re-fetching from Tally. Each of " +
            "these six only ever holds the most recent call's data, not a history — re-call the report tool if you " +
            "need a different period. Every call here checks which company is actually open in Tally right now against " +
            "what the cache was last synced/queried for, however that company was arrived at (set_company, Tally's own " +
            "UI, or a connector restart) — a mismatch clears the stale cache and refuses to run, rather than silently " +
            "answering with a previous company's rows under the new company's name.",
        inputSchema: {
            type: "object",
            properties: {
                sql: { type: "string", description: "A single SELECT statement" },
            },
            required: ["sql"],
        },
    },
    {
        name: "get_audit_log",
        description: "Read this connector's append-only audit log — every tool call made through it (read or write), with " +
            "timestamp, arguments, outcome (success/error/denied), and a best-effort Tally company tag. Entries older " +
            "than 90 days are permanently deleted (checked once per server startup, not kept indefinitely) — this is " +
            "not a full historical record beyond that window. Use this to review what an agent actually did against " +
            "this Tally company, e.g. before trusting a session's claimed results, or to hand a reviewer a plain " +
            "record of every write made in a given period.",
        inputSchema: {
            type: "object",
            properties: {
                limit: { type: "number", description: "Max number of most-recent matching entries to return. Defaults to 50." },
                toolFilter: { type: "string", description: "Only return entries for this exact tool name." },
                writesOnly: { type: "boolean", description: "Only return write calls (skip reads) — for reviewing what actually changed." },
                fromDate: { type: "string", description: "Inclusive start date, DD-MM-YYYY. Filters by when the call happened." },
                toDate: { type: "string", description: "Inclusive end date, DD-MM-YYYY." },
                company: {
                    type: "string",
                    description: "Only return entries tagged with this exact Tally company name. Tagging is best-effort — a call " +
                        "made before this connector learned which company was open (via get_company_info, get_health_check, " +
                        "or set_company) is stored with no company and won't match any value here.",
                },
                format: {
                    type: "string",
                    enum: ["json", "summary"],
                    description: "'json' (default) returns the raw matching entries. 'summary' returns a compact table with " +
                        "counts by outcome — meant to be handed to someone reviewing what changed, without them needing " +
                        "to parse JSON themselves.",
                },
            },
        },
    },
    {
        name: "get_health_check",
        description: "Check whether this connector is actually safe and working right now: is Tally's gateway reachable, is a " +
            "company open (and which one), what TALLY_URL it's talking to, whether read-only mode is on, and which " +
            "tools (if any) are explicitly disabled. Use this before trusting a session, or when something feels off, " +
            "instead of inferring connector state from a single tool call's success/failure.",
        inputSchema: { type: "object", properties: {} },
    }
];
function fuzzyScore(query: string, candidate: unknown): number {
    // Confirmed live: a purely-numeric ledger name (e.g. a phone number used
    // as the ledger name) comes back from Tally's XML gateway as a JS number,
    // not a string, since fast-xml-parser coerces all-digit text content —
    // String() here, not a string-typed parameter, so a real ledger with a
    // number for a name doesn't crash the search instead of just not matching.
    const q = query.trim().toLowerCase();
    const c = String(candidate).trim().toLowerCase();
    if (!q || !c)
        return 0;
    if (c === q)
        return 100;
    if (c.startsWith(q))
        return 90;
    if (c.includes(q))
        return 75;
    const qTokens = q.split(/\s+/).filter(Boolean);
    if (qTokens.length > 1 && qTokens.every((t) => c.includes(t)))
        return 65;
    // Subsequence match: every character of the query appears in candidate, in
    // order (not necessarily adjacent) — catches abbreviations/typos loose
    // substring matching misses, e.g. "vrotech" against "VRO Technology".
    let qi = 0;
    for (let ci = 0; ci < c.length && qi < q.length; ci++) {
        if (c[ci] === q[qi])
            qi++;
    }
    if (qi === q.length) {
        return Math.max(30, Math.round(55 * (q.length / c.length)));
    }
    return 0;
}
async function fetchStockItemGstDetails(filterExpression?: string): Promise<Map<string, StockItemGstDetails>> {
    const xml = render("stock-item-gst-details.xml.njk", { filterExpression });
    const rows = extractRecords(await tallyRequest(xml)) as {
        NAME?: string;
        GST?: unknown;
    }[];
    const result = new Map<string, StockItemGstDetails>();
    for (const row of rows) {
        if (!row.NAME || !row.GST)
            continue;
        const entries = (Array.isArray(row.GST) ? row.GST : [row.GST]) as Record<string, unknown>[];
        let latest: Record<string, unknown> | null = null;
        for (const entry of entries) {
            const entryDate = parseTallyGstDate(String(entry.APPLICABLEFROM ?? ""));
            const latestDate = latest ? parseTallyGstDate(String(latest.APPLICABLEFROM ?? "")) : -1;
            if (entryDate >= latestDate)
                latest = entry;
        }
        if (latest) {
            result.set(String(row.NAME), {
                hsnCode: String(latest.HSNCODE ?? ""),
                taxability: String(latest.TAXABILITY ?? ""),
                applicableFrom: String(latest.APPLICABLEFROM ?? ""),
                // Tally's TDL boolean SET renders "Yes" for true and blank for false
                // (confirmed live) — not "No" — so presence of the string is the test.
                isReverseChargeApplicable: String(latest.ISREVERSECHARGEAPPLICABLE ?? "").trim() === "Yes",
                gstIneligibleItc: String(latest.GSTINELIGIBLEITC ?? "").trim() === "Yes",
            });
        }
    }
    return result;
}
type StockItemGstDetails = {
    hsnCode: string;
    taxability: string;
    applicableFrom: string;
    isReverseChargeApplicable: boolean;
    gstIneligibleItc: boolean;
};
function parseTallyGstDate(s: string): number {
    const m = /^(\d{1,2})-([A-Za-z]{3})-(\d{2,4})$/.exec(s.trim());
    if (!m)
        return 0;
    const day = parseInt(m[1], 10);
    const monthIdx = MONTH_ABBR.findIndex((abbr) => abbr.toLowerCase() === m[2].toLowerCase());
    if (monthIdx < 0)
        return 0;
    const year = m[3].length === 2 ? 2000 + parseInt(m[3], 10) : parseInt(m[3], 10);
    return new Date(year, monthIdx, day).getTime();
}
const MONTH_ABBR = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function toTallyActionDate(ddmmyyyy: string): string {
    const [dd, mm, yyyy] = ddmmyyyy.split("-");
    return `${parseInt(dd, 10)}-${MONTH_ABBR[parseInt(mm, 10) - 1]}-${yyyy}`;
}
function reportXml(reportName: string, staticVariables: Record<string, string>): string {
    return render("report.xml.njk", { reportName, staticVariables: Object.entries(staticVariables) });
}
async function buildTaxLiabilitySummary({ from, to }: {
    from: string;
    to: string;
}, taxType: string, namePatterns: RegExp[]): Promise<{
    rows: TaxLedgerRow[];
    netTotal: number | null;
    from: string;
    to: string;
}> {
    const dateRange = { fromDate: toTallyActionDate(from), toDate: toTallyActionDate(to) };
    const xml = buildCollectionXml("Ledger", [{ name: "NAME" }, { name: "CLOSINGBALANCE", datatype: "amount" }, { name: "TAXTYPE" }], [], dateRange);
    const allRows = extractRecords(await tallyRequest(xml)) as {
        NAME: string;
        CLOSINGBALANCE: number;
        TAXTYPE: string;
    }[];
    const rows: TaxLedgerRow[] = [];
    for (const r of allRows) {
        const isStructural = r.TAXTYPE === taxType;
        const isNamePattern = namePatterns.some((p) => p.test(r.NAME));
        if (!isStructural && !isNamePattern)
            continue;
        rows.push({
            ledgerName: r.NAME,
            // RCM checked first and kept as its own category, separate from
            // input/output — reverse-charge liability is the thing that's
            // "easily missed manually" (it nets to a wash for most businesses,
            // but still has to be booked on both sides), so an "Input VAT - RCM"
            // ledger getting folded into the generic "input" bucket would bury
            // exactly the exposure this is meant to surface.
            // Word-boundary match anywhere in the name, not just a prefix —
            // confirmed live that real companies name these both ways ("Input
            // CGST" vs "CGST INPUT"/"CGST OUTPUT"), and a prefix-only check
            // silently miscategorized every row as "other" for a company using
            // the suffix style, even though inclusion still worked correctly.
            category: /\brcm\b/i.test(r.NAME) || /reverse\s*charge/i.test(r.NAME)
                ? "rcm"
                : /\binput\b/i.test(r.NAME)
                    ? "input"
                    : /\boutput\b/i.test(r.NAME)
                        ? "output"
                        : "other",
            matchMethod: isStructural ? "structural" : "name_pattern",
            closingBalance: r.CLOSINGBALANCE,
        });
    }
    const netTotal = rows.length > 0 ? rows.reduce((sum, r) => sum + (r.closingBalance || 0), 0) : null;
    return { rows, netTotal, from, to };
}
type TaxLedgerRow = {
    ledgerName: string;
    category: "input" | "output" | "rcm" | "other";
    matchMethod: "structural" | "name_pattern";
    closingBalance: number;
};
function ledgerVouchersXml(ledgerName: string, from: string, to: string): string {
    return render("ledger-vouchers.xml.njk", {
        ledgerName,
        fromDate: toTallyActionDate(from),
        toDate: toTallyActionDate(to),
    });
}
export async function handleTool(name: string, args: Record<string, unknown>): Promise<string> {
    const tool = tools.find(t => t.name === name);
    if (!tool)
        throw new Error('Unknown read tool: ' + name);
    args = normalizeDateArgs(tool.inputSchema as Parameters<typeof normalizeDateArgs>[0], args);
    switch (name) {
        case "get_ledgers": {
            const { query } = args as {
                query?: string;
            };
            const xml = buildCollectionXml("Ledger", [
                { name: "NAME" },
                {
                    name: "PARENT",
                    expression: 'if $$IsEqual:$Parent:$$SysName:Primary then "Reserves & Surplus" else $Parent',
                },
                { name: "CLOSINGBALANCE", datatype: "amount" },
                { name: "VATTINNUMBER" },
                { name: "STATE", expression: "$LedStateName" },
                { name: "COUNTRY", expression: "$CountryName" },
                { name: "GSTIN", expression: 'if $$IsEmpty:$PartyGSTIN then "" else $PartyGSTIN' },
                { name: "PAN", expression: 'if $$IsEmpty:$ITNumber then "" else $ITNumber' },
                { name: "GSTREGISTRATIONTYPE", expression: 'if $$IsEmpty:$GSTRegistrationType then "" else $GSTRegistrationType' },
                { name: "GSTTYPEOFSUPPLY", expression: 'if $$IsEmpty:$GSTTypeOfSupply then "" else $GSTTypeOfSupply' },
                { name: "VATDEALERTYPE", expression: 'if $$IsEmpty:$VATDealerType then "" else $VATDealerType' },
                { name: "CONTACTPERSON", expression: 'if $$IsEmpty:$LedgerContact then "" else $LedgerContact' },
            ]);
            const result = await tallyRequest(xml);
            if (!query) {
                return JSON.stringify(cleanTallyResult(result), null, 2);
            }
            // NAME is typed loosely (not just string) because a purely-numeric ledger
            // name comes back from Tally as a JS number after XML parsing — confirmed
            // live (see fuzzyScore).
            const rows = extractRecords(result) as {
                NAME: string | number;
                PARENT: string;
                CLOSINGBALANCE: number;
                VATTINNUMBER?: string;
            }[];
            const ranked = rows
                .map((row) => ({ row, score: fuzzyScore(query, row.NAME) }))
                .filter((r) => r.score > 0)
                .sort((a, b) => b.score - a.score)
                .slice(0, 20)
                .map((r) => r.row);
            return JSON.stringify(ranked, null, 2);
        }
        case "get_stock_items": {
            const xml = buildCollectionXml("Stock Item", [
                { name: "NAME" },
                { name: "PARENT" },
                { name: "CLOSINGBALANCE", datatype: "quantity" },
                { name: "DESCRIPTION", expression: 'if $$IsEmpty:$Description then "" else $Description' },
                { name: "PARTNUMBER", expression: 'if $$IsEmpty:$PartNo then "" else $PartNo' },
                { name: "COSTINGMETHOD", expression: 'if $$IsEmpty:$CostingMethod then "" else $CostingMethod' },
                { name: "GSTTYPEOFSUPPLY", expression: 'if $$IsEmpty:$GSTTypeOfSupply then "" else $GSTTypeOfSupply' },
                // Read-only: Tally computes this from the item's own GST configuration
                // rather than accepting it as a direct write (confirmed live — writing
                // it via create/update_stock_item has no effect), so it's exposed here
                // for visibility only, never as a settable field.
                { name: "GSTAPPLICABLE", expression: 'if $$IsEmpty:$GSTApplicable then "" else $GSTApplicable' },
            ]);
            const [rows, gstDetails] = await Promise.all([
                tallyRequest(xml).then((r) => extractRecords(r) as Record<string, unknown>[]),
                fetchStockItemGstDetails(),
            ]);
            const merged = rows.map((row) => ({ ...row, GSTDETAILS: gstDetails.get(String(row.NAME)) ?? null }));
            return JSON.stringify({ DATA: { ROW: merged } }, null, 2);
        }
        case "get_vouchers": {
            // Was built on Tally's canned "Day Book" REPORTNAME — confirmed live
            // that it silently ignores SVFROMDATE/SVTODATE entirely, always
            // returning the same fixed set regardless of the requested range (even
            // a date a year before the company's books start returned the same
            // count as the full financial year). Rebuilt on the same style of
            // Voucher collection query sync_vouchers_to_sql already uses and
            // trusts, which does respect the date range (confirmed live) — same
            // field set (date, voucher_type, voucher_number, party_ledger,
            // amount, narration), a flat row list instead of Tally's raw nested
            // voucher XML dump. Uses its own template, not sync-vouchers.xml.njk
            // directly: that one has a FilterExcludeOrderVch filter (deliberate,
            // for the SQL cache's accounting-reconciliation use case) that would
            // silently hide Sales/Purchase Order vouchers from a general-purpose
            // Day Book replacement — this tool's job is to show every voucher in
            // range, so Order-class vouchers stay included here.
            const { from, to } = args as {
                from: string;
                to: string;
            };
            const xml = render("vouchers-in-range.xml.njk", {
                fromDate: toTallyActionDate(from),
                toDate: toTallyActionDate(to),
            });
            const result = await tallyRequest(xml);
            const rows = extractRecords(result) as Record<string, unknown>[];
            return JSON.stringify({ rows }, null, 2);
        }
        case "get_company_info": {
            // "Company" is a UI form in Tally's TDL, not an exportable report —
            // requesting it via REPORTNAME throws "Error in TDL. 'Form:Company'
            // No 'PARTS'!". The company object is fetched as a COLLECTION instead.
            // Filtered to the current company only — confirmed live that with more
            // than one Tally company open simultaneously, an unfiltered Company
            // collection query returns ALL open companies as an array, not just
            // the active one, which silently broke this tool's single-object shape.
            const xml = buildCollectionXml("Company", [
                { name: "NAME" },
                { name: "ADDRESS", expression: 'if $$IsEmpty:$Address then "" else $$FullList:Address:$Address' },
                { name: "STATENAME" },
                { name: "COUNTRYNAME" },
                { name: "PINCODE" },
                { name: "PHONENUMBER" },
                { name: "EMAIL" },
                { name: "BOOKSFROM", datatype: "date" },
            ], [{ name: "OnlyCurrent", expression: "$$IsEqual:$Name:##SVCurrentCompany" }]);
            const result = await tallyRequest(xml);
            return JSON.stringify(cleanTallyResult(result), null, 2);
        }
        case "get_profit_and_loss": {
            // TallyPrime does not expose a canned "Profit and Loss A/c" REPORTNAME
            // over the XML gateway (confirmed live: "Unknown Request, cannot be
            // processed") — the statement is built from the Ledger collection
            // (filtered to revenue/expense ledgers via $IsRevenue) plus the
            // Stock-in-Hand group's opening/closing value, mirroring how Tally's
            // own P&L UI report is composed internally.
            const { from, to } = args as {
                from: string;
                to: string;
            };
            const dateRange = { fromDate: toTallyActionDate(from), toDate: toTallyActionDate(to) };
            const ledgerXml = buildCollectionXml("Ledger", [
                { name: "NAME" },
                { name: "PARENT" },
                { name: "CLOSINGBALANCE", datatype: "amount" },
            ], [{ name: "PLGroup", expression: "$IsRevenue" }], dateRange);
            const ledgerRows = extractRecords(await tallyRequest(ledgerXml)) as {
                NAME: string;
                PARENT: string;
                CLOSINGBALANCE: number;
            }[];
            const stockXml = buildCollectionXml("Group", [
                { name: "NAME" },
                { name: "OPENINGBALANCE", datatype: "amount" },
                { name: "CLOSINGBALANCE", datatype: "amount" },
            ], [{ name: "StockGroup", expression: '$$IsEqual:$Name:"Stock-in-Hand"' }], dateRange);
            const stockRows = extractRecords(await tallyRequest(stockXml)) as {
                NAME: string;
                OPENINGBALANCE: number;
                CLOSINGBALANCE: number;
            }[];
            const rows = ledgerRows.map((r) => ({
                ledgerName: r.NAME,
                groupName: r.PARENT,
                closingBalance: r.CLOSINGBALANCE,
            }));
            if (stockRows.length > 0) {
                rows.push({ ledgerName: "Opening Stock", groupName: "Stock-in-Hand", closingBalance: stockRows[0].OPENINGBALANCE }, { ledgerName: "Closing Stock", groupName: "Stock-in-Hand", closingBalance: -stockRows[0].CLOSINGBALANCE });
            }
            try {
                await cacheProfitAndLoss(rows, from, to);
            }
            catch {
                // Caching is a convenience layer for later SQL queries — never let it
                // block returning the actual P&L result.
            }
            return JSON.stringify({ rows }, null, 2);
        }
        case "get_balance_sheet": {
            const { asOf } = args as {
                asOf: string;
            };
            const xml = reportXml("Balance Sheet", { SVFROMDATE: asOf, SVTODATE: asOf });
            const result = await tallyRequest(xml);
            const cleaned = cleanTallyResult(result) as any;
            try {
                // Tally's Balance Sheet export shape: two parallel top-level arrays
                // matched only by index position, not key-value pairs (confirmed
                // live) — never zip them if lengths disagree, since that would
                // silently pair the wrong name with the wrong amount.
                const names = cleaned?.ENVELOPE?.BSNAME;
                const amounts = cleaned?.ENVELOPE?.BSAMT;
                if (Array.isArray(names) && Array.isArray(amounts) && names.length === amounts.length) {
                    const rows = names.map((n: any, i: number) => ({
                        groupName: n?.DSPACCNAME?.DSPDISPNAME ?? null,
                        amount: amounts[i]?.BSMAINAMT ?? amounts[i]?.BSSUBAMT ?? null,
                    }));
                    await cacheBalanceSheet(rows, asOf);
                }
            }
            catch {
                // Caching is a convenience layer — never let it block returning the actual Balance Sheet result.
            }
            return JSON.stringify(cleaned, null, 2);
        }
        case "get_trial_balance": {
            const { from, to } = args as {
                from: string;
                to: string;
            };
            const xml = reportXml("Trial Balance", { SVFROMDATE: from, SVTODATE: to });
            const result = await tallyRequest(xml);
            const cleaned = cleanTallyResult(result) as any;
            try {
                // Trial Balance's export shape is different again from Balance
                // Sheet's (DSPACCNAME/DSPACCINFO, not BSNAME/BSAMT) — same
                // length-mismatch guard applies.
                const names = cleaned?.ENVELOPE?.DSPACCNAME;
                const info = cleaned?.ENVELOPE?.DSPACCINFO;
                if (Array.isArray(names) && Array.isArray(info) && names.length === info.length) {
                    const rows = names.map((n: any, i: number) => ({
                        name: n?.DSPDISPNAME ?? null,
                        debitAmount: info[i]?.DSPCLDRAMT?.DSPCLDRAMTA ?? null,
                        creditAmount: info[i]?.DSPCLCRAMT?.DSPCLCRAMTA ?? null,
                    }));
                    await cacheTrialBalance(rows, from, to);
                }
            }
            catch {
                // Caching is a convenience layer — never let it block returning the actual Trial Balance result.
            }
            return JSON.stringify(cleaned, null, 2);
        }
        case "get_groups": {
            const xml = buildCollectionXml("Group", [
                { name: "NAME" },
                { name: "PARENT", expression: 'if $$IsEqual:$Parent:$$SysName:Primary then "" else $Parent' },
            ]);
            const result = await tallyRequest(xml);
            return JSON.stringify(cleanTallyResult(result), null, 2);
        }
        case "get_voucher_types": {
            const xml = buildCollectionXml("Voucher Type", [{ name: "NAME" }, { name: "PARENT" }]);
            const result = await tallyRequest(xml);
            return JSON.stringify(cleanTallyResult(result), null, 2);
        }
        case "get_cost_centres": {
            const xml = buildCollectionXml("Cost Centre", [{ name: "NAME" }, { name: "PARENT" }]);
            const result = await tallyRequest(xml);
            return JSON.stringify(cleanTallyResult(result), null, 2);
        }
        case "get_stock_summary": {
            // Same issue as get_profit_and_loss: "Stock Summary" is not a valid
            // REPORTNAME over the gateway (confirmed live: "Unknown Request").
            // Built from the StockItem collection instead, following the same
            // as-of convention already used by get_balance_sheet/get_bills_payable
            // (SVFROMDATE == SVTODATE == the given date).
            const { asOf } = args as {
                asOf: string;
            };
            const dateRange = { fromDate: toTallyActionDate(asOf), toDate: toTallyActionDate(asOf) };
            const xml = buildCollectionXml("Stock Item", [
                { name: "NAME" },
                { name: "PARENT", expression: 'if $$IsEqual:$Parent:$$SysName:Primary then "" else $Parent' },
                { name: "OPENINGBALANCE", datatype: "quantity" },
                { name: "CLOSINGBALANCE", datatype: "quantity" },
                { name: "OPENINGVALUE", datatype: "amount" },
                { name: "CLOSINGVALUE", datatype: "amount" },
            ], [], dateRange);
            const rows = extractRecords(await tallyRequest(xml)) as Record<string, unknown>[];
            try {
                await cacheStockSummary(rows, asOf);
            }
            catch {
                // Caching is a convenience layer for later SQL queries — never let it
                // block returning the actual Stock Summary result.
            }
            return JSON.stringify({ rows }, null, 2);
        }
        case "get_bills_receivable": {
            const { asOf } = args as {
                asOf: string;
            };
            const xml = reportXml("Bills Receivable", { SVFROMDATE: asOf, SVTODATE: asOf });
            const result = await tallyRequest(xml);
            return JSON.stringify(cleanTallyResult(result), null, 2);
        }
        case "get_bills_payable": {
            const { asOf } = args as {
                asOf: string;
            };
            const xml = reportXml("Bills Payable", { SVFROMDATE: asOf, SVTODATE: asOf });
            const result = await tallyRequest(xml);
            return JSON.stringify(cleanTallyResult(result), null, 2);
        }
        case "get_cash_flow": {
            const { from, to } = args as {
                from: string;
                to: string;
            };
            const xml = reportXml("Cash Flow", { SVFROMDATE: from, SVTODATE: to });
            const result = await tallyRequest(xml);
            return JSON.stringify(cleanTallyResult(result), null, 2);
        }
        case "get_funds_flow": {
            const { from, to } = args as {
                from: string;
                to: string;
            };
            const xml = reportXml("Funds Flow", { SVFROMDATE: from, SVTODATE: to });
            const result = await tallyRequest(xml);
            return JSON.stringify(cleanTallyResult(result), null, 2);
        }
        case "get_ratio_analysis": {
            const { from, to } = args as {
                from: string;
                to: string;
            };
            const xml = reportXml("Ratio Analysis", { SVFROMDATE: from, SVTODATE: to });
            const result = await tallyRequest(xml);
            return JSON.stringify(cleanTallyResult(result), null, 2);
        }
        case "get_sales_register": {
            const { from, to } = args as {
                from: string;
                to: string;
            };
            const xml = reportXml("Sales Register", { SVFROMDATE: from, SVTODATE: to });
            const result = await tallyRequest(xml);
            return JSON.stringify(cleanTallyResult(result), null, 2);
        }
        case "get_purchase_register": {
            const { from, to } = args as {
                from: string;
                to: string;
            };
            const xml = reportXml("Purchase Register", { SVFROMDATE: from, SVTODATE: to });
            const result = await tallyRequest(xml);
            return JSON.stringify(cleanTallyResult(result), null, 2);
        }
        case "get_journal_register": {
            const { from, to } = args as {
                from: string;
                to: string;
            };
            const xml = reportXml("Journal Register", { SVFROMDATE: from, SVTODATE: to });
            const result = await tallyRequest(xml);
            return JSON.stringify(cleanTallyResult(result), null, 2);
        }
        case "get_payment_register": {
            const { from, to } = args as {
                from: string;
                to: string;
            };
            const xml = reportXml("Payment Register", { SVFROMDATE: from, SVTODATE: to });
            const result = await tallyRequest(xml);
            return JSON.stringify(cleanTallyResult(result), null, 2);
        }
        case "get_receipts_and_payments": {
            const { from, to } = args as {
                from: string;
                to: string;
            };
            const xml = reportXml("Receipts and Payments", { SVFROMDATE: from, SVTODATE: to });
            const result = await tallyRequest(xml);
            return JSON.stringify(cleanTallyResult(result), null, 2);
        }
        case "get_reorder_status": {
            // Tally returns every stock item here, not just reorder-configured
            // ones — confirmed live on a 10,770-item company with zero reorder
            // levels set up: the raw response was a ~1.4MB dump of all-null rows.
            // Tally itself doesn't filter server-side, so this does it client-side
            // to only the rows that actually have a reorder level configured
            // (ROSORDLVL non-null) — that's the only subset this report can
            // usefully answer anything about.
            const { from, to } = args as {
                from: string;
                to: string;
            };
            const xml = reportXml("Reorder Status", { SVFROMDATE: from, SVTODATE: to });
            const result = await tallyRequest(xml);
            const cleaned = cleanTallyResult(result) as any;
            const e = cleaned?.ENVELOPE;
            if (e && Array.isArray(e.ROSNAME) && Array.isArray(e.ROSORDLVL)) {
                const rows = e.ROSNAME.map((name: string, i: number) => ({
                    stockItem: name,
                    closingStock: e.ROSCLSTOCK?.[i] ?? null,
                    onPurchaseOrder: e.ROSONPURCORDER?.[i] ?? null,
                    onSaleOrder: e.ROSONSALEORDER?.[i] ?? null,
                    reorderLevel: e.ROSORDLVL?.[i] ?? null,
                    shortfall: e.ROSSHORTFALL?.[i] ?? null,
                    minimumQty: e.ROSMINQTY?.[i] ?? null,
                    requiredQty: e.ROSREQDQTY?.[i] ?? null,
                })).filter((r: any) => r.reorderLevel !== null);
                return JSON.stringify({
                    rows,
                    note: rows.length === 0
                        ? "No stock items have a reorder level configured in Tally for this company — this is a " +
                            "genuinely empty result, not an error. Set a reorder level on a stock item in Tally " +
                            "(Alter Stock Item → Reorder Level) for it to appear here."
                        : undefined,
                }, null, 2);
            }
            return JSON.stringify(cleaned, null, 2);
        }
        case "get_vat_liability_summary": {
            // Input/Output can appear before or after the tax name (confirmed
            // live: "Input VAT 5%" and, on another real company, "VAT INPUT"
            // style naming) — match either ordering, not just a prefix.
            const namePatterns = [
                /\binput\b.*vat|vat.*\binput\b/i,
                /\boutput\b.*vat|vat.*\boutput\b/i,
                /vat\s*payable/i,
                /vat\s*receivable/i,
            ];
            const result = await buildTaxLiabilitySummary(args as {
                from: string;
                to: string;
            }, "VAT", namePatterns);
            if (result.rows.length === 0) {
                return JSON.stringify({
                    rows: [],
                    netTotal: null,
                    note: "No ledgers found tagged Tally's own Type-of-duty/tax as VAT, and none matching Input/Output/" +
                        "Payable/Receivable VAT naming. This likely means this company isn't VAT-registered in Tally, or " +
                        "uses a genuinely unrecognizable naming convention — it does not mean the VAT liability is zero. " +
                        "Check get_groups/get_ledgers for this company's actual tax ledger setup.",
                }, null, 2);
            }
            try {
                await cacheVatSummary(result.rows, result.from, result.to);
            }
            catch {
                // Caching is a convenience layer — never let it block returning the actual result.
            }
            return JSON.stringify({ rows: result.rows, netTotal: result.netTotal }, null, 2);
        }
        case "get_gst_liability_summary": {
            // Same either-ordering reasoning as VAT — confirmed live on a real
            // company that uses "CGST INPUT"/"CGST OUTPUT" (suffix style) rather
            // than "Input CGST" (prefix style).
            const namePatterns = [
                /\binput\b.*[cis]gst|[cis]gst.*\binput\b/i,
                /\boutput\b.*[cis]gst|[cis]gst.*\boutput\b/i,
                /gst\s*payable/i,
                /gst\s*receivable/i,
                /gst\s*on\s*rcm/i,
            ];
            const result = await buildTaxLiabilitySummary(args as {
                from: string;
                to: string;
            }, "GST", namePatterns);
            if (result.rows.length === 0) {
                return JSON.stringify({
                    rows: [],
                    netTotal: null,
                    note: "No ledgers found tagged Tally's own Type-of-duty/tax as GST, and none matching Input/Output " +
                        "CGST/SGST/IGST or GST Payable/Receivable naming. This likely means this company isn't " +
                        "GST-registered in Tally, or uses a genuinely unrecognizable naming convention — it does not mean " +
                        "the GST liability is zero. Check get_groups/get_ledgers for this company's actual tax ledger " +
                        "setup. Note: generic expense ledgers that merely mention GST in their name (e.g. a freight " +
                        "ledger like 'Transport GST 18%', or 'GST Expenses'/'GST Ineligible' write-off ledgers) are " +
                        "deliberately excluded — check those manually if this company has real GST activity elsewhere.",
                }, null, 2);
            }
            try {
                await cacheGstSummary(result.rows, result.from, result.to);
            }
            catch {
                // Caching is a convenience layer — never let it block returning the actual result.
            }
            return JSON.stringify({ rows: result.rows, netTotal: result.netTotal }, null, 2);
        }
        case "get_ledger_vouchers": {
            const { ledgerName, from, to } = args as {
                ledgerName: string;
                from: string;
                to: string;
            };
            const xml = ledgerVouchersXml(ledgerName, from, to);
            const result = await tallyRequest(xml);
            return JSON.stringify(cleanTallyResult(result), null, 2);
        }
        case "sync_to_sql": {
            return await syncAll();
        }
        case "sync_vouchers_to_sql": {
            const { from, to } = args as {
                from: string;
                to: string;
            };
            return await syncVouchers(from, to);
        }
        case "sync_voucher_items_to_sql": {
            const { from, to } = args as {
                from: string;
                to: string;
            };
            return await syncVoucherItems(from, to);
        }
        case "sync_voucher_ledger_entries_to_sql": {
            const { from, to } = args as {
                from: string;
                to: string;
            };
            return await syncVoucherLedgerEntries(from, to);
        }
        case "query_sql": {
            const { sql } = args as {
                sql: string;
            };
            return await runSql(sql);
        }
        case "get_audit_log": {
            const { limit, toolFilter, writesOnly, fromDate, toDate, company, format } = args as {
                limit?: number;
                toolFilter?: string;
                writesOnly?: boolean;
                fromDate?: string;
                toDate?: string;
                company?: string;
                format?: "json" | "summary";
            };
            const entries = readAuditLog({ limit, toolFilter, writesOnly, fromDate, toDate, company });
            return format === "summary" ? summarizeAuditLog(entries) : JSON.stringify(entries, null, 2);
        }
        case "get_health_check": {
            const permissionStatus = getPermissionStatus();
            let gatewayReachable = false;
            let companyOpen: string | null = null;
            let connectionError: string | null = null;
            try {
                // Filtered to the current company — see get_company_info for why an
                // unfiltered query breaks with more than one Tally company open.
                const xml = buildCollectionXml("Company", [{ name: "NAME" }], [{ name: "OnlyCurrent", expression: "$$IsEqual:$Name:##SVCurrentCompany" }]);
                const result = await tallyRequest(xml);
                const cleaned = cleanTallyResult(result) as any;
                // Confirmed live: something else can be listening on the configured port and
                // still answer with HTTP 200 — e.g. Tally's own license server (port 9999 by
                // default) responds with an HTML status page, not XML. That parses to an
                // "html" wrapper key here instead of the Company collection's expected shape,
                // so treat it as "wrong service at this address", not a reachable gateway.
                if (cleaned && typeof cleaned === "object" && "html" in cleaned) {
                    connectionError =
                        `Something responded at ${TALLY_URL}, but it isn't TallyPrime's XML gateway (got an HTML page ` +
                            `instead — this can happen if the port belongs to a different service, e.g. Tally's license server).`;
                }
                else {
                    gatewayReachable = true;
                    const name = cleaned?.DATA?.ROW?.NAME;
                    companyOpen = typeof name === "string" && name.length > 0 ? name : null;
                }
            }
            catch (err) {
                connectionError = err instanceof TallyConnectionError ? err.message : String(err);
            }
            return JSON.stringify({
                tallyUrl: TALLY_URL,
                gatewayReachable,
                companyOpen,
                connectionError,
                readOnlyMode: permissionStatus.readOnly,
                disabledTools: permissionStatus.disabledTools,
                auditLogPath: auditLogPath(),
            }, null, 2);
        }
        default: throw new Error('Unknown read tool');
    }
}
