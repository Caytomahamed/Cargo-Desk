import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, unlinkSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { seedFlow } from '../agent/demo-data.ts';

test('reset restores flow demo records and preserves other records', () => {
  const cwd = process.cwd(), dir = mkdtempSync(join(tmpdir(),'cargo-demo-')), data = join(dir,'data'); mkdirSync(data);
  const names = ['locations','customers','drivers','shipments','activity'];
  const put = (name: string, value: unknown) => writeFileSync(join(data,name+'.json'),JSON.stringify(value));
  const read = (name: string) => JSON.parse(readFileSync(join(data,name+'.json'),'utf8'));
  put('locations',[{id:'L1',name:'Main office'},{id:'L2',name:'Central warehouse'}]);
  put('customers',[{id:'real',name:'Existing'}]); put('drivers',[]);
  put('shipments',[{id:'existing',customerId:'real'},{id:'TEST-S1',customerId:'test',item:'Box',kg:2,fee:5,status:'delivered',handoverCode:'1234'}]);
  put('activity',[{id:'TEST-S1',action:'deliver'}]);
  try {
    process.chdir(dir); seedFlow();
    const rows = read('shipments'); rows.find((s: any) => s.id === 'DEMO-S1').status = 'delivered'; put('shipments',rows);
    seedFlow(true);
    assert.equal(read('shipments').find((s: any) => s.id === 'DEMO-S1').status,'expected');
    assert.ok(read('shipments').some((s: any) => s.id === 'existing'));
    assert.ok(read('customers').some((c: any) => c.id === 'real'));
    assert.ok(!read('shipments').some((s: any) => s.id === 'TEST-S1'));
    assert.ok(!read('activity').some((a: any) => a.id === 'TEST-S1'));
    const demo = read('shipments').filter((s: any) => s.id?.startsWith('DEMO-S'));
    assert.equal(demo.length,15);
    assert.equal(new Set(demo.map((s: any) => s.id)).size,15);
    assert.equal(read('customers').filter((c: any) => c.id.startsWith('DEMO-C')).length,3);
    assert.equal(read('drivers').filter((d: any) => d.id.startsWith('DEMO-D')).length,3);
    for (const c of read('customers').filter((c: any) => c.id.startsWith('DEMO-C')))
      assert.equal(demo.filter((s: any) => s.customerId === c.id).length,5);
  } finally {
    process.chdir(cwd); for (const name of names) unlinkSync(join(data,name+'.json')); rmdirSync(data); rmdirSync(dir);
  }
});
