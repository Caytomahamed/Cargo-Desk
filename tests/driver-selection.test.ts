import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, unlinkSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inboxSlots, driverJobsFor } from '../app/inbox-order.ts';
import { performAction } from '../agent/dashboard-actions.ts';

test('accepting a job keeps driver 2 selected and preserves driver and job order', async () => {
  const cwd = process.cwd(), dir = mkdtempSync(join(tmpdir(),'cargo-driver-view-')), data = join(dir,'data'); mkdirSync(data);
  const files = ['drivers','customers','shipments','locations','activity'];
  const put = (name: string, value: unknown) => writeFileSync(join(data,name+'.json'),JSON.stringify(value));
  const read = (name: string) => JSON.parse(readFileSync(join(data,name+'.json'),'utf8'));
  put('drivers',[{id:'D3',name:'A'},{id:'D1',name:'Z'},{id:'D2',name:'M',phone:'0002'}]);
  put('customers',[{id:'C1',name:'Test',phone:'0001'}]);
  put('shipments',[{id:'S2',customerId:'C1',driver:'D2',status:'offered',item:'Box'},
    {id:'S1',customerId:'C1',driver:'D2',status:'assigned',item:'Books'}]);
  put('locations',[]); put('activity',[]);
  try {
    process.chdir(dir);
    const selectedId = 'D2';
    const slots = inboxSlots(read('drivers'),selectedId,'driver');
    const jobs = driverJobsFor(read('shipments'),selectedId).map(s => s.id);
    await performAction({action:'driver',id:'S2',answer:'accept'});
    assert.equal(read('shipments')[0].status,'assigned');
    assert.equal(selectedId,'D2');
    assert.deepEqual(slots,['D1','D2','D3']);
    assert.deepEqual(inboxSlots(read('drivers'),selectedId,'driver'),slots);
    assert.deepEqual(driverJobsFor(read('shipments'),selectedId).map(s => s.id),jobs);
    assert.deepEqual(jobs,['S1','S2']);
  } finally {
    process.chdir(cwd); for (const name of files) unlinkSync(join(data,name+'.json')); rmdirSync(data); rmdirSync(dir);
  }
});
