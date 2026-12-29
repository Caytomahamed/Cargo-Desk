import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, unlinkSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performAction, checkOverdue, checkDriverOffers } from '../agent/dashboard-actions.ts';
import { newShipment, localDate } from '../agent/shipments.ts';
import { checkDriverTime } from '../agent/delivery-agreement.ts';
import { setTimingSettings, offerDurations } from '../agent/offer-timing.ts';

test('single-step pickup, delivery and overdue reminders', async () => {
  const cwd = process.cwd(), dir = mkdtempSync(join(tmpdir(),'cargo-flow-')), data = join(dir,'data');
  mkdirSync(data);
  const files = ['customers','drivers','locations','shipments','activity'];
  const put = (name: string, value: unknown) => writeFileSync(join(data,name+'.json'),JSON.stringify(value));
  const read = (name: string) => JSON.parse(readFileSync(join(data,name+'.json'),'utf8'));
  put('customers',[{id:'1',name:'Test A',phone:'0001',area:'North'},{id:'2',name:'Test B',phone:'0002',area:'South'},{id:'3',name:'Test C',phone:'0003'}]);
  put('drivers',[{id:'D1',name:'Test Driver',phone:'0009',plate:'TEST',maxKg:20,price:5,free:true}]);
  put('locations',[{id:'W',name:'Warehouse',type:'warehouse'},{id:'O',name:'Office',type:'office',hours:'08–17'}]);
  const shipments: any[] = [];
  for (const customerId of ['1','2','3']) shipments.push(newShipment(shipments,{customerId,item:'Box',kg:2,fee:10,arrivalDate:localDate(),locationId:'W'}));
  put('shipments',shipments); put('activity',[]);
  try {
    process.chdir(dir);
    for (const id of ['S1','S2','S3']) {
      await performAction({action:'advance',id,locationId:'W'});
      await performAction({action:'advance',id,locationId:'O'});
      const notification = await performAction({action:'approve',id});
      const message = JSON.parse(notification[0].detail).message as string;
      assert.ok(message.includes(`Lambarka: ${id}`));
      assert.ok(message.includes('Alaabta: Box'));
      assert.ok(message.includes('Miisaanka: 2 kg'));
      assert.ok(message.includes('Khidmadda: $10'));
      assert.ok(message.includes('Goobta: Office'));
    }
    const pickupChoice = await performAction({action:'choice',id:'S1',answer:'pickup'});
    const selectedCode = read('shipments')[0].handoverCode;
    assert.ok(selectedCode);
    assert.ok(pickupChoice.some(e => e.detail.includes('S1') && e.detail.includes(`*${selectedCode}*`)));
    const pickupCode = await performAction({action:'paid',id:'S1'});
    assert.ok(pickupCode.some(e => e.detail.includes('S1')));
    let rows = read('shipments');
    assert.equal(rows[0].status,'handover');
    assert.equal(rows[0].handoverCode,selectedCode);
    assert.ok(pickupCode.some(e => e.detail.includes(`*${rows[0].handoverCode}*`)));
    const question = await performAction({action:'staff_question',id:'S1',role:'customer',actorId:'1',answer:'Is the box fragile?'});
    assert.ok(question.some(e => e.detail.includes('Is the box fragile?')));
    await performAction({action:'customer_chat',id:'S1',role:'customer',actorId:'1',answer:'Yes, glass.'});
    assert.ok(read('activity').some((a: any) => a.action === 'customer_chat' && a.message === 'Yes, glass.'));
    await assert.rejects(performAction({action:'customer_chat',id:'S1',role:'customer',actorId:'2',answer:'Wrong conversation'}));
    await assert.rejects(performAction({action:'collect',id:'S1',code:'wrong'}));
    await performAction({action:'collect',id:'S1',code:rows[0].handoverCode});
    await performAction({action:'rate_delivery',id:'S1',role:'customer',actorId:'1',answer:'4'});
    await assert.rejects(performAction({action:'rate_delivery',id:'S1',role:'customer',actorId:'1',answer:'5'}));
    await performAction({action:'choice',id:'S2',answer:'delivery'});
    await performAction({action:'delivery_time',id:'S2',answer:new Date(Date.now()+86400000).toISOString()});
    await performAction({action:'confirm_delivery',id:'S2',answer:'yes'});
    const waiting = read('shipments')[1];
    assert.equal(waiting.status,'offered');
    await assert.rejects(performAction({action:'confirm_delivery',id:'S2',answer:'yes'}));
    assert.deepEqual(read('shipments')[1],waiting);
    assert.equal(read('shipments')[1].handoverCode,undefined);
    const acceptance = await performAction({action:'time_accept',id:'S2',role:'driver',actorId:'D1'});
    assert.ok(acceptance.some(e => e.detail.includes('D1')));
    assert.ok(read('shipments')[1].officePickupCode);
    await assert.rejects(performAction({action:'driver_pickup',id:'S2',code:read('shipments')[1].officePickupCode}));
    const codes = await performAction({action:'paid',id:'S2'});
    rows = read('shipments');
    assert.ok(rows[1].officePickupCode); assert.equal(rows[1].handoverCode,undefined);
    assert.ok(acceptance.some(e => e.detail.includes(`*${rows[1].officePickupCode}*`) && e.detail.includes('D1')));
    assert.equal(codes.filter(e => e.kind === 'send_message').length,0);
    await assert.rejects(performAction({action:'driver_pickup',id:'S2',code:'wrong'}));
    await assert.rejects(performAction({action:'driver_pickup',id:'S2',code:selectedCode}));
    assert.equal(read('shipments')[1].status,'assigned');
    const pickup = await performAction({action:'driver_pickup',id:'S2',code:rows[1].officePickupCode});
    rows = read('shipments');
    assert.ok(rows[1].handoverCode); assert.notEqual(rows[1].handoverCode,rows[1].usedHandoverCodes[0]);
    assert.ok(pickup.some(e => e.detail.includes(`*${rows[1].handoverCode}*`) && e.detail.includes('"to":"2"')));
    await assert.rejects(performAction({action:'deliver',id:'S2',code:rows[1].handoverCode}));
    await assert.rejects(performAction({action:'driver_complete',id:'S2',role:'driver',actorId:'OTHER',code:rows[1].handoverCode}));
    await assert.rejects(performAction({action:'driver_complete',id:'S2',role:'driver',actorId:'D1',code:'wrong'}));
    await assert.rejects(performAction({action:'driver_complete',id:'S2',role:'driver',actorId:'D1',code:rows[1].officePickupCode}));
    await performAction({action:'driver_complete',id:'S2',role:'driver',actorId:'D1',code:rows[1].handoverCode});
    await assert.rejects(performAction({action:'driver_complete',id:'S2',role:'driver',actorId:'D1',code:rows[1].handoverCode}));
    await performAction({action:'rate_delivery',id:'S2',role:'customer',actorId:'2',answer:'5'});
    await assert.rejects(performAction({action:'rate_delivery',id:'S2',role:'customer',actorId:'2',answer:'4'}));
    rows = read('shipments');
    assert.equal(rows[0].status,'collected'); assert.equal(rows[1].status,'delivered');
    assert.equal(read('drivers')[0].free,true);
    rows.push({id:'S4',customerId:'3',driver:'D1',status:'picked_up',handoverCode:'9876'}); put('shipments',rows);
    for (let i=0;i<3;i++) await assert.rejects(performAction({action:'driver_complete',id:'S4',role:'driver',actorId:'D1',code:'wrong'}));
    rows = read('shipments'); assert.equal(rows[3].status,'code_problem');
    rows[2].notifiedAt = new Date(Date.now()-25*3600000).toISOString(); put('shipments',rows);
    checkOverdue(); rows = read('shipments'); assert.ok(rows[2].remindedAt);
    rows[2].remindedAt = new Date(Date.now()-25*3600000).toISOString(); put('shipments',rows);
    checkOverdue(); rows = read('shipments'); assert.ok(rows[2].staffAlertAt);
    const count = read('activity').length; checkOverdue(); assert.equal(read('activity').length,count);
    rows = read('shipments');
    rows.push({id:'BEFORE',customerId:'2',driver:'D1',status:'assigned',paid:true,officePickupCode:'4321'});
    put('shipments',rows); put('drivers',[{id:'D1',free:false}]);
    const before = await performAction({action:'cancel_shipment',id:'BEFORE',reason:'Customer request'});
    assert.equal(read('shipments').at(-1).status,'cancelled'); assert.equal(read('shipments').at(-1).refundNeeded,true);
    assert.equal(read('shipments').at(-1).officePickupCode,undefined); assert.equal(read('drivers')[0].free,true);
    assert.ok(before.some(e => e.kind === 'staff' && e.detail.includes('Refund needed')));
    rows = read('shipments'); rows.push({id:'AFTER',customerId:'2',driver:'D1',status:'picked_up',paid:true,handoverCode:'5678'});
    put('shipments',rows); put('drivers',[{id:'D1',free:false}]);
    await performAction({action:'cancel_shipment',id:'AFTER',reason:'Return required'});
    assert.equal(read('shipments').at(-1).status,'return_pending'); assert.equal(read('shipments').at(-1).handoverCode,undefined);
    assert.equal(read('drivers')[0].free,false);
    await assert.rejects(performAction({action:'driver_complete',id:'AFTER',role:'driver',actorId:'D1',code:'5678'}));
    await performAction({action:'confirm_return',id:'AFTER'}); assert.equal(read('drivers')[0].free,true);
  } finally {
    process.chdir(cwd); for (const file of files) unlinkSync(join(data,file+'.json')); rmdirSync(data); rmdirSync(dir);
  }
});

test('three free drivers are offered in turn after time and price confirmation', async () => {
  const cwd = process.cwd(), dir = mkdtempSync(join(tmpdir(),'cargo-drivers-')), data = join(dir,'data');
  mkdirSync(data);
  const files = ['customers','drivers','locations','shipments','activity'];
  const put = (name: string, value: unknown) => writeFileSync(join(data,name+'.json'),JSON.stringify(value));
  const read = (name: string) => JSON.parse(readFileSync(join(data,name+'.json'),'utf8'));
  put('customers',[{id:'C',name:'Test',phone:'0001'}]);
  put('drivers',[1,2,3].map(n => ({id:'D'+n,phone:'000'+n,maxKg:20,price:5,free:true})));
  put('locations',[]); put('activity',[]);
  put('shipments',[{id:'S1',customerId:'C',item:'Box',kg:10,fee:10,status:'notified'}]);
  try {
    process.chdir(dir);
    await performAction({action:'choice',id:'S1',answer:'delivery'});
    await assert.rejects(performAction({action:'confirm_delivery',id:'S1',answer:'yes'}));
    await performAction({action:'delivery_time',id:'S1',answer:new Date(Date.now()+86400000).toISOString()});
    assert.equal(read('shipments')[0].quotedTotal,15);
    const initial = await performAction({action:'confirm_delivery',id:'S1',answer:'yes'});
    assert.ok(initial.some(e => e.detail.includes('Fadlan sug, darawal ayaan kuu raadinaynaa.')));
    for (const n of [1,2]) {
      assert.equal(read('shipments')[0].driver,'D'+n);
      const events = await performAction({action:'driver',id:'S1',answer:'reject'});
      assert.ok(!events.some(e => e.detail.includes('Fadlan sug')));
      assert.equal(read('shipments')[0].status,'offered');
    }
    assert.equal(read('shipments')[0].driver,'D3');
    await performAction({action:'time_accept',id:'S1',role:'driver',actorId:'D3'});
    assert.equal(read('shipments')[0].status,'assigned');
    assert.equal(read('shipments')[0].deliveryTime,read('shipments')[0].agreement.time);
    const rows = read('shipments'); rows.push({id:'S2',customerId:'C',item:'Box',kg:10,fee:10,status:'notified'}); put('shipments',rows);
    const future = (hours: number) => new Date(Date.now()+hours*3600000).toISOString();
    await performAction({action:'choice',id:'S2',answer:'delivery'});
    await performAction({action:'delivery_time',id:'S2',answer:future(24)});
    await performAction({action:'confirm_delivery',id:'S2',answer:'yes'});
    const driver = read('shipments')[1].driver;
    assert.throws(() => checkDriverTime(read('shipments'),'OTHER',driver,read('shipments')[1].agreement.time));
    await assert.rejects(performAction({action:'time_suggest',id:'S2',role:'driver',actorId:driver,answer:future(-1)}));
    await assert.rejects(performAction({action:'time_suggest',id:'S2',role:'driver',actorId:driver,answer:future(25)}));
    await performAction({action:'time_suggest',id:'S2',role:'customer',actorId:'C',answer:future(25)});
    assert.equal(read('shipments')[1].status,'time_agreement');
    await performAction({action:'time_accept',id:'S2',role:'driver',actorId:driver});
    assert.equal(read('shipments')[1].status,'assigned');
    assert.equal(read('shipments')[1].handoverCode,undefined);
    const more = read('shipments'); more.push({id:'S3',customerId:'C',item:'Box',kg:10,fee:10,status:'notified'}); put('shipments',more);
    await performAction({action:'choice',id:'S3',answer:'delivery'});
    await performAction({action:'delivery_time',id:'S3',answer:future(48)});
    await performAction({action:'confirm_delivery',id:'S3',answer:'yes'});
    const d = read('shipments')[2].driver;
    for (let i=0;i<3;i++) await performAction({action:'time_suggest',id:'S3',role:'customer',actorId:'C',answer:future(49+i)});
    assert.equal(read('shipments')[2].status,'time_problem');
    await performAction({action:'staff_time',id:'S3',driverId:d,answer:future(55)});
    assert.equal(read('shipments')[2].agreement.proposedBy,'staff');
    await performAction({action:'time_accept',id:'S3',role:'driver',actorId:d});
    assert.equal(read('shipments')[2].status,'time_agreement');
    await performAction({action:'time_accept',id:'S3',role:'customer',actorId:'C'});
    assert.equal(read('shipments')[2].status,'assigned');
    assert.equal(read('shipments')[2].handoverCode,undefined);
  } finally {
    process.chdir(cwd); for (const file of files) unlinkSync(join(data,file+'.json')); rmdirSync(data); rmdirSync(dir);
  }
});

test('offer deadlines rotate three drivers, wait once, then escalate', async () => {
  const cwd = process.cwd(), dir = mkdtempSync(join(tmpdir(),'cargo-expiry-')), data = join(dir,'data'); mkdirSync(data);
  const files = ['customers','drivers','locations','shipments','activity','settings'];
  const put = (name: string, value: unknown) => writeFileSync(join(data,name+'.json'),JSON.stringify(value));
  const read = (name: string) => JSON.parse(readFileSync(join(data,name+'.json'),'utf8'));
  put('customers',[{id:'C',name:'Test',phone:'0001'}]);
  put('drivers',[1,2,3].map(n => ({id:'D'+n,phone:'000'+n,maxKg:20,price:5,free:true})));
  put('locations',[]); put('activity',[]); put('shipments',[{id:'S',customerId:'C',item:'Box',kg:10,fee:10,status:'notified'}]);
  try {
    process.chdir(dir); setTimingSettings(true);
    assert.deepEqual(offerDurations(),{offer:60000,waiting:120000});
    await performAction({action:'choice',id:'S',answer:'delivery'});
    await performAction({action:'delivery_time',id:'S',answer:new Date(Date.now()+86400000).toISOString()});
    await performAction({action:'confirm_delivery',id:'S',answer:'yes'});
    for (const n of [1,2,3]) {
      const s = read('shipments')[0]; assert.equal(s.driver,'D'+n);
      checkDriverOffers(Date.parse(s.offerExpiresAt)+1);
    }
    const waiting = read('shipments')[0]; assert.equal(waiting.status,'waiting_driver');
    checkDriverOffers(Date.parse(waiting.driverWaitUntil)+1);
    assert.equal(read('shipments')[0].status,'driver_problem');
    checkDriverOffers(Date.parse(waiting.driverWaitUntil)+1000);
    const messages = read('activity').flatMap((a: any) => a.events ?? []).filter((e: any) => e.detail.includes('Darawalladu hadda'));
    assert.equal(messages.length,1); assert.ok(read('drivers').every((d: any) => d.free));
  } finally {
    process.chdir(cwd); for (const file of files) unlinkSync(join(data,file+'.json')); rmdirSync(data); rmdirSync(dir);
  }
});
