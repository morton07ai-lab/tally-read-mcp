import { handleTool } from './tools.js';
import { tallyRequest, buildCollectionXml } from './tally.js';
import { extractRecords } from './clean.js';
import { normalizeDateArgs } from './dates.js';
import { render } from './templates.js';
import { array, nativeVouchers, voucherDetail } from './native.js';
const date = { type: 'string', description: 'Date in DD-MM-YYYY format' };
const range = { from: date, to: date };
const schema = (properties: Record<string, unknown>, required: string[]) => ({ type: 'object' as const, properties, required, additionalProperties: false });
export const misTools = [
    { name: 'get_voucher_detail', description: 'Read one voucher by GUID, including native nested ledger, stock, bill, buyer, currency and tracking fields when recorded. Missing fields are not invented.', inputSchema: schema({ guid: { type: 'string', pattern: '^[A-Za-z0-9-]{8,100}$' } }, ['guid']) },
    { name: 'get_outstanding_bills_detail', description: 'Read native receivable or payable bill details as of a date. Preserves report structure and reports available fields; ageing is only valid when due dates are present.', inputSchema: schema({ asOf: date, side: { type: 'string', enum: ['receivable', 'payable'] } }, ['asOf', 'side']) },
    { name: 'get_mis_extract_status', description: 'Inspect actual session extraction coverage and freshness. Lists successful/failed ranges, counts and exclusions. Does not fetch accounting records.', inputSchema: schema({}, []) },
    { name: 'get_voucher_links', description: 'Read order and tracking allocations in native voucher records for a date range. References are source data, not inferred cross-document matches.', inputSchema: schema(range, ['from', 'to']) },
    { name: 'get_stock_batch_position', description: 'Read batch positions for one exact stock item at an as-of date. Requires batch tracking. Source query must pass live validation before release.', inputSchema: schema({ asOf: date, stockItem: { type: 'string', minLength: 1 } }, ['asOf', 'stockItem']) },
    { name: 'get_mis_reconciliation', description: 'Compare cached voucher ledger legs against zero-sum accounting balance by voucher for a date range. Requires ledger sync first; does not equate invoice totals with revenue.', inputSchema: schema(range, ['from', 'to']) }
];
let company: string | null = null;
let history: any[] = [];
async function current() { const value = JSON.parse(await handleTool('get_company_info', {})); return value?.DATA?.ROW?.NAME ?? JSON.stringify(value); }
async function scope() { const name = await current(); if (company !== name) {
    company = name;
    history = [];
} }
export async function recordExtract(name: string, args: Record<string, unknown>, data: any) { if (name.startsWith('sync_')) {
    await scope();
    const message = data?.message ?? null;
    history.push({ tool: name, ...args, completedAt: new Date().toISOString(), rowCount: message ? Number(/Synced (\d+)/.exec(message)?.[1] ?? 0) : null, message, success: true });
} }
export async function handleMis(name: string, args: Record<string, unknown>): Promise<string> {
    const spec = misTools.find(t => t.name === name)!;
    args = normalizeDateArgs(spec.inputSchema as any, args);
    if (name === 'get_mis_extract_status') {
        await scope();
        return JSON.stringify({ company, storage: 'in-memory', extracts: history, exclusions: { headers: ['Order-class', 'cancelled', 'optional'], lines: ['cancelled', 'optional'] } });
    }
    if (name === 'get_outstanding_bills_detail') {
        const data = JSON.parse(await handleTool(args.side === 'receivable' ? 'get_bills_receivable' : 'get_bills_payable', { asOf: args.asOf }));
        const report = data?.ENVELOPE;
        const fixed = array(report?.BILLFIXED), closing = array(report?.BILLCL), due = array(report?.BILLDUE), overdue = array(report?.BILLOVERDUE);
        if (fixed.length !== closing.length || (due.length && due.length !== fixed.length) || (overdue.length && overdue.length !== fixed.length))
            throw new Error('Outstanding report arrays have mismatched lengths');
        const rows = fixed.map((b, i) => ({ party: b.BILLPARTY, billName: b.BILLREF, billDate: b.BILLDATE, dueDate: due[i] ?? null, signedPendingAmount: Number(closing[i]), pendingAmount: Math.abs(Number(closing[i])), daysOverdue: overdue[i] === undefined ? null : Number(overdue[i]) }));
        return JSON.stringify({ asOf: args.asOf, side: args.side, rows, nativeReport: data, note: rows.length ? 'Dates and overdue days are reported by Tally, not inferred.' : 'No bill rows returned; verify bill-wise configuration before interpreting this as zero exposure.' });
    }
    if (name === 'get_mis_reconciliation') {
        const from = String(args.from).split('-').reverse().join('-'), to = String(args.to).split('-').reverse().join('-');
        const data = JSON.parse(await handleTool('query_sql', { sql: `SELECT voucher_guid, voucher_type, SUM(amount) AS signed_balance, COUNT(*) AS lines FROM voucher_ledger_entries WHERE date BETWEEN '${from}' AND '${to}' GROUP BY voucher_guid,voucher_type ORDER BY ABS(SUM(amount)) DESC LIMIT 100` }));
        return JSON.stringify({ from: args.from, to: args.to, check: 'Ledger legs should sum to zero for balanced accounting vouchers; inventory/memorandum exceptions require inspection', result: data });
    }
    if (name === 'get_stock_batch_position') {
        const item = String(args.stockItem);
        if (/["\r\n]/.test(item))
            throw new Error('Stock item name contains unsupported formula delimiters');
        const info = JSON.parse(await handleTool('get_company_info', {}));
        const book = String(info?.DATA?.ROW?.BOOKSFROM ?? '');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(book))
            throw new Error('Company books-from date unavailable');
        const from = book.split('-').reverse().join('-'), asOf = String(args.asOf);
        if (asOf.split('-').reverse().join('-') < book)
            throw new Error('As-of precedes books-from');
        const openings = extractRecords(await tallyRequest(render('stock-openings.xml.njk', { stockItem: item }))) as any[];
        if (openings.length !== 1)
            throw new Error('Exact stock item not found');
        const positions = new Map<string, {
            batch: string;
            godown: string;
            qty: number;
        }>();
        const add = (batch: string, godown: string, qty: number) => { const key = JSON.stringify([batch, godown]); const p = positions.get(key) ?? { batch, godown, qty: 0 }; p.qty += qty; positions.set(key, p); };
        const openingBatches = array(openings[0].BATCH);
        for (const b of openingBatches)
            add(String(b.BATCH ?? ''), String(b.GODOWN ?? ''), Number(b.QTY ?? 0));
        if (!openingBatches.length && Number(openings[0].OPENING_QTY) !== 0)
            throw new Error('Nonzero opening stock lacks batch allocations; cannot reconstruct positions');
        const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        const td = (d: string) => { const [day, month, year] = d.split('-'); return `${Number(day)}-${months[Number(month) - 1]}-${year}`; };
        const rows = extractRecords(await tallyRequest(render('sync-voucher-items.xml.njk', { fromDate: td(from), toDate: td(asOf) }))) as any[];
        for (const v of rows) {
            if (/Order|Quotation/.test(v.VOUCHER_TYPE))
                continue;
            for (const i of array(v.ITEM)) {
                if (i.STOCK_ITEM !== item)
                    continue;
                if (v.VOUCHER_TYPE === 'Physical Stock')
                    throw new Error('Physical stock adjustment requires a verified sequence; cannot reconstruct batch position');
                const sign = i.IS_DEEMED_POSITIVE === 1 ? 1 : -1;
                for (const b of array(i.BATCH)) {
                    if (b.BATCH_QTY === undefined)
                        throw new Error('Missing allocated batch quantity');
                    add(String(b.BATCH ?? ''), String(b.GODOWN ?? ''), sign * Number(b.BATCH_QTY));
                }
            }
        }
        return JSON.stringify({ stockItem: item, asOf, booksFrom: book, method: 'opening batches plus posted inventory movements', positions: [...positions.values()], limitations: ['No expiry or manufacturing date inferred.', 'Physical Stock adjustments are refused until sequence handling is verified.'] });
    }
    const tallyDate = (value: unknown) => { if (!value) return undefined; const [day,month,year]=String(value).split('-'); return `${Number(day)}-${['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][Number(month)-1]}-${year}`; };
    const raw = await tallyRequest(render('native-vouchers.xml.njk', { guid: args.guid, from: tallyDate(args.from), to: tallyDate(args.to) }));
    const key = (value: unknown) => String(value).split('-').reverse().join('');
    const vouchers = nativeVouchers(raw).filter(v => !args.from || (String(v.DATE)>=key(args.from) && String(v.DATE)<=key(args.to)));
    if (name === 'get_voucher_detail') {
        if (vouchers.length !== 1)
            throw new Error(`Expected exactly one voucher for GUID; found ${vouchers.length}`);
        return JSON.stringify({ voucher: voucherDetail(vouchers[0]), native: vouchers[0] });
    }
    return JSON.stringify({ from: args.from, to: args.to, vouchers: vouchers.map(v => { const d = voucherDetail(v); return { guid: d.guid, date: d.date, type: d.voucherType, number: d.number, reference: d.reference, items: d.inventoryEntries.map(i => ({ stockItem: i.stockItem, allocations: i.batches.map(b => ({ orderNumber: b.ORDERNO ?? null, trackingNumber: b.TRACKINGNUMBER ?? null, dueDate: b.ORDERDUEDATE ?? null, quantity: b.ACTUALQTY ?? null, godown: b.GODOWNNAME ?? null, batch: b.BATCHNAME ?? null })) })) }; }), note: 'Source allocations only; matching to another voucher is not inferred.' });
}
