import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import assert from 'node:assert/strict';import fs from 'node:fs';
const client=new Client({name:'multi-company-live-test',version:'1.0.0'});
await client.connect(new StdioClientTransport({command:process.execPath,args:['dist/index.js'],env:{...process.env,TALLY_URL:process.env.TALLY_URL??'http://127.0.0.1:9000'},stderr:'pipe'}));
const evidence=[];
async function call(name,args={}){const r=await client.callTool({name,arguments:args},undefined,{timeout:120000});assert(!r.isError,r.content?.[0]?.text);const data=JSON.parse(r.content[0].text);evidence.push({name,args,result:data});return data;}
try{
 assert.equal((await client.listTools()).tools.length,39);
 const before=(await call('get_companies')).data.companies;assert(before.length>=2,'Load two companies to verify live isolation');
 const companies=before.slice(0,2),period={from:'01-04-2026',to:'31-03-2027'};const snapshots=new Map();
 for(const c of companies){
  const info=await call('get_company_info',{companyName:c.name});assert.equal(info.data.DATA.ROW.NAME,c.name);assert.equal(info.meta.company.name,c.name);
  await call('sync_to_sql',{companyName:c.name});await call('sync_vouchers_to_sql',{companyName:c.name,...period});
  await call('get_profit_and_loss',{companyName:c.name,...period});
  const sql='SELECT COUNT(*) AS count, COALESCE(SUM(amount),0) AS total FROM vouchers';
  const vouchers=(await call('query_sql',{companyName:c.name,sql})).data;
  const report=(await call('query_sql',{companyName:c.name,sql:'SELECT * FROM profit_and_loss ORDER BY ledger_name'})).data;
  snapshots.set(c.name,{vouchers,report});
 }
 for(const c of companies.reverse()){
  assert.deepEqual((await call('query_sql',{companyName:c.name,sql:'SELECT COUNT(*) AS count, COALESCE(SUM(amount),0) AS total FROM vouchers'})).data,snapshots.get(c.name).vouchers);
  assert.deepEqual((await call('query_sql',{companyName:c.name,sql:'SELECT * FROM profit_and_loss ORDER BY ledger_name'})).data,snapshots.get(c.name).report);
  const status=(await call('get_mis_extract_status',{companyName:c.name})).data;assert.equal(status.company,c.name);assert.equal(status.extracts.length,2);
 }
 const unknown=await client.callTool({name:'get_ledgers',arguments:{companyName:'__NONEXISTENT_COMPANY_READ_TEST__'}});assert.equal(unknown.isError,true);
 const after=(await call('get_companies')).data.companies;assert.deepEqual(after.filter(c=>c.isCurrent),before.filter(c=>c.isCurrent));
 fs.mkdirSync('.local',{recursive:true});fs.writeFileSync('.local/multicompany-evidence.json',JSON.stringify(evidence,null,2));
 console.log('PASS: two loaded companies, scoped reads, retained voucher/report caches, isolated history, unknown-company rejection, unchanged UI-current company');
}finally{await client.close();}
