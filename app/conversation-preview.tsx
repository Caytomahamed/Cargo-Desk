'use client';

import { useEffect, useRef, useState } from 'react';
import { shipmentKey } from '../agent/shipments';
import { driverJobsFor, inboxSlots } from './inbox-order';

type Props = {
  role: 'customer' | 'driver'; people: any[]; person: any; shipments: any[]; activity: any[];
  select: (id: string) => void; exit: () => void; busy: boolean;
  respond: (action: string, id: string, answer: string) => void;
};
type Message = { text: string; outgoing: boolean; time: string; shipment: string };
function MessageText({ text }: { text: string }) {
  const localText = text.replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z/g, value => new Date(value).toLocaleString());
  return <>{localText.split(/(\*\d{4}\*)/g).map((part,i) => /^\*\d{4}\*$/.test(part)
    ? <strong className="handover-code" key={i}>{part.slice(1,-1)}</strong> : part)}</>;
}

export default function ConversationPreview({ role, people, person, shipments, activity, select, exit, busy, respond }: Props) {
  const historyRef = useRef<HTMLDivElement>(null);
  function initialSlots() { return inboxSlots(people, person?.id, role); }
  const [slotIds, setSlotIds] = useState<string[]>(initialSlots);
  useEffect(() => { if (!slotIds.length && people.length) setSlotIds(initialSlots()); }, [people, slotIds.length]);
  const assigned = role === 'driver' ? driverJobsFor(shipments, person?.id) : shipments.filter(s => s.customerId === person?.id);
  const isPending = (s: any) => role === 'customer' ? ['notified','delivery_time','delivery_confirm','waiting_driver'].includes(s.status) ||
    (s.status === 'time_agreement' && !s.agreement?.customerAccepted)
    : ['offered','time_agreement'].includes(s.status) && s.driver === person?.id && !s.agreement?.driverAccepted;
  const pending = assigned.filter(isPending);
  const visiblePeople = slotIds.map(id => people.find(p => p.id === id)).filter(Boolean);
  function needsReply(p: any) {
    return shipments.some(s => role === 'customer'
      ? s.customerId === p.id && (['notified','delivery_time','delivery_confirm','waiting_driver'].includes(s.status) ||
        (s.status === 'time_agreement' && !s.agreement?.customerAccepted))
      : s.driver === p.id && ['offered','time_agreement'].includes(s.status) && !s.agreement?.driverAccepted);
  }
  const messages: Message[] = [];
  const answerLabels: Record<string,string> = { pickup:'Pickup', delivery:'Delivery', yes:'Yes, deliver', no:'No, pickup' };
  for (const entry of [...activity].reverse()) {
    if (!assigned.some(s => shipmentKey(s) === entry.id)) continue;
    if (role === 'customer' && ['reply','choice','confirm_delivery'].includes(entry.action) && entry.message)
      messages.push({ text: answerLabels[entry.message] ?? entry.message, outgoing:false, time:entry.time, shipment:entry.id });
    if (entry.action === role + '_chat' && entry.message)
      messages.push({ text:entry.message, outgoing:false, time:entry.time, shipment:entry.id });
    for (const event of entry.events ?? []) {
      if (event.kind !== 'send_message') continue;
      try {
        const detail = JSON.parse(event.detail);
        const msg = detail.input ?? detail;
        if (msg.to === person?.id && typeof msg.message === 'string')
          messages.push({ text:msg.message, outgoing:true, time:entry.time, shipment:entry.id });
      } catch { /* Older activity may not contain a message. */ }
    }
  }
  // A seeded or older pending offer may have no chat history yet.
  for (const s of pending) {
    if (!messages.some(m => m.outgoing && m.shipment === shipmentKey(s)))
      messages.push({ shipment:shipmentKey(s), outgoing:true, time:s.statusSince ?? s.createdAt ?? '',
        text:role === 'driver' ? `${s.item} · ${s.kg} kg · Delivery $${s.deliveryPrice ?? '—'}. Ma aqbashay?`
          : s.status === 'delivery_time' ? 'Fadlan dooro taariikhda iyo waqtiga gaarsiinta.'
          : s.status === 'delivery_confirm' ? `Waqtiga: ${s.deliveryTime}. Wadarta: $${s.quotedTotal}. Ma hubtaa?`
          : s.status === 'waiting_driver' ? 'Darawalladu hadda way mashquulsan yihiin. Fadlan sug, waan ku soo ogeysiin doonaa.'
          : `${s.item} waa soo gaartay. Pickup mise delivery?` });
  }
  const lastOutgoing = new Map<string,number>();
  messages.forEach((m,i) => { if (m.outgoing) lastOutgoing.set(m.shipment,i); });
  useEffect(() => { if (historyRef.current) historyRef.current.scrollTop = historyRef.current.scrollHeight; }, [person?.id]);

  function buttons(s: any) {
    const id = shipmentKey(s);
    const suggest = <form className="time-suggest" onSubmit={e => {
      e.preventDefault(); const value = new FormData(e.currentTarget).get('time') as string;
      const date = new Date(value); if (Number.isFinite(date.getTime())) respond('time_suggest',id,date.toISOString());
    }}><label>Suggest another time<input type="datetime-local" name="time" required /></label><button disabled={busy}>Suggest</button></form>;
    if (s.agreement && ['offered','time_agreement'].includes(s.status)) return <>
      <button disabled={busy} onClick={() => respond('time_accept',id,'accept')}>Accept time</button>
      {role === 'driver' && <button className="secondary" disabled={busy} onClick={() => respond('driver',id,'reject')}>Reject job</button>}{role === 'customer' && suggest}</>;
    if (role === 'driver') return <><button disabled={busy} onClick={() => respond('driver',id,'accept')}>Accept</button>
      <button className="secondary" disabled={busy} onClick={() => respond('driver',id,'reject')}>Reject</button></>;
    if (s.status === 'delivery_time') return <>
      <form className="time-suggest" onSubmit={e => { e.preventDefault(); const date = new Date(new FormData(e.currentTarget).get('time') as string);
        if (Number.isFinite(date.getTime())) respond('delivery_time',id,date.toISOString()); }}>
        <label>Custom date and time<input type="datetime-local" name="time" required /></label><button disabled={busy}>Propose</button></form></>;
    if (s.status === 'waiting_driver') return <><button disabled={busy} onClick={() => respond('reschedule',id,'time')}>Dooro waqti kale</button>
      <button className="secondary" disabled={busy} onClick={() => respond('reschedule',id,'pickup')}>Pickup</button></>;
    if (s.status === 'delivery_confirm') return <><button disabled={busy} onClick={() => respond('confirm_delivery',id,'yes')}>Yes, deliver</button>
      <button className="secondary" disabled={busy} onClick={() => respond('confirm_delivery',id,'no')}>No, pickup</button></>;
    return <><button disabled={busy} onClick={() => respond('choice',id,'pickup')}>Pickup</button>
      <button className="secondary" disabled={busy} onClick={() => respond('choice',id,'delivery')}>Delivery</button></>;
  }
  return <>
    <div className="view-heading"><div><p className="eyebrow">Conversation workspace</p>
      <h1>{role === 'customer' ? 'Customer' : 'Driver'} inbox</h1><p className="muted">Local conversation preview</p></div>
      <button className="secondary" onClick={exit}>Exit preview</button></div>
    <div className={'chat-layout ' + (role === 'driver' ? 'driver-layout' : '')}><div className="chat-list"><h2>Conversations</h2>
      {visiblePeople.map(p => <button key={p.id} className={'chat-person ' + (p.id === person?.id ? 'chosen' : '')} onClick={() => select(p.id)}>
        <span className="avatar">{(p.name || p.id).slice(0,1).toUpperCase()}</span><span className="person-label"><strong>{p.name || p.id}</strong>
          <small>{p.phone || 'No phone'}</small>{needsReply(p) && <span className="reply-indicator">Reply needed</span>}</span>
      </button>)}
      {!visiblePeople.length && <p className="muted">No conversations available.</p>}
    </div><div className="chat-panel"><header className="chat-header"><span className="avatar">{(person?.name || '?').slice(0,1).toUpperCase()}</span>
      <div><strong>{person?.name || 'Select a record'}{role === 'driver' && person ? ` · ${person.id}` : ''}</strong><small>{person?.phone || 'No phone'}</small></div></header>
      {role === 'driver' && assigned.length > 0 && <div className="driver-jobs" aria-label="Driver jobs">
        {assigned.map(s => <div className="driver-job" key={shipmentKey(s)}><strong>{shipmentKey(s)} · {s.item}</strong>
          <small>{(s.rejectedDrivers ?? []).includes(person?.id) ? 'Rejected' : s.status}{s.deliveryTime ? ` · ${s.deliveryTime}` : ''}</small></div>)}
      </div>}
      <div className="chat-history" ref={historyRef}><span className="chat-date">Conversation</span>
        {role === 'customer' && assigned.filter(s => ['delivered','collected'].includes(s.status)).map(s => <div className="agreement-summary" key={'rating-' + shipmentKey(s)}>
          <strong>{shipmentKey(s)} · Order rating</strong>{s.rating != null ? <small>Rated {s.rating}/5</small> : <>
            <small>How was your order?</small><div className="quick-replies">{[1,2,3,4,5].map(n => <button key={n} disabled={busy}
              onClick={() => respond('rate_delivery',shipmentKey(s),String(n))}>{n}</button>)}</div></>}</div>)}
        {assigned.filter(s => (role === 'driver'
          ? s.driver === person?.id && s.status === 'assigned' && s.officePickupCode
          : s.paid && s.customerId === person?.id && ['handover','picked_up'].includes(s.status) && s.handoverCode)).map(s =>
          <div className="agreement-summary" key={'code-' + shipmentKey(s)}>
            <small>{shipmentKey(s)} · {s.item}</small>
            <strong>{role === 'driver' ? 'Driver’s office code' : 'Customer handover code'}</strong>
            <strong className="handover-code">{role === 'driver' ? s.officePickupCode : s.handoverCode}</strong>
            {role === 'driver' && <small>Give this shipment ID and office code to staff when collecting the cargo.</small>}
          </div>)}
        {role === 'driver' && assigned.filter(s => s.driver === person?.id && s.status === 'picked_up').map(s => <form key={shipmentKey(s)}
          className="detail-action-form" onSubmit={e => { e.preventDefault(); const code = new FormData(e.currentTarget).get('code') as string;
            respond('driver_complete',shipmentKey(s),code); }}><strong>{shipmentKey(s)} · {s.item}</strong>
          <label>Customer’s handover code<input name="code" inputMode="numeric" required /></label>
          <small>Ask the customer for their handover code after delivering {shipmentKey(s)}.</small>
          <button disabled={busy}>Done</button></form>)}
        {assigned.filter(s => s.agreement && ['offered','time_agreement','time_problem','assigned'].includes(s.status)).map(s => <div className="agreement-summary" key={shipmentKey(s)}>
          <strong>{shipmentKey(s)} · {new Date(s.agreement.time).toLocaleString()}</strong>
          <small>Proposed by {s.agreement.proposedBy} · Waiting for {[
            !s.agreement.customerAccepted && 'customer', !s.agreement.driverAccepted && 'driver'
          ].filter(Boolean).join(' and ') || 'confirmation'}</small>
          {pending.some(p => shipmentKey(p) === shipmentKey(s)) && ['offered','time_agreement'].includes(s.status) && <div className="quick-replies">{buttons(s)}</div>}
        </div>)}
        {messages.length ? messages.map((m,i) => {
          const action = pending.find(s => shipmentKey(s) === m.shipment && lastOutgoing.get(m.shipment) === i);
          return <div key={i} className={'bubble ' + (m.outgoing ? 'from-office' : 'from-person')}>
            <div><MessageText text={m.text} /></div>{m.time && <time>{new Date(m.time).toLocaleTimeString([], { hour:'2-digit', minute:'2-digit' })}</time>}
            {action && !action.agreement && <div className="quick-replies">{buttons(action)}</div>}
          </div>;
        }) : <p className="chat-empty">No simulated messages yet.</p>}
        {role === 'customer' && assigned.filter(s => ['offered','waiting_driver'].includes(s.status)).map(s =>
          <p className="chat-date" key={shipmentKey(s)}>{s.item} · Waiting for driver acceptance</p>)}
      </div>
      <div className="chat-footer">Local preview · Messages are simulated</div>
    </div></div>
  </>;
}
