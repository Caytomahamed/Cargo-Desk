import { load, save } from './memory/store.ts';
import { runAgent, type LoopEvent } from './loop.ts';
import { tools } from './tools/index.ts';
import { shipmentKey, changeShipment, shipmentStage } from './shipments.ts';
import { randomInt } from 'node:crypto';
import { futureTime, checkDriverTime, proposeTime } from './delivery-agreement.ts';
import { offerDurations } from './offer-timing.ts';

function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}
function messageEvent(to: string, message: string): LoopEvent {
  return { step: 0, kind: 'send_message', detail: JSON.stringify({ to, message }) };
}
function recordActivity(id: string, action: string, events: LoopEvent[], message?: string) {
  const log = activity();
  log.unshift({ id, action, ...(message ? { message } : {}), time: new Date().toISOString(), events });
  save('activity.json', log.slice(0, 200));
}
function waitForDriver(id: string, now: number): LoopEvent[] {
  const rows = load('shipments.json'), row = rows.find((s: any) => shipmentKey(s) === id);
  const notify = !row.driverWaitSince;
  changeShipment(row, {status:'waiting_driver', driver:null, offerExpiresAt:null,
    driverWaitSince:new Date(now).toISOString(), driverWaitUntil:new Date(now + offerDurations().waiting).toISOString()});
  save('shipments.json',rows);
  return notify ? [messageEvent(row.customerId, 'Darawalladu hadda way mashquulsan yihiin. Fadlan sug, waan ku soo ogeysiin doonaa.')] : [];
}
function offerDriver(id: string, first = false, now = Date.now()): LoopEvent[] {
  const current = load('shipments.json').find((s: any) => shipmentKey(s) === id);
  if ((current.offerAttempts ?? 0) >= 3) return waitForDriver(id,now);
  const result: any = tools.find(t => t.spec.name === 'offer_driver')!.run({ id });
  const shipment = load('shipments.json').find((s: any) => shipmentKey(s) === id);
  if (typeof result === 'string') {
    return waitForDriver(id,now);
  }
  const rows = load('shipments.json'), row = rows.find((s: any) => shipmentKey(s) === id);
  changeShipment(row,{offerAttempts:(row.offerAttempts ?? 0)+1, offerExpiresAt:new Date(now + offerDurations().offer).toISOString()});
  save('shipments.json',rows);
  return [...(first ? [messageEvent(shipment.customerId, 'Fadlan sug, darawal ayaan kuu raadinaynaa.')] : []),
    messageEvent(result.driver, `Rarka: ${shipment.item}, ${shipment.kg} kg. Waqtiga: ${shipment.agreement?.time ?? shipment.deliveryTime}. Qiimaha gaarsiintu waa $${result.deliveryPrice}. Ma aqbashay?`)];
}
function pickupMessage(id: string, s: any): LoopEvent[] {
  const location = load('locations.json').find((l: any) => l.id === s.locationId);
  if (location && !s.handoverCode) {
    const rows = load('shipments.json'), row = rows.find((r: any) => shipmentKey(r) === id);
    s.handoverCode = newHandoverCode(); row.handoverCode = s.handoverCode; save('shipments.json',rows);
  }
  return location ? [messageEvent(s.customerId, `Soo qaadashada rarka ${s.item}\nGoobta: ${location.name}\nCinwaanka: ${location.address || 'Fadlan la xiriir shaqaalaha.'}\nSaacadaha: ${location.hours}\nKhidmadda: $${s.fee}\nLambarka rarka: ${id}\nKoodhka wareejinta: *${s.handoverCode}*\nMarka aad rarka qaadanayso, koodhka sii shaqaalaha xafiiska.`)]
    : [{ step: 0, kind: 'staff', detail: 'Collection location missing' }];
}
function newHandoverCode(excluded: string[] = []) {
  const used = new Set([...excluded, ...(load('shipments.json') as any[]).flatMap(s => [s.handoverCode, s.officePickupCode, ...(s.usedHandoverCodes ?? [])]).filter(Boolean)]);
  if (used.size >= 9000) throw new Error('No handover codes available');
  let code: string;
  do { code = String(randomInt(1000,10000)); } while (used.has(code));
  return code;
}
function issueHandover(s: any) {
  s.handoverCode ??= newHandoverCode();
  return messageEvent(s.customerId, `Soo qaadashada rarka ${s.item}\nLambarka rarka: ${shipmentKey(s)}\nKoodhka wareejinta: *${s.handoverCode}*. Fadlan koodhkan sii shaqaalaha xafiiska markaad rarka qaadanayso.`);
}
function issueOfficeCode(s: any): LoopEvent[] {
  s.officePickupCode = newHandoverCode();
  const office = load('locations.json').find((l: any) => l.id === s.locationId);
  return [messageEvent(s.driver, `Lambarka rarka: ${shipmentKey(s)}\nKoodhka ka qaadashada ${office?.name ?? 'xafiiska'}: *${s.officePickupCode}*. U sheeg shaqaalaha markaad timaaddo. Ka codso macmiilka koodhka markaad alaabta gaarsiiso.`),
  ];
}
function verifyHandover(s: any, rows: any[], code: unknown, expected: string, step: 'office'|'delivery') {
  if (typeof code === 'string' && code === expected && !(s.usedHandoverCodes ?? []).includes(code)) {
    (s.usedHandoverCodes ??= []).push(code);
    return;
  }
  const attempts = (s.codeAttempts?.[step] ?? 0) + 1;
  s.codeAttempts = {...s.codeAttempts,[step]:attempts};
  if (attempts >= 3) changeShipment(s,{status:'code_problem',problemStep:step,problemReason:'Three incorrect handover codes',
    previousStatus:s.status},'Three incorrect handover codes; staff review required');
  save('shipments.json',rows);
  throw new Error(attempts >= 3 ? 'Three incorrect codes. Shipment moved to Problems.' : `Incorrect code (${attempts}/3).`);
}

function activity() {
  try { return load('activity.json'); } catch (e: any) { if (e.code === 'ENOENT') return []; throw e; }
}
export function getActivity() { return activity(); }

// Process deadlines on dashboard refresh and before actions. Each transition is persisted.
export function checkDriverOffers(now = Date.now()) {
  const ids = (load('shipments.json') as any[]).map(shipmentKey);
  for (const id of ids) {
    const rows = load('shipments.json'), s = rows.find((r: any) => shipmentKey(r) === id);
    if (s.status === 'waiting_driver' && s.driverWaitUntil && Date.parse(s.driverWaitUntil) <= now) {
      changeShipment(s,{status:'driver_problem', problemReason:'No driver after waiting', problemStep:'driver search'},'Driver wait exceeded the deadline');
      save('shipments.json',rows);
      recordActivity(id,'driver_problem',[{step:0,kind:'staff',detail:'Driver wait expired; staff review required'}]);
    } else if (['offered','time_agreement'].includes(s.status) && !s.agreement?.driverAccepted &&
      s.offerExpiresAt && Date.parse(s.offerExpiresAt) <= now) {
      const drivers = load('drivers.json'), driver = drivers.find((d: any) => d.id === s.driver);
      if (driver) { driver.free = true; save('drivers.json',drivers); }
      (s.rejectedDrivers ??= []).push(s.driver);
      changeShipment(s,{status:'delivery',driver:null,offerExpiresAt:null},'Driver offer timed out');
      save('shipments.json',rows);
      recordActivity(id,'driver_timeout',offerDriver(id,false,now));
    }
  }
}

// Called when the local dashboard refreshes. Each reminder and alert is recorded once.
export function checkOverdue() {
  const rows = load('shipments.json');
  const now = Date.now(), day = 24 * 60 * 60 * 1000;
  let changed = false;
  for (const s of rows) {
    if (s.status !== 'notified') continue;
    const notified = Date.parse(s.notifiedAt ?? s.statusSince ?? '');
    if (!Number.isFinite(notified)) continue;
    if (!s.remindedAt && now - notified >= day) {
      const time = new Date(now).toISOString();
      changeShipment(s, { remindedAt:time }, 'No customer reply after 24 hours; one reminder sent');
      recordActivity(shipmentKey(s), 'reminder', [messageEvent(s.customerId, 'Fadlan noo sheeg haddii aad soo qaadanayso ama laguu keenayo.')]);
      changed = true;
    } else if (s.remindedAt && !s.staffAlertAt && now - Date.parse(s.remindedAt) >= day) {
      const time = new Date(now).toISOString();
      changeShipment(s, { staffAlertAt:time }, 'No reply after the reminder; staff review required');
      recordActivity(shipmentKey(s), 'staff_alert', [{ step:0, kind:'staff', detail:'No reply after reminder. Staff review required.' }]);
      changed = true;
    }
  }
  if (changed) save('shipments.json', rows);
}

export async function performAction(input: any) {
  checkDriverOffers();
  const { action, id, message, answer } = input ?? {};
  if (action === 'bulk') {
    if (!Array.isArray(input.ids) || !input.ids.length) throw new Error('Select ready shipments');
    const results = [];
    for (const selectedId of [...new Set(input.ids)] as string[]) {
      try { await performAction({ action: 'approve', id: selectedId }); results.push(selectedId); }
      catch (e) { throw new Error(`Sent ${results.length} before stopping: ${e instanceof Error ? e.message : 'Invalid shipment'}`); }
    }
    return [{ step: 0, kind: 'done', detail: `Sent ${results.length} simulated arrival messages` }];
  }
  if (typeof id !== 'string') throw new Error('Choose a shipment');
  const shipments = load('shipments.json');
  const s = shipments.find((x: any) => shipmentKey(x) === id);
  if (!s) throw new Error('Shipment not found');
  let events: LoopEvent[] = [];
  if (action === 'advance') {
    const locations = load('locations.json');
    const stage = shipmentStage(s, locations);
    if (stage === 'expected') {
      const warehouse = locations.find((l: any) => l.id === input.locationId && l.type === 'warehouse')
        ?? locations.find((l: any) => l.type === 'warehouse');
      if (!warehouse) throw new Error('Add a warehouse first');
      changeShipment(s, { status:'warehouse', locationId:warehouse.id, ready:false, arrivalDate:today() }, 'Staff confirmed arrival at warehouse');
      events = [{ step:0, kind:'staff', detail:'Marked at warehouse' }];
    } else if (stage === 'warehouse') {
      const office = locations.find((l: any) => l.id === input.locationId && l.type === 'office');
      if (!office) throw new Error('Choose an office');
      changeShipment(s, { status:'ready', locationId:office.id, ready:true, arrivalDate:today() }, 'Staff confirmed the shipment is ready at the office');
      events = [{ step:0, kind:'staff', detail:'Marked ready at office' }];
    } else throw new Error('This shipment has no warehouse step pending');
    save('shipments.json', shipments);
  } else if (action === 'approve') {
    if (!['arrived','ready'].includes(s.status)) throw new Error('Only ready shipments can be approved');
    const location = load('locations.json').find((l: any) => l.id === s.locationId);
    if (!s.ready || !s.arrivalDate || s.arrivalDate > today() || location?.type !== 'office') throw new Error('Set an arrived date and mark the shipment ready at an office first');
    const customer = load('customers.json').find((c: any) => c.id === s.customerId);
    if (!customer?.phone) throw new Error('Customer phone is missing');
    events = [messageEvent(s.customerId, [
      `Salaan ${customer.name}, rarkaaga waa soo gaaray ${location.name}.`, '',
      'Faahfaahinta dalabka', `Lambarka: ${shipmentKey(s)}`, `Alaabta: ${s.item}`,
      `Miisaanka: ${s.kg} kg`, `Khidmadda: $${s.fee}`, `Goobta: ${location.name}`,
      `Saacadaha: ${location.hours ?? 'La xiriir shaqaalaha'}`, `Taariikhda: ${s.arrivalDate}`, '',
      'Ma rabtaa inaad soo qaadato mise in laguu geeyo?'
    ].join('\n'))];
    s.notifiedAt = new Date().toISOString();
    changeShipment(s, { status: 'notified' }, 'Staff approved the arrival notification'); save('shipments.json', shipments);
  } else if (action === 'schedule') {
    if (!['arrived','expected'].includes(s.status)) throw new Error('Only unsent shipments can be scheduled');
    const { arrivalDate, locationId, ready } = input;
    if (typeof arrivalDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(arrivalDate) ||
      !load('locations.json').some((l: any) => l.id === locationId) || typeof ready !== 'boolean') throw new Error('Choose date and location');
    if (ready && arrivalDate > today()) throw new Error('A future shipment cannot be marked ready');
    if (ready && !load('locations.json').some((l: any) => l.id === locationId && l.type === 'office')) throw new Error('Ready shipments must be at an office');
    changeShipment(s, { arrivalDate, locationId, ready, status: arrivalDate > today() ? 'expected' : 'arrived' }); save('shipments.json', shipments);
    events = [{ step: 0, kind: 'staff', detail: ready ? 'Shipment marked ready' : 'Shipment schedule updated' }];
  } else if (action === 'choice') {
    if (s.status !== 'notified' || !['pickup','delivery'].includes(answer)) throw new Error('No pending customer choice');
    changeShipment(s, { status: answer === 'delivery' ? 'delivery_time' : 'pickup' }, `Customer selected ${answer}`); save('shipments.json', shipments);
    events = answer === 'pickup' ? pickupMessage(id, s)
      : [messageEvent(s.customerId, 'Fadlan dooro taariikhda iyo waqtiga gaarsiinta.')];
  } else if (action === 'delivery_time') {
    if (s.status !== 'delivery_time') throw new Error('Choose a delivery time');
    const time = futureTime(answer);
    const driver = load('drivers.json').find((d: any) => d.free && d.maxKg >= s.kg);
    if (!driver) {
      changeShipment(s, { deliveryTime:time, proposedDeliveryTime:time });
      save('shipments.json', shipments);
      events = waitForDriver(id,Date.now());
    } else {
      const deliveryPrice = Number(driver.price);
      changeShipment(s, { status:'delivery_confirm', deliveryTime:time, proposedDeliveryTime:time, quotedDeliveryPrice:deliveryPrice, quotedTotal:Number(s.fee) + deliveryPrice });
      save('shipments.json', shipments);
      events = [messageEvent(s.customerId, `Waqtiga: ${time}. Wadarta: $${s.quotedTotal}. Ma hubtaa?`)];
    }
  } else if (action === 'confirm_delivery') {
    if (s.status !== 'delivery_confirm' || !['yes','no'].includes(answer)) throw new Error('No pending delivery confirmation');
    if (answer === 'yes') futureTime(s.proposedDeliveryTime);
    if (answer === 'yes') proposeTime(s, s.proposedDeliveryTime, 'customer');
    changeShipment(s, { status: answer === 'yes' ? 'delivery' : 'pickup', deliveryConfirmed:answer === 'yes' }, answer === 'yes' ? 'Customer confirmed delivery' : 'Customer chose pickup instead'); save('shipments.json', shipments);
    events = answer === 'yes' ? offerDriver(id, true) : pickupMessage(id, s);
  } else if (action === 'retry_driver') {
    if (!['waiting_driver','driver_problem'].includes(s.status) || !s.deliveryConfirmed) throw new Error('Customer must confirm the delivery time and price first');
    s.offerAttempts = 0; s.driverWaitSince = null; s.driverWaitUntil = null;
    changeShipment(s, { status: 'delivery' }); save('shipments.json', shipments);
    events = offerDriver(id);
  } else if (action === 'reschedule') {
    if (s.status !== 'waiting_driver' || !['time','pickup'].includes(answer)) throw new Error('No pending delivery choice');
    s.deliveryConfirmed = false; s.noDriverNotified = false;
    changeShipment(s, { status:answer === 'time' ? 'delivery_time' : 'pickup' }); save('shipments.json', shipments);
    events = answer === 'time' ? [messageEvent(s.customerId, 'Fadlan dooro taariikhda iyo waqtiga gaarsiinta.')] : pickupMessage(id,s);
  } else if (['staff_question','customer_chat','driver_chat'].includes(action)) {
    const role = input.role;
    if (!['customer','driver'].includes(role) || (action === 'customer_chat' && role !== 'customer') ||
      (action === 'driver_chat' && role !== 'driver')) throw new Error('Choose a conversation');
    const participant = role === 'customer' ? s.customerId : s.driver;
    if (!participant || input.actorId !== participant) throw new Error('Shipment is not in this conversation');
    if (typeof answer !== 'string' || !answer.trim() || answer.trim().length > 2000) throw new Error('Enter a message up to 2000 characters');
    events = action === 'staff_question' ? [messageEvent(participant, `Rarka ${shipmentKey(s)}: ${answer.trim()}`)] : [];
  } else if (action === 'reply') {
    if (!['notified','pickup','delivery','waiting_driver','offered','assigned'].includes(s.status)) throw new Error('Approve the shipment first');
    if (typeof message !== 'string' || !message.trim()) throw new Error('Enter a customer reply');
    events = await runAgent(`Customer ${id} says: ${message.trim()}`);
  } else if (action === 'paid') {
    s.paid = true;
    if (s.status === 'pickup') {
      changeShipment(s, { status:'handover' }, 'Staff confirmed pickup payment; handover code issued');
      events = [issueHandover(s)];
    } else if (s.status === 'assigned' && !s.officePickupCode) {
      events = issueOfficeCode(s);
    } else events = [{ step: 0, kind: 'staff', detail: 'Payment confirmed by staff' }];
    save('shipments.json', shipments);
  } else if (action === 'collect' || action === 'driver_complete') {
    const delivery = action === 'driver_complete';
    if (delivery && (input.role !== 'driver' || input.actorId !== s.driver)) throw new Error('Only the assigned driver can complete delivery');
    const expected = delivery ? 'picked_up' : 'handover';
    if (s.status !== expected || !s.handoverCode)
      throw new Error('Handover code does not match or shipment is not ready');
    if (delivery) verifyHandover(s,shipments,input.code,s.handoverCode,'delivery');
    else if (input.code !== s.handoverCode) throw new Error('Handover code does not match');
    changeShipment(s, { status:delivery ? 'delivered' : 'collected' },
      delivery ? 'Driver confirmed customer handover code' : 'Staff confirmed the pickup handover code');
    delete s.handoverCode;
    if (delivery) {
      const drivers = load('drivers.json'); const driver = drivers.find((d: any) => d.id === s.driver);
      if (driver) { driver.free = true; save('drivers.json', drivers); }
    }
    save('shipments.json', shipments);
    events = delivery ? [messageEvent(s.customerId, `Rarka waa laguu keenay. Lambarka: ${id}. Fadlan qiimee 1 ilaa 5.`),
      messageEvent(s.driver, `Delivered: ${id}. You are free.`), {step:0,kind:'staff',detail:`Delivered: ${id}. Driver is free.`}]
      : [messageEvent(s.customerId, `Rarka waa la guddoonsiiyey. Lambarka: ${id}. Fadlan qiimee 1 ilaa 5.`)];
  } else if (action === 'driver_pickup') {
    if (s.status !== 'assigned' || !s.paid || !s.officePickupCode)
      throw new Error('Enter the driver’s office pickup code');
    verifyHandover(s,shipments,input.code,s.officePickupCode,'office');
    delete s.officePickupCode;
    changeShipment(s, { status:'picked_up' }, 'Staff confirmed the driver picked up the shipment');
    s.handoverCode = newHandoverCode();
    events = [messageEvent(s.customerId, `Darawalku wuu qaaday rarka. Lambarka rarka: ${id}\nKoodhka wareejinta: *${s.handoverCode}*. Sii darawalka marka aad alaabta hesho.`)]; save('shipments.json', shipments);
  } else if (action === 'cancel_shipment') {
    if (typeof input.reason !== 'string' || !input.reason.trim()) throw new Error('Enter a cancellation reason');
    if (['delivered','collected','cancelled','return_pending'].includes(s.status)) throw new Error('Shipment cannot be cancelled');
    const pickedUp = s.status === 'picked_up' || (s.status === 'code_problem' && s.previousStatus === 'picked_up');
    const reason = input.reason.trim().slice(0,500);
    s.usedHandoverCodes = [...(s.usedHandoverCodes ?? []), ...[s.handoverCode,s.officePickupCode].filter(Boolean)];
    delete s.handoverCode; delete s.officePickupCode; s.refundNeeded = !!s.paid;
    changeShipment(s,{status:pickedUp ? 'return_pending' : 'cancelled',cancelReason:reason},'Shipment cancelled: ' + reason);
    if (s.driver && !pickedUp) { const drivers = load('drivers.json'), d = drivers.find((x:any) => x.id === s.driver);
      if (d) { d.free = true; save('drivers.json',drivers); } }
    save('shipments.json',shipments);
    events = [messageEvent(s.customerId,`Cancelled: ${id}. Reason: ${reason}`),
      ...(s.driver ? [messageEvent(s.driver,`Cancelled: ${id}. Reason: ${reason}${pickedUp ? '. Return cargo to office.' : ''}`)] : []),
      {step:0,kind:'staff',detail:`Cancelled: ${id}. Reason: ${reason}${s.refundNeeded ? '. Refund needed' : ''}${pickedUp ? '. Awaiting cargo return' : ''}`}];
  } else if (action === 'confirm_return') {
    if (s.status !== 'return_pending') throw new Error('No cargo return pending');
    const drivers = load('drivers.json'), d = drivers.find((x:any) => x.id === s.driver);
    if (d) { d.free = true; save('drivers.json',drivers); }
    changeShipment(s,{status:'cancelled'},'Staff confirmed cargo returned'); save('shipments.json',shipments);
    events = [{step:0,kind:'staff',detail:`Cargo returned: ${id}. Driver free.`}];
  } else if (action === 'rate_delivery') {
    const rating = Number(answer);
    if (!['delivered','collected'].includes(s.status) || input.role !== 'customer' || input.actorId !== s.customerId || s.rating != null ||
      !Number.isInteger(rating) || rating < 1 || rating > 5) throw new Error('Rating is unavailable');
    s.rating = rating; s.ratedAt = new Date().toISOString(); save('shipments.json',shipments);
    events = [{step:0,kind:'staff',detail:`Customer rated delivery ${rating}/5`}];
  } else if (action === 'office_code') {
    if (s.status !== 'assigned' || !s.paid || !s.driver || s.officePickupCode) throw new Error('Office code cannot be issued');
    events = issueOfficeCode(s); save('shipments.json', shipments);
  } else if (action === 'time_suggest') {
    if (input.role === 'driver') throw new Error('Drivers can accept or reject the delivery offer');
    if (!['offered','time_agreement'].includes(s.status) || !s.agreement) throw new Error('No active time proposal');
    const by = input.role;
    if (!['customer','driver'].includes(by) || input.actorId !== (by === 'customer' ? s.customerId : s.driver)) throw new Error('Invalid participant');
    const time = futureTime(answer);
    if (time === s.agreement.time) throw new Error('Choose a different time');
    checkDriverTime(shipments,id,s.driver,time);
    const failed = (s.agreement.failed ?? 0) + 1;
    proposeTime(s,time,by,failed);
    changeShipment(s,{status:failed >= 3 ? 'time_problem' : 'time_agreement'}, failed >= 3 ? 'Three proposals failed to reach agreement' : `${by} suggested another time`);
    save('shipments.json',shipments);
    events = failed >= 3 ? [{step:0,kind:'staff',detail:'Delivery time needs staff review after three failed proposals'}]
      : [messageEvent(by === 'customer' ? s.driver : s.customerId, `New delivery time: ${time}. Please accept or suggest another time.`)];
  } else if (action === 'time_accept') {
    if (!['offered','time_agreement'].includes(s.status) || !s.agreement) throw new Error('No active time proposal');
    const by = input.role;
    if (!['customer','driver'].includes(by) || input.actorId !== (by === 'customer' ? s.customerId : s.driver)) throw new Error('Invalid participant');
    futureTime(s.agreement.time); checkDriverTime(shipments,id,s.driver,s.agreement.time);
    if (by === 'customer' ? s.agreement.customerAccepted : s.agreement.driverAccepted) throw new Error('Waiting for the other participant');
    if (by === 'customer') s.agreement.customerAccepted = true; else s.agreement.driverAccepted = true;
    if (s.agreement.customerAccepted && s.agreement.driverAccepted) {
      save('shipments.json',shipments);
      return performAction({action:'driver',id,answer:'accept',agreed:true});
    }
    changeShipment(s,{status:'time_agreement'},`${by} accepted the proposed time`); save('shipments.json',shipments);
    events = [messageEvent(by === 'customer' ? s.driver : s.customerId, `Please confirm delivery time: ${s.agreement.time}`)];
  } else if (action === 'staff_time') {
    if (s.status !== 'time_problem') throw new Error('Shipment is not in time problems');
    const time = futureTime(answer), drivers = load('drivers.json');
    const driver = drivers.find((d: any) => d.id === input.driverId && (d.free || d.id === s.driver) && d.maxKg >= s.kg);
    if (!driver) throw new Error('Choose an available suitable driver');
    checkDriverTime(shipments,id,driver.id,time);
    const old = drivers.find((d: any) => d.id === s.driver);
    if (old && old.id !== driver.id) old.free = true;
    driver.free = false; save('drivers.json',drivers);
    s.driver = driver.id; proposeTime(s,time,'staff');
    changeShipment(s,{status:'time_agreement',offerExpiresAt:new Date(Date.now()+offerDurations().offer).toISOString()},'Staff proposed a new delivery time'); save('shipments.json',shipments);
    events = [messageEvent(s.customerId,`Please confirm delivery time: ${time}`),messageEvent(s.driver,`Please confirm delivery time: ${time}`)];
  } else if (action === 'driver') {
    if (!['offered','time_agreement'].includes(s.status) || !['accept','reject'].includes(answer)) throw new Error('No pending driver offer');
    if (answer === 'accept' && s.agreement && (!input.agreed || !s.agreement.customerAccepted || !s.agreement.driverAccepted))
      throw new Error('Both participants must accept the same time');
    const drivers = load('drivers.json');
    const driver = drivers.find((d: any) => d.id === s.driver);
    if (!driver) throw new Error('Driver not found');
    if (answer === 'accept') {
      const customer = load('customers.json').find((c: any) => c.id === s.customerId);
      if (!customer?.phone || !driver.phone) throw new Error('Contact details missing. Staff review required.');
      changeShipment(s, { status: 'assigned' }, 'Driver accepted; contact details exchanged');
      events = [
        messageEvent(s.customerId, `Lambarka rarka: ${id}\nDarawalka: ${driver.name}\nTelefoon: ${driver.phone}\nGaari: ${driver.vehicle ?? '—'} · ${driver.plate ?? '—'}\nWaqtiga: ${s.agreement?.time ?? s.deliveryTime ?? '—'}`),
        messageEvent(driver.id, `Lambarka rarka: ${id}\nMacmiilka: ${customer.name}\nTelefoon: ${customer.phone}\nGoobta: ${customer.area}\nAlaabta: ${s.item} · ${s.kg} kg\nWaqtiga: ${s.agreement?.time ?? s.deliveryTime ?? '—'}`),
        ...issueOfficeCode(s),
      ];
    } else {
      driver.free = true;
      (s.rejectedDrivers ??= []).push(driver.id);
      if (s.agreement) s.agreement.driverAccepted = false;
      changeShipment(s, { status: 'delivery', driver: null }, 'Driver rejected; looking for another driver');
    }
    save('drivers.json', drivers);
    save('shipments.json', shipments);
    if (answer === 'reject') events = offerDriver(id);
  } else throw new Error('Unknown action');
  recordActivity(id, action, events, action === 'reply' ? message.trim() :
    ['staff_question','customer_chat','driver_chat','choice','confirm_delivery'].includes(action) ? answer?.trim() : undefined);
  return events;
}
