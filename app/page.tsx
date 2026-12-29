'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import ConversationPreview from './conversation-preview';
import ShipmentWorkspace from './shipment-workspace';
import CargoInsights from './cargo-insights';
import { inboxSlots } from './inbox-order';

const forms = {
  customers: [['name','Name'],['phone','Phone'],['area','Area'],['item','Item'],['kg','Kg'],['fee','Fee ($)']],
  drivers: [['name','Name'],['phone','Phone'],['vehicle','Vehicle'],['plate','Plate'],['maxKg','Maximum kg'],['price','Price ($)']],
};
type Kind = keyof typeof forms;
const numeric = new Set(['kg','fee','maxKg','price']);
type Records = { customers: any[]; drivers: any[]; shipments: any[]; locations: any[] };
type View = 'staff' | 'customer' | 'driver';
const staffTabs = ['Overview', 'Cargo assistant', 'Customers', 'Drivers', 'Locations', 'Shipments', 'Agent activity'] as const;
type StaffTab = typeof staffTabs[number];

export default function Dashboard() {
  const [records, setRecords] = useState<Records | null>(null);
  const [activity, setActivity] = useState<any[]>([]);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [testTiming, setTestTiming] = useState(false);
  const [view, setView] = useState<View>('staff');
  const [tab, setTab] = useState<StaffTab>('Overview');
  const [selected, setSelected] = useState('');
  const [directorySearch, setDirectorySearch] = useState('');
  const resetDialog = useRef<HTMLDialogElement>(null);
  const [resetError, setResetError] = useState('');
  function openReset() { setResetError(''); resetDialog.current?.showModal(); }
  async function resetDemo() {
    setBusy(true); setResetError('');
    try {
      const r = await fetch('/api/demo', { method:'POST' }); const result = await r.json();
      if (!r.ok) throw new Error(result.error || 'Could not reset demo data');
      await refresh(); setNotice('Demo data restored.'); resetDialog.current?.close();
    } catch (e) { setResetError(e instanceof Error ? e.message : 'Could not reset demo data'); }
    finally { setBusy(false); }
  }
  const mainLocations = (records?.locations ?? []).filter(l => ['main office','central warehouse'].includes(l.name.trim().toLowerCase()));
  const matchesDirectory = (p: any) => `${p.name ?? ''} ${p.phone ?? ''} ${p.plate ?? ''}`.toLowerCase().includes(directorySearch.trim().toLowerCase());
  function openInbox(role: 'customer' | 'driver', id: string) { setView(role); setSelected(id); setNotice(''); }
  async function refresh() {
    const r = await fetch('/api/records', { cache: 'no-store' });
    if (!r.ok) throw new Error('Could not load records');
    setRecords(await r.json());
    const log = await fetch('/api/actions', { cache: 'no-store' });
    if (log.ok) setActivity(await log.json());
  }
  async function act(action: string, id: string, extra: Record<string,unknown> = {}) {
    setBusy(true); setNotice('Running…');
    try {
      const r = await fetch('/api/actions', { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({ action, id, ...extra }) });
      const result = await r.json();
      if (!r.ok) throw new Error(result.error || 'Action failed');
      const review = result.events?.find((event: any) => event.kind === 'staff');
      setNotice(review ? review.detail : 'Action completed');
    } catch (e) { setNotice(e instanceof Error ? e.message : 'Action failed'); }
    finally { setBusy(false); await refresh().catch(() => {}); }
  }
  useEffect(() => {
    refresh().catch(e => setNotice(e.message));
    void fetch('/api/settings').then(r => r.json()).then(s => setTestTiming(s.testMode === true)).catch(() => {});
    const timer = setInterval(() => { void refresh().catch(() => {}); }, 5000);
    return () => clearInterval(timer);
  }, []);
  async function changeTiming(testMode: boolean) {
    try {
      const r = await fetch('/api/settings',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({testMode})});
      if (!r.ok) throw new Error('Could not save timing setting');
      setTestTiming((await r.json()).testMode);
    } catch (e) { setNotice(e instanceof Error ? e.message : 'Could not save setting'); }
  }
  useEffect(() => {
    if (view === 'driver' && !selected && records?.drivers.length)
      setSelected(inboxSlots(records.drivers, undefined, 'driver')[0]);
  }, [view, selected, records]);
  async function createShipment(data: Record<string,unknown>) {
    setBusy(true);
    try {
      const r = await fetch('/api/shipments', { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify(data) });
      const result = await r.json();
      if (!r.ok) throw new Error(result.error || 'Could not add shipment');
      setNotice('Added shipment ' + result.id); await refresh(); return true;
    } catch (e) { setNotice(e instanceof Error ? e.message : 'Could not add shipment'); return false; }
    finally { setBusy(false); }
  }
  async function submit(e: FormEvent<HTMLFormElement>, kind: Kind) {
    e.preventDefault();
    const form = e.currentTarget;
    const data: Record<string, string | number> = Object.fromEntries(new FormData(form)) as Record<string,string>;
    for (const k of numeric) if (k in data) data[k] = Number(data[k]);
    setBusy(true);
    try {
      const r = await fetch('/api/records', { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({ kind, data }) });
      const result = await r.json();
      if (!r.ok) throw new Error(result.error || 'Could not save');
      setNotice('Added ' + result.id); form.reset(); await refresh();
    } catch (e) { setNotice(e instanceof Error ? e.message : 'Request failed'); }
    finally { setBusy(false); }
  }
  const people = view === 'customer' ? records?.customers ?? [] : records?.drivers ?? [];
  const person = view === 'driver' ? people.find(p => p.id === selected) : people.find(p => p.id === selected) ?? people.find(p => records?.shipments.some(s =>
    view === 'customer' ? s.customerId === p.id && ['notified','delivery_confirm'].includes(s.status)
      : s.driver === p.id && s.status === 'offered')) ?? people[0];
  return <div className="shell"><aside className="sidebar"><div className="brand">Cargo Desk</div><p className="muted">Local dashboard</p>
    <nav aria-label="Dashboard views">{(['staff','customer','driver'] as View[]).map(role => <button key={role}
      className={view === role ? 'active' : ''} aria-current={view === role ? 'page' : undefined}
      onClick={() => { if (view !== role) { setView(role); setSelected(''); } }}>{role[0].toUpperCase() + role.slice(1)} view</button>)}</nav>
    {view === 'staff' && <nav className="staff-tabs" aria-label="Staff workspace tabs"><span>Staff workspace</span>
      {staffTabs.map(t => <button key={t} className={tab === t ? 'active' : ''} aria-current={tab === t ? 'page' : undefined}
        onClick={() => { setTab(t); setNotice(''); setDirectorySearch(''); }}>{t}</button>)}</nav>}
  </aside><main>
    {notice && <p className={'notice ' + (view !== 'staff' ? 'toast-notice' : '')} role="status">{notice}</p>}
    {view === 'staff' ? <>{tab !== 'Shipments' && <div className="view-heading"><div><p className="eyebrow">Staff workspace</p><h1>{tab === 'Overview' ? 'Cargo staff dashboard' : tab}</h1><p className="muted">{tab === 'Overview' ? 'Manage arrivals, drivers and agent activity.' : 'Manage ' + tab.toLowerCase() + ' from this tab.'}</p></div>
      <span className="status-pill">Local demo</span></div>}
      {tab === 'Overview' && <><div className="stats"><div><small>Customers</small><strong>{records?.customers.length ?? '—'}</strong></div>
        <div><small>Drivers available</small><strong>{records?.drivers.filter(d => d.free).length ?? '—'}</strong></div>
        <div><small>Awaiting approval</small><strong>{records?.shipments.filter(s => s.status === 'arrived').length ?? '—'}</strong></div></div>
      <section><h2>Workspace sections</h2><div className="quick-links">{staffTabs.slice(1).map(t => <button className="quick-link" key={t} onClick={() => setTab(t)}><strong>{t}</strong><span>Open section →</span></button>)}</div></section>
      <section><h2>Demo data</h2><p className="muted">Restore the sample shipment workflow for testing.</p><button className="secondary" onClick={openReset}>Reset demo data</button></section>
      <section><h2>Timing settings</h2><label><input type="checkbox" checked={testTiming} onChange={e => void changeTiming(e.target.checked)} /> Fast testing</label>
        <p className="muted">{testTiming ? 'Offers: 1 minute · Waiting: 2 minutes' : 'Offers: 10 minutes · Waiting: 30 minutes'}. Applies to new deadlines.</p></section></>}
    {tab === 'Cargo assistant' && <CargoInsights records={records} />}
    {(['Customers','Drivers'] as StaffTab[]).includes(tab) && <div className="grid">{(Object.keys(forms) as Kind[]).filter(kind => kind === tab.toLowerCase()).map(kind => <section key={kind}>
      <details className="add-panel"><summary className="button primary">+ Add {kind === 'customers' ? 'customer' : kind === 'drivers' ? 'driver' : 'location'}</summary>
      <h2>{kind === 'customers' ? 'Add customer and shipment' : kind === 'drivers' ? 'Add driver' : 'Add location'}</h2>
      <form onSubmit={e => submit(e, kind)}>{forms[kind].map(([key,label]) => <label key={key}>{label}
        {key === 'type' ? <select name={key} required><option value="office">Office</option><option value="warehouse">Warehouse</option><option value="other">Other</option></select> : <input name={key} required type={numeric.has(key) ? 'number' : 'text'}
          min={numeric.has(key) ? (key.toLowerCase().includes('kg') ? '0.01' : '0') : undefined} step={numeric.has(key) ? 'any' : undefined}/>
        }</label>)}{kind === 'customers' && <><label>Arrival date<input name="arrivalDate" type="date" required /></label>
        <label>Arrival location<select name="locationId" required defaultValue=""><option value="">Choose location</option>
          {mainLocations.map(l => <option key={l.id} value={l.id}>{l.name} · {l.type}</option>)}</select></label></>}
        <button disabled={busy}>Save {kind === 'customers' ? 'customer' : kind === 'drivers' ? 'driver' : 'location'}</button></form></details>
    </section>)}</div>}
    {tab === 'Shipments' && <ShipmentWorkspace shipments={records?.shipments ?? []} customers={records?.customers ?? []} drivers={records?.drivers ?? []}
      locations={records?.locations ?? []} activity={activity} busy={busy} act={act} create={createShipment} openInbox={openInbox} openReset={openReset} />}
    {tab === 'Locations' && <section><h2>Locations</h2>{mainLocations.map(l => <article className="shipment" key={l.id}>
      <strong>{l.name}</strong><p>{l.type} · {l.hours}</p>
      <form onSubmit={async e => { e.preventDefault(); const address = new FormData(e.currentTarget).get('address');
        try { const r = await fetch('/api/records',{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({id:l.id,address})});
          if (!r.ok) throw new Error((await r.json()).error); await refresh(); setNotice('Address saved.');
        } catch (error) { setNotice(error instanceof Error ? error.message : 'Could not save address'); } }}>
        <label>Address or directions<input name="address" defaultValue={l.address ?? ''} placeholder="Street, area or landmark" required maxLength={300} /></label>
        <button className="secondary">Save address</button></form></article>)}</section>}
    {tab === 'Agent activity' && <section><h2>Loop history</h2><p className="muted">Loop steps and simulated messages appear here.</p>
      {activity.length ? activity.map((entry,i) => <article key={i} className="shipment"><strong>Customer {entry.id} · {entry.action}</strong>
        <p className="muted">{entry.time}</p>{entry.events.map((event: any,j: number) => <pre key={j}>Step {event.step} · {event.kind} · {String(event.detail).replace(/\*\d{4}\*/g,'[code hidden]')}</pre>)}</article>) : <p>No actions yet.</p>}
    </section>}
    {tab === 'Customers' && <section><h2>Customer directory</h2><label>Search customers<input value={directorySearch} onChange={e => setDirectorySearch(e.target.value)} placeholder="Name or phone" /></label>
      <div className="table-wrap"><table><thead><tr><th>Name</th><th>Phone</th><th>Area</th><th>Shipments</th><th>Action</th></tr></thead>
      <tbody>{records?.customers.filter(matchesDirectory).map(c => <tr key={c.id}><td>{c.name}</td><td>{c.phone || 'Missing'}</td><td>{c.area || '—'}</td><td>{records.shipments.filter(s => s.customerId === c.id).length}</td>
        <td><button className="secondary compact" onClick={() => openInbox('customer',c.id)}>Open inbox</button></td></tr>)}</tbody></table></div></section>}
    {tab === 'Drivers' && <section><h2>Driver directory</h2><label>Search drivers<input value={directorySearch} onChange={e => setDirectorySearch(e.target.value)} placeholder="Name, phone or plate" /></label>
      <div className="table-wrap"><table><thead><tr><th>Name</th><th>Phone</th><th>Vehicle</th><th>Plate</th><th>Capacity</th><th>Availability</th><th>Action</th></tr></thead>
      <tbody>{records?.drivers.filter(matchesDirectory).map(d => <tr key={d.id}><td>{d.name || d.id}</td><td>{d.phone || 'Missing'}</td><td>{d.vehicle}</td><td>{d.plate || '—'}</td><td>{d.maxKg} kg</td>
        <td><span className={'status-pill ' + (d.free ? '' : 'muted-pill')}>{d.free ? 'Free' : 'Busy'}</span></td><td><button className="secondary compact" onClick={() => openInbox('driver',d.id)}>Open inbox</button></td></tr>)}</tbody></table></div></section>}</> :
    <ConversationPreview key={view} role={view} people={people} person={person} shipments={records?.shipments ?? []} activity={activity}
      busy={busy} respond={(action,id,answer) => { void act(action,id,{answer, code:action === 'driver_complete' ? answer : undefined, role:view, actorId:person?.id}); }}
      select={setSelected} exit={() => { setView('staff'); setSelected(''); }} />}
    <dialog ref={resetDialog} className="timeline-dialog reset-dialog"><div className="dialog-heading"><div><p className="eyebrow">Testing tools</p><h2>Reset demo data?</h2></div></div>
      <div className="reset-content"><p>This returns FLOW and TEST demo shipments to Expected at Central warehouse, clears their activity and frees demo drivers. FLOW customers and drivers are restored. Other records are kept.</p>
        {resetError && <p className="attention-note" role="alert">{resetError}</p>}
        <div className="actions"><button className="secondary" disabled={busy} onClick={() => resetDialog.current?.close()}>Cancel</button>
          <button disabled={busy} onClick={resetDemo}>{busy ? 'Restoring…' : 'Restore demo data'}</button></div></div>
    </dialog>
  </main></div>;
}
