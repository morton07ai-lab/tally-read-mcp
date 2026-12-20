import { buildCollectionXml, tallyRequest } from './tally.js';
import { extractRecords } from './clean.js';
import { withCompany, type CompanyContext } from './company-context.js';

export const companyTool = {
    name: 'get_companies',
    description: 'List companies currently loaded/open in this Tally gateway, with exact names, GUIDs and the UI-current company. Use an exact name as companyName on every subsequent read/sync/SQL call. Does not load closed companies or change the UI company.',
    inputSchema: { type: 'object' as const, properties: {}, additionalProperties: false }
};
export async function listCompanies() {
    return withCompany(undefined, async () => {
        const rows = extractRecords(await tallyRequest(buildCollectionXml('Company', [
            { name: 'NAME' }, { name: 'GUID' },
            { name: 'IS_CURRENT', expression: 'if $$IsEqual:$Name:##SVCurrentCompany then 1 else 0' }
        ]))) as any[];
        return rows.filter(row => typeof row.NAME === 'string' && row.NAME.length > 0).map(row => ({
            name: row.NAME as string, guid: row.GUID ? String(row.GUID) : null,
            isCurrent: row.IS_CURRENT === 1 || row.IS_CURRENT === '1'
        }));
    });
}
export async function resolveCompany(requested?: string): Promise<CompanyContext> {
    const pin = process.env.TALLY_COMPANY?.trim();
    if (pin && requested && requested !== pin) throw new Error('Requested company does not match TALLY_COMPANY restriction');
    const companies = await listCompanies();
    const name = requested ?? pin;
    const matches = name ? companies.filter(c => c.name === name) : companies.filter(c => c.isCurrent);
    if (matches.length !== 1) throw new Error(name
        ? `Company '${name}' is not uniquely available. Call get_companies and use an exact loaded company name. Closed companies must be opened in Tally first.`
        : 'Could not identify one active company. Call get_companies and pass companyName explicitly.');
    const company = matches[0];
    return { name: company.name, guid: company.guid, key: JSON.stringify([company.name, company.guid]) };
}
