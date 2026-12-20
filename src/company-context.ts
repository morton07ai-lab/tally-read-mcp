import { AsyncLocalStorage } from 'node:async_hooks';

export type CompanyContext = { name: string; guid: string | null; key: string };
const context = new AsyncLocalStorage<CompanyContext | undefined>();
export function currentCompany(): CompanyContext | undefined { return context.getStore(); }
export function withCompany<T>(company: CompanyContext | undefined, action: () => Promise<T>): Promise<T> {
    return context.run(company, action);
}

export function scopeCompanyXml(xml: string): string {
    const company = currentCompany();
    if (!company) return xml;
    const escaped = company.name.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
    if (!/<STATICVARIABLES\b[^>]*>/i.test(xml)) throw new Error('Company-scoped export has no STATICVARIABLES');
    return xml.replace(/<SVCURRENTCOMPANY\b[^>]*>[\s\S]*?<\/SVCURRENTCOMPANY>/gi, '')
        .replace(/<STATICVARIABLES\b[^>]*>/i, tag => `${tag}<SVCURRENTCOMPANY>${escaped}</SVCURRENTCOMPANY>`);
}
