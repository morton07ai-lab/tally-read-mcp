import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { tools as base, handleTool } from './tools.js';
import { misTools, handleMis, recordExtract } from './mis.js';
import { appendAuditEntry, setActiveCompany } from './audit.js';
import Ajv from 'ajv';
import { companyTool, listCompanies, resolveCompany } from './companies.js';
import { withCompany } from './company-context.js';
const readDescriptions: Record<string, string> = { "get_ledgers": "Read all ledger masters and balances, or fuzzy-search an exact ledger name. Returns party and tax metadata.", "get_stock_items": "Read stock item masters, closing quantities and latest GST detail. Not a historical stock position.", "get_vouchers": "Read posted voucher headers by date, including orders. Use detail or sync tools for stock and ledger lines.", "get_ledger_vouchers": "Read accounting voucher entries for one exact ledger and date range. Inventory-only vouchers are excluded.", "sync_to_sql": "Read ledger, group and stock masters into this process SQL cache. Does not sync vouchers or write to Tally.", "sync_vouchers_to_sql": "Read voucher headers for a date range into the SQL cache. Excludes orders, cancelled and optional vouchers. Refreshes the requested slice.", "sync_voucher_items_to_sql": "Read inventory/batch allocation rows for a date range into the SQL cache. Quantities need voucher type and direction handling.", "sync_voucher_ledger_entries_to_sql": "Read signed ledger/bill allocation rows for a date range into the SQL cache. Debit negative, credit positive.", "query_sql": "Run a single SELECT in a database read-only transaction against the session cache. Sync relevant tables first; never writes to Tally.", "get_mis_extract_status": "Read company-scoped successful sync ranges, timestamps and exclusions for the current in-memory cache.", "get_stock_batch_position": "Read one stock item batch quantities reconstructed from opening allocations and posted movements up to asOf. Refuses Physical Stock cases; no expiry dates inferred." };
export const tools = [...base, ...misTools, companyTool].map(t => ({ ...t,
    inputSchema: t.name === 'get_companies' ? t.inputSchema : { ...t.inputSchema, properties: { ...t.inputSchema.properties,
        companyName: { type: 'string', minLength: 1, description: 'Exact loaded company name from get_companies. Omit to use TALLY_COMPANY or resolve the UI-current company for this call. Specify on syncs and SQL queries to keep the same analysis company.' } } },
    description: (readDescriptions[t.name] ?? t.description.split('exec tool declaration:')[0]) + (t.name === 'get_companies' ? '' : ' Optional companyName selects this request only; its cache is isolated from other companies.'), annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false }, outputSchema: { type: 'object' as const, properties: { data: {}, meta: { type: 'object' as const } }, required: ['data', 'meta'] } }));
const ajv = new (Ajv as any)({ strict: false, allErrors: true });
const validators = new Map(tools.map(t => [t.name, ajv.compile(t.inputSchema)]));
let queue: Promise<unknown> = Promise.resolve();
export async function callTool(name: string, args: Record<string, unknown> = {}) {
    const run = async () => {
        const validate = validators.get(name);
        if (!validate)
            throw new Error('Unknown read tool: ' + name);
        if (!validate(args))
            throw new Error(ajv.errorsText(validate.errors));
        const started = Date.now();
        setActiveCompany(null);
        try {
            if (name === 'get_companies') {
                const companies = await listCompanies();
                appendAuditEntry({ ts: new Date().toISOString(), tool: name, readOnly: true, outcome: 'success', args: {}, detail: 'Company discovery completed', durationMs: Date.now() - started });
                return { data: { companies, scope: 'loaded companies only' }, meta: { tool: name, readOnly: true, completedAt: new Date().toISOString(), durationMs: Date.now() - started } };
            }
            const selected = await resolveCompany(args.companyName as string | undefined);
            const { companyName: _companyName, ...toolArgs } = args;
            return await withCompany(selected, async () => {
            args = toolArgs;
            setActiveCompany(selected.name);
            const confirmed = JSON.parse(await handleTool('get_company_info', {}));
            if (confirmed?.DATA?.ROW?.NAME !== selected.name) throw new Error('Tally did not honor the requested company scope; refusing this read');
            if (name === 'get_audit_log') {
                if (args.company && args.company !== selected.name) throw new Error('Audit company filter must match companyName');
                args = { ...args, company: selected.name };
            }
            let result = misTools.some(t => t.name === name) ? await handleMis(name, args) : await handleTool(name, args);
            let data;
            try {
                data = JSON.parse(result);
            }
            catch {
                data = { message: result };
            }
            await recordExtract(name, args, data);
            if (name === 'get_company_info' && typeof data?.DATA?.ROW?.NAME === 'string') setActiveCompany(data.DATA.ROW.NAME);
            if (name === 'get_health_check' && typeof data?.companyOpen === 'string') setActiveCompany(data.companyOpen);
            const response = { data, meta: { tool: name, readOnly: true, company: { name: selected.name, guid: selected.guid }, completedAt: new Date().toISOString(), durationMs: Date.now() - started } };
            appendAuditEntry({ ts: new Date().toISOString(), tool: name, readOnly: true, outcome: 'success', args: {}, detail: 'Read completed', durationMs: Date.now() - started });
            return response;
            });
        }
        catch (e) {
            appendAuditEntry({ ts: new Date().toISOString(), tool: name, readOnly: true, outcome: 'error', args: {}, detail: 'Read failed', durationMs: Date.now() - started });
            throw e;
        }
    };
    const next = queue.then(run, run);
    queue = next.catch(() => { });
    return next;
}
export function createServer() { const server = new Server({ name: 'tally-read-mcp', version: '0.2.0' }, { capabilities: { tools: {} } }); server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools })); server.setRequestHandler(CallToolRequestSchema, async (req) => { try {
    const result = await callTool(req.params.name, req.params.arguments ?? {});
    return { content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: result };
}
catch (e) {
    return { isError: true, content: [{ type: 'text', text: e instanceof Error ? e.message : String(e) }] };
} }); return server; }
