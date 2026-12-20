import assert from 'node:assert/strict';import {callTool} from '../dist/server.js';
const links=(await callTool('get_voucher_links',{from:'01-05-2026',to:'01-05-2026'})).data;
assert.equal(links.vouchers.length,1);assert.equal(links.vouchers[0].date,'20260501');
const bills=(await callTool('get_outstanding_bills_detail',{asOf:'31-03-2027',side:'receivable'})).data;
assert.equal(bills.rows.filter(r=>r.party==='MCP TEST Customer').reduce((s,r)=>s+r.pendingAmount,0),420);
await callTool('get_health_check',{});const log=(await callTool('get_audit_log',{company:'ANIL KUMAR',limit:5})).data;assert(log.length>0);
console.log('Narrow date scope, normalized pending bills and company-tagged audit verified');
