import {test} from 'node:test';
import assert from 'node:assert/strict';
import {tools,callTool} from '../dist/server.js';
import {assertReadOnlyXml} from '../dist/tally.js';
test('inventory contains only read and local cache tools',()=>{assert.equal(tools.length,39);for(const t of tools){assert.match(t.name,/^(get_|sync_|query_sql$)/);assert.equal(t.annotations.readOnlyHint,true);assert(t.outputSchema);}});
test('unlisted write and context tools are denied',async()=>{for(const n of ['create_voucher','delete_voucher','confirm_write','preview_write','set_company','set_period'])await assert.rejects(callTool(n,{}),/Unknown read tool/);});
test('XML gateway rejects mutation and executable requests',()=>{for(const xml of ['<ENVELOPE><HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER></ENVELOPE>','<ENVELOPE><HEADER><TALLYREQUEST>Execute</TALLYREQUEST></HEADER></ENVELOPE>','<ENVELOPE><HEADER><TALLYREQUEST>Export</TALLYREQUEST><TYPE>Action</TYPE></HEADER></ENVELOPE>'])assert.throws(()=>assertReadOnlyXml(xml));assert.doesNotThrow(()=>assertReadOnlyXml('<ENVELOPE><HEADER><TALLYREQUEST>Export Data</TALLYREQUEST></HEADER></ENVELOPE>'));});
test('input schema rejects invalid GUID and missing dates before transport',async()=>{await assert.rejects(callTool('get_voucher_detail',{guid:'bad" or 1'}));await assert.rejects(callTool('get_vouchers',{}));});
