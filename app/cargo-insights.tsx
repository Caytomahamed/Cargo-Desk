'use client';
import { useState } from 'react';
import { localDate, shipmentKey, shipmentStage } from '../agent/shipments';

type Records = {customers:any[]; drivers:any[]; shipments:any[]; locations:any[]};
type Turn = {question:string; answer:string};
export function answerCargoQuestion(question: string, data: Records): string {
  const q = question.toLowerCase().trim();
  const {shipments, customers, drivers, locations} = data;
  let rows = [...shipments];
  if (/\btoday\b|maanta/.test(q)) rows = rows.filter(s => s.arrivalDate === localDate());
  for (const l of locations) if (q.includes(l.name.toLowerCase())) rows = rows.filter(s => s.locationId === l.id);
  const customer = customers.find(c => q.includes(c.name.toLowerCase()) || (c.phone && q.includes(c.phone)));
  const driver = drivers.find(d => q.includes(d.name.toLowerCase()) || (d.id && q.includes(d.id.toLowerCase())));
  if (customer) rows = rows.filter(s => s.customerId === customer.id);
  if (driver) rows = rows.filter(s => s.driver === driver.id);
  const id = [...shipments].sort((a,b) => shipmentKey(b).length - shipmentKey(a).length)
    .find(s => q.includes(shipmentKey(s).toLowerCase()));
  if (id) rows = rows.filter(s => shipmentKey(s) === shipmentKey(id));
  const item = shipments.find(s => s.item && q.includes(s.item.toLowerCase()));
  if (item && !id) rows = rows.filter(s => s.item.toLowerCase() === item.item.toLowerCase());
  const statuses: [RegExp,string[]][] = [
    [/needs action|pending action/,['expected','warehouse','ready','pickup','handover','assigned','driver_problem','time_problem']],
    [/waiting for driver|no driver/,['waiting_driver','offered','time_agreement']],
    [/delivered/,['delivered']], [/collected/,['collected']], [/\bready\b/,['ready']],
    [/warehouse/,['warehouse']], [/expected|upcoming/,['expected']], [/notified/,['notified']],
    [/payment pending|unpaid/,['pickup','handover']], [/problems|attention/,['driver_problem','time_problem']]
  ];
  for (const [pattern, stages] of statuses) if (pattern.test(q)) {
    rows = rows.filter(s => stages.includes(shipmentStage(s,locations))); break;
  }
  if (/free drivers|available drivers|drivers available/.test(q)) {
    const free = drivers.filter(d => d.free); return `${free.length} free drivers.\n` + free.map(d => `${d.name} · ${d.maxKg} kg`).join('\n');
  }
  if (/\b(total|sum)\b.*(fee|revenue|price|money)|\bfees\b/.test(q)) return `${rows.length} shipments · total shipment fees $${rows.reduce((n,s) => n + Number(s.fee || 0),0).toFixed(2)}.`;
  if (/weight|kilogram|\bkg\b/.test(q) && !id) return `${rows.length} shipments · total weight ${rows.reduce((n,s) => n + Number(s.kg || 0),0)} kg.`;
  if (/statistic|summary|overview|breakdown|status/.test(q) && !id && !customer && !driver) {
    const counts: Record<string,number> = {};
    for (const s of rows) { const stage = shipmentStage(s,locations) ?? 'unknown'; counts[stage] = (counts[stage] ?? 0)+1; }
    return `${rows.length} shipments, ${customers.length} customers, ${drivers.length} drivers.\n` + Object.entries(counts).map(([k,v]) => `${k}: ${v}`).join('\n');
  }
  if (/how many|count|number of/.test(q)) {
    if (/customers/.test(q) && !customer) return `${customers.length} customers.`;
    if (/drivers/.test(q) && !driver && !/shipment|cargo|job/.test(q)) return `${drivers.length} drivers.`;
    return `${rows.length} matching shipments.`;
  }
  if (id || customer || driver || item || /shipment|cargo|arrival|arriving|list|show/.test(q) || statuses.some(([p]) => p.test(q))) {
    return rows.length ? `${rows.length} matching shipments.\n` + rows.map(s =>
      `${shipmentKey(s)} · ${s.item} · ${s.kg} kg · ${shipmentStage(s,locations)} · ${locations.find(l => l.id === s.locationId)?.name ?? 'Unknown location'} · ${s.arrivalDate ?? 'No date'}`).join('\n') : 'No matching shipments found.';
  }
  return 'I can answer questions about shipment counts, arrivals, status, locations, customers, drivers, weights and fees. Try “Show today’s arrivals” or “Give me a status summary”.';
}

export default function CargoInsights({records}: {records:Records | null}) {
  const [turns,setTurns] = useState<Turn[]>([]);
  const [input,setInput] = useState('');
  const [ai,setAi] = useState(false);
  const [loading,setLoading] = useState(false);
  async function ask(question: string) {
    if (!records || !question.trim() || loading) return;
    setInput('');
    let answer = answerCargoQuestion(question,records);
    if (ai) {
      setLoading(true);
      try {
        const r = await fetch('/api/insights',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({question,previous:turns.slice(-4)})});
        const result = await r.json();
        answer = r.ok ? result.answer : `${result.error}\n\nLocal answer\n${answer}`;
      } catch { answer = `AI unavailable. Local answer\n${answer}`; }
      finally { setLoading(false); }
    }
    setTurns(t => [...t,{question:question.trim(),answer}]);
  }
  return <section className="insights-chat"><div className="view-heading"><div><p className="eyebrow">Staff workspace</p><h1>Cargo assistant</h1><p className="muted">Ask about your current dashboard records.</p></div>
    <button className="secondary" onClick={() => setTurns([])}>New chat</button></div>
    <label><input type="checkbox" checked={ai} onChange={e => setAi(e.target.checked)} /> Use OpenRouter AI</label>
    {ai && <small className="muted">Questions and a cargo snapshot without contact details are sent to OpenRouter.</small>}
    <div className="insights-history">{!turns.length && <><h2>What would you like to know?</h2><div className="quick-links">
      {['Show today’s arrivals','Give me a status summary','How many shipments need action?','Show free drivers'].map(q =>
        <button className="secondary" key={q} onClick={() => ask(q)}>{q}</button>)}</div></>}
      {turns.map((t,i) => <div key={i} className="insights-turn"><p className="insights-question">{t.question}</p><p className="insights-answer">{t.answer}</p></div>)}{loading && <p>Checking cargo records…</p>}</div>
    <form className="insights-input" onSubmit={e => { e.preventDefault(); ask(input); }}><input value={input} onChange={e => setInput(e.target.value)} placeholder="Ask about cargo…" aria-label="Ask about cargo" />
      <button disabled={loading || !records || !input.trim()}>Send</button></form></section>;
}
