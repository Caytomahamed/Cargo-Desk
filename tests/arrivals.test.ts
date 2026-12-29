import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, unlinkSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performAction } from '../agent/dashboard-actions.ts';
import { newShipment } from '../agent/shipments.ts';

test('schedule, bulk notify and choose pickup or delivery using fake data', async () => {
  const original = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), 'cargo-arrivals-'));
  const data = join(dir, 'data'); mkdirSync(data);
  const files = ['customers','drivers','shipments','locations','activity'];
  const d = new Date();
  const date = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  const put = (name: string, value: unknown) => writeFileSync(join(data,name+'.json'),JSON.stringify(value));
  put('customers',[{id:'1',name:'Test A',phone:'0001'},{id:'2',name:'Test B',phone:'0002'},{id:'3',name:'Test C',phone:'0003'}]);
  put('drivers',[{id:'D1',name:'Test Driver',phone:'0009',plate:'TEST',maxKg:10,price:5,free:true}]);
  put('shipments',[{customerId:'1',item:'Shoes',kg:2,fee:10,status:'arrived'},{customerId:'2',item:'Box',kg:3,fee:12,status:'arrived'},{customerId:'3',item:'Bag',kg:1,fee:5,status:'arrived'}]);
  put('locations',[{id:'L1',name:'Office',type:'office',hours:'08:00–17:00'}]); put('activity',[]);
  try {
    process.chdir(dir);
    for (const id of ['1','2','3']) await performAction({action:'schedule',id,arrivalDate:date,locationId:'L1',ready:true});
    const sent = await performAction({action:'bulk',ids:['1','2','3']});
    assert.match(sent[0].detail,/3 simulated/);
    await performAction({action:'choice',id:'1',answer:'pickup'});
    await performAction({action:'choice',id:'2',answer:'delivery'});
    let rows = JSON.parse(readFileSync(join(data,'shipments.json'),'utf8'));
    assert.equal(rows[1].status,'delivery_time');
    await performAction({action:'delivery_time',id:'2',answer:new Date(Date.now()+86400000).toISOString()});
    const offer = await performAction({action:'confirm_delivery',id:'2',answer:'yes'});
    assert.ok(!offer.some(e => e.detail.includes('0009')));
    rows = JSON.parse(readFileSync(join(data,'shipments.json'),'utf8'));
    assert.equal(rows[0].status,'pickup'); assert.equal(rows[1].status,'offered');
    assert.equal(rows[1].deliveryPrice,5);
    await performAction({action:'driver',id:'2',answer:'reject'});
    rows = JSON.parse(readFileSync(join(data,'shipments.json'),'utf8'));
    assert.equal(rows[1].status,'waiting_driver');
    put('drivers',[{id:'D1',name:'Test Driver',phone:'0009',plate:'TEST',maxKg:10,price:5,free:true},
      {id:'D2',name:'Second Driver',phone:'0010',plate:'TEST2',maxKg:10,price:6,free:true}]);
    const secondOffer = await performAction({action:'retry_driver',id:'2'});
    assert.ok(!secondOffer.some(e => e.detail.includes('0010') || e.detail.includes('0002')));
    const accepted = await performAction({action:'time_accept',id:'2',role:'driver',actorId:'D2'});
    assert.ok(accepted.some(e => e.detail.includes('0010')));
    assert.ok(accepted.some(e => e.detail.includes('0002')));
    await performAction({action:'choice',id:'3',answer:'delivery'});
    await performAction({action:'delivery_time',id:'3',answer:new Date(Date.now()+86400000).toISOString()});
    await performAction({action:'confirm_delivery',id:'3',answer:'no'});
    rows = JSON.parse(readFileSync(join(data,'shipments.json'),'utf8'));
    assert.equal(rows[2].status,'pickup');
    const extra = newShipment(rows, { customerId:'1', item:'Second box', kg:2, fee:8, arrivalDate:date, locationId:'L1' });
    rows.push(extra); put('shipments',rows);
    await performAction({action:'schedule',id:extra.id,arrivalDate:date,locationId:'L1',ready:true});
    await performAction({action:'approve',id:extra.id});
    await performAction({action:'choice',id:extra.id,answer:'pickup'});
    rows = JSON.parse(readFileSync(join(data,'shipments.json'),'utf8'));
    assert.equal(rows[0].status,'pickup'); assert.equal(rows[3].status,'pickup');
    assert.ok(rows[3].statusSince); assert.ok(rows[3].history.length >= 3);
    await assert.rejects(performAction({action:'approve',id:'1'}));
  } finally {
    process.chdir(original);
    for (const file of files) unlinkSync(join(data,file+'.json'));
    rmdirSync(data); rmdirSync(dir);
  }
});
