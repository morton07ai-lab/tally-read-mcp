# Company selection for MIS

Version 0.2.0 exposes **39 tools**: the previous 38 readers plus `get_companies`. Every existing tool accepts an optional `companyName`. This is request-scoped selection, not a global company switch.

For “give me last year's sales trend for Company X”:

1. Call `get_companies` and identify the exact requested company. The tool lists companies already loaded/open at this Tally gateway, including GUID and which company is current in the UI. It does not discover/load closed companies on disk. If the user names a closed company, ask them to open it in Tally first. If a name is ambiguous, ask instead of guessing.
2. Pass the exact `companyName` to every report, master read, voucher sync, SQL query and drill-down in that analysis. Do not rely on the last call having selected a company for the next one.
3. Confirm the resolved company in `meta.company`. All nested Tally export requests, including report cache refreshes, use the same request context.
4. Query each company's own cache after syncing it. Switching between company arguments preserves both companies' data; it does not mix or relabel their rows. Report caches and extraction histories are isolated too.

Example tool inputs:

```json
{"companyName":"Company X","from":"01-04-2025","to":"31-03-2026"}
```

Use that input with `get_sales_register` for a monthly register view or with `sync_vouchers_to_sql` / `sync_voucher_ledger_entries_to_sql` to build a detailed analysis, split into monthly/quarterly ranges if necessary. Follow up with:

```json
{"companyName":"Company X","sql":"SELECT voucher_type, COUNT(*) AS vouchers FROM vouchers GROUP BY voucher_type"}
```

That SQL illustrates company scope; net revenue still needs revenue-ledger classification, returns/tax treatment and reconciliation described in the research.

## Scope and separation

- The server verifies the exact company against the loaded company list and confirms Tally honors the requested context before reading business data. Unknown, unavailable or ambiguous company names fail without silently using another company.
- Company selection is injected as XML `SVCURRENTCOMPANY` on Export requests. No Import, Execute, `set_company` or UI automation is used. A live two-company test confirmed the UI-current company stayed unchanged.
- Every company identity (exact name plus GUID when available) owns a distinct in-memory PGLite database and extraction-history list. Identical voucher GUIDs in two databases cannot collide. A company identity change creates a fresh cache.
- `query_sql` can access only the selected company's database. It cannot join databases. To compare companies, make separate scoped queries and compare their summarized results in the LLM.
- When `companyName` is omitted, each call resolves `TALLY_COMPANY` if configured, otherwise the then-current UI company. For a named-company MIS conversation, always pass `companyName` explicitly.
- `TALLY_COMPANY` is an optional restriction/default. When set, reads requesting another company are rejected. Leave it empty/unset to analyze multiple companies in one server process. `get_companies` remains a discovery tool for loaded company names.
- The connector audit file contains this process's call history. `get_audit_log` is automatically filtered to the selected company; a contradictory audit `company` filter is rejected.
- Company separation protects accounting analysis from accidental mixing. It is not user authentication or authorization: a caller who can access the server may select any loaded company unless the process is pinned. Use separate protected processes for unrelated users.
- All caches are lost on process exit. Each analyzed company consumes its own database memory. This release keeps calls serialized across the shared Tally gateway.

## Tests

`npm test` includes two synthetic companies with the same voucher GUID and different amounts, alternating/queued reads, extraction-history isolation, XML escaping and unknown-company rejection. `npm run test:companies` uses two already-loaded real companies to verify scoped company information, master/header sync, retained voucher/report caches, extraction history and unchanged UI-current company. It never creates companies or vouchers. Evidence stays in ignored `.local/`.
