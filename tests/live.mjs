import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { mkdirSync,writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const client=new Client({name:'read-live-verification',version:'1.0.0'});
const transport=new StdioClientTransport({command:process.execPath,args:['dist/index.js'],env:{...process.env,TALLY_URL:process.env.TALLY_URL??'http://127.0.0.1:9000'},stderr:'pipe'});
const period={from:process.env.TEST_FROM??'01-04-2026',to:process.env.TEST_TO??'31-03-2027'};const asOf={asOf:period.to};
const results=[];const raw={};let ledger,guid;
await client.connect(transport);
try{
 const listed=(await client.listTools()).tools;
 const order=['get_health_check','get_company_info','get_ledgers','get_vouchers',...listed.map(t=>t.name).filter(n=>!['get_health_check','get_company_info','get_ledgers','get_vouchers'].includes(n))];
 for(const name of order){let args={};let status='working',detail='Executed through MCP; response schema checked';
 const spec=listed.find(t=>t.name===name);for(const k of spec.inputSchema.required??[]){if(k==='from'||k==='to')args[k]=period[k];else if(k==='asOf')args[k]=asOf.asOf;else if(k==='ledgerName')args[k]=ledger;else if(k==='guid')args[k]=guid;else if(k==='stockItem')args[k]='MCP TEST Item';else if(k==='sql')args[k]='SELECT voucher_type, COUNT(*) AS count FROM vouchers GROUP BY voucher_type';else if(k==='side')args[k]='receivable';}
 if(Object.values(args).some(v=>v===undefined)){results.push({name,status:'blocked',detail:'No source record available for required input'});continue;}
 try{const r=await client.callTool({name,arguments:args},undefined,{timeout:180000});assert(!r.isError,r.content?.[0]?.text);const out=JSON.parse(r.content[0].text);assert(out.meta.readOnly);assert(out.data!==undefined);raw[name]=out.data;
 if(name==='get_health_check')assert.equal(out.data.gatewayReachable,true);
 if(name==='get_ledgers'){const row=out.data.DATA?.ROW;ledger=(Array.isArray(row)?row:[row])?.find(v=>v?.NAME)?.NAME;assert(ledger);}
 if(name==='get_vouchers'){guid=out.data.rows?.find(v=>v.NARRATION==='SIMULATED MCP VERIFICATION sale-May')?.GUID??out.data.rows?.find(v=>v.GUID)?.GUID;assert(Array.isArray(out.data.rows));detail=`${out.data.rows.length} voucher headers; actual GUID selected for detail test`;}
 if(name==='get_voucher_detail')assert(JSON.stringify(out.data).includes(guid),'Requested GUID not found');
 if(name==='get_voucher_detail'){assert.equal(out.data.voucher.guid,guid);assert.equal(out.data.voucher.inventoryEntries[0].stockItem,'MCP TEST Item');assert.equal(out.data.voucher.inventoryEntries[0].amount,300);detail='Simulated Sales invoice GUID, item and amount verified against posted fixture';}
 if(name==='get_stock_batch_position'){assert.equal(out.data.positions.reduce((s,p)=>s+p.qty,0),6);detail='Batch closing quantity equals 10 purchased - 5 sold + 1 returned = 6';}
 if(name==='get_outstanding_bills_detail'){assert.equal(out.data.rows.filter(r=>r.party==='MCP TEST Customer').reduce((s,r)=>s+r.pendingAmount,0),420);detail='Normalized simulated outstanding bills total 420 = net sales 620 less receipts 200';}
 if(name==='get_voucher_links'){assert(out.data.vouchers.some(v=>v.items.some(i=>i.allocations.some(a=>a.orderNumber==='MCP-ORDER-1'))));detail='Simulated order reference MCP-ORDER-1 found in source batch allocations';}
 results.push({name,status,detail});console.log(name+': '+status);
 }catch(e){results.push({name,status:'failed',detail:String(e).slice(0,400)});console.log(name+': FAILED '+String(e).slice(0,120));}
 }
 const golden=await client.callTool({name:'query_sql',arguments:{sql:"SELECT SUM(e.amount) AS net_sales FROM voucher_ledger_entries e JOIN vouchers v ON v.guid=e.voucher_guid WHERE e.ledger='MCP TEST Sales' AND v.voucher_type IN ('Sales','Credit Note')"}});const goldenData=JSON.parse(golden.content[0].text);assert.equal(Number(goldenData.data[0].net_sales),620);console.log('Known net sales verified: 620');
 mkdirSync('.local',{recursive:true});writeFileSync('.local/live-data.json',JSON.stringify(raw,null,2));writeFileSync('.local/live-results.json',JSON.stringify({period,results},null,2));
 writeFileSync('docs/TOOL_TEST_REPORT.md','# Tool verification report\n\nLive MCP test run: '+new Date().toISOString()+'\n\n'+results.length+' / '+listed.length+' tools exercised. Raw company responses remain in ignored `.local/`; this report contains no business records. Execution success alone does not prove all analytical edge cases.\n\n| Tool | Status | Evidence / limit |\n|---|---|---|\n'+results.map(r=>`| ${r.name} | ${r.status} | ${r.detail.replaceAll('|','/').replaceAll('\n',' ')} |`).join('\n')+'\n');
 if(results.some(r=>r.status!=='working'))process.exitCode=1;
}finally{await client.close();}
