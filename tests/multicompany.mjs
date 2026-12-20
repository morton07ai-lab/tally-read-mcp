import {test} from 'node:test';
import assert from 'node:assert/strict';
import { XMLParser } from 'fast-xml-parser';
import {callTool,tools} from '../dist/server.js';
import {scopeCompanyXml,withCompany} from '../dist/company-context.js';

test('each company keeps its own rows and history, even with identical voucher GUIDs',async()=>{
 const original=globalThis.fetch;const parser=new XMLParser();let requests=[];
 globalThis.fetch=async(_url,request)=>{
  const xml=request.body;requests.push(xml);const selected=parser.parse(xml)?.ENVELOPE?.BODY?.DESC?.STATICVARIABLES?.SVCURRENTCOMPANY;
  if(xml.includes('<TYPE>Company</TYPE>')){
   const companies=[{NAME:'Company A',GUID:'guid-a',IS_CURRENT:1},{NAME:'Company B',GUID:'guid-b',IS_CURRENT:0}];
   const rows=selected?companies.filter(c=>c.NAME===selected):companies;
   return new Response('<DATA>'+rows.map(c=>'<ROW>'+Object.entries(c).map(([k,v])=>`<${k}>${v}</${k}>`).join('')+'</ROW>').join('')+'</DATA>');
  }
  assert(['Company A','Company B'].includes(selected),'every business export must carry a company');
  if(xml.includes('PNPCMCPSyncVouchers'))return new Response(`<DATA><ROW><GUID>same-guid</GUID><DATE>1-Apr-26</DATE><VOUCHER_TYPE>Sales</VOUCHER_TYPE><VOUCHER_NUMBER>1</VOUCHER_NUMBER><PARTY_LEDGER>Shared customer</PARTY_LEDGER><AMOUNT>${selected==='Company A'?100:900}</AMOUNT><NARRATION>test</NARRATION></ROW></DATA>`);
  return new Response('<DATA></DATA>');
 };
 try{
  assert.equal(tools.length,39);
  for(const companyName of ['Company A','Company B'])await callTool('sync_vouchers_to_sql',{companyName,from:'01-04-2026',to:'30-04-2026'});
  const result=await Promise.all(['Company B','Company A','Company B','Company A'].map(companyName=>callTool('query_sql',{companyName,sql:'SELECT guid,amount FROM vouchers'})));
  assert.deepEqual(result.map(r=>Number(r.data[0].amount)),[900,100,900,100]);
  for(const companyName of ['Company A','Company B']){
   const status=await callTool('get_mis_extract_status',{companyName});assert.equal(status.data.company,companyName);assert.equal(status.data.extracts.length,1);
   assert.equal(status.meta.company.name,companyName);
  }
  const before=requests.length;await assert.rejects(callTool('get_ledgers',{companyName:'Not loaded'}),/not uniquely available/);assert.equal(requests.length,before+1);
  const priorPin=process.env.TALLY_COMPANY;try{
   process.env.TALLY_COMPANY='Company A';
   await assert.rejects(callTool('get_ledgers',{companyName:'Company B'}),/TALLY_COMPANY restriction/);
   assert.equal((await callTool('get_company_info')).meta.company.name,'Company A');
  }finally{if(priorPin===undefined)delete process.env.TALLY_COMPANY;else process.env.TALLY_COMPANY=priorPin;}
  assert(requests.every(x=>!/<TALLYREQUEST>(?:Import|Execute)/i.test(x)));
  assert(requests.every(x=>!/<ACTION>/i.test(x)));
 }finally{globalThis.fetch=original;}
});

test('company names are XML escaped and an existing company variable cannot override scope',async()=>{
 const xml=await withCompany({name:'A & B <branch>',guid:null,key:'escape'},async()=>scopeCompanyXml('<ENVELOPE><BODY><DESC><STATICVARIABLES><SVCURRENTCOMPANY>wrong</SVCURRENTCOMPANY></STATICVARIABLES></DESC></BODY></ENVELOPE>'));
 assert.equal((xml.match(/<SVCURRENTCOMPANY>/g)??[]).length,1);assert(xml.includes('A &amp; B &lt;branch&gt;'));
});
