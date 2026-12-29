import { load, save } from './memory/store.ts';
import { localDate } from './shipments.ts';

// Only remove records belonging to the previous demo datasets.
export function seedFlow(reset = false) {
  const locations = load('locations.json');
  const warehouse = locations.find((l: any) => l.name.trim().toLowerCase() === 'central warehouse');
  if (!warehouse) throw new Error('Central warehouse must exist first');
  const customers = ['Ayaan Demo','Hassan Demo','Hodan Demo'].map((name,i) => ({
    id:`DEMO-C${i+1}`, name, phone:`000000300${i+1}`, area:['North','Central','South'][i]
  }));
  const drivers = ['Driver One','Driver Two','Driver Three'].map((name,i) => ({
    id:`DEMO-D${i+1}`, name, phone:`000000400${i+1}`, vehicle:'Car', plate:`DEMO-0${i+1}`,
    maxKg:100, price:8+i, free:true
  }));
  const now = new Date().toISOString();
  const items = ['Shoes','Books','Blender','Clothes','Fan'];
  const shipments = customers.flatMap((c,i) => items.map((item,j) => {
    const n = i*5+j+1;
    return { id:`DEMO-S${n}`, customerId:c.id, item, kg:j+2, fee:12+j*3,
      locationId:warehouse.id, arrivalDate:localDate(), status:'expected', ready:false,
      createdAt:now, statusSince:now, history:[{time:now,reason:'Demo shipment added',changes:{status:'expected',locationId:warehouse.id}}] };
  }));
  const oldCustomerNames: Record<string,string> = {'1':'Test Ahmed','2':'Test Hodan','3':'Test Ali'};
  const oldDriverNames: Record<string,string> = {D1:'Test Driver One',D2:'Test Driver Two'};
  const oldCustomers: any[] = load('customers.json');
  const legacyCustomerIds = new Set(oldCustomers.filter(c => oldCustomerNames[c.id] === c.name || /^(TEST|FLOW)-C\d+$/.test(c.id)).map(c => c.id));
  const oldShipments: any[] = load('shipments.json');
  const removedIds = new Set(oldShipments.filter(s => /^(TEST|FLOW|DEMO)-S\d+$/.test(s.id ?? '') ||
    (!s.id && legacyCustomerIds.has(s.customerId))).map(s => s.id ?? s.customerId));
  const oldDrivers: any[] = load('drivers.json');
  function merge(file: string, existing: any[], fresh: any[], legacy: (r: any) => boolean) {
    const ids = new Set(fresh.map(r => r.id));
    const kept = reset ? existing.filter(r => !ids.has(r.id) && !legacy(r)) : existing;
    const added = fresh.filter(r => !kept.some(x => x.id === r.id));
    save(file,[...kept,...added]); return added.length;
  }
  const result = {
    customers:merge('customers.json',oldCustomers,customers,c => legacyCustomerIds.has(c.id)),
    drivers:merge('drivers.json',oldDrivers,drivers,d => /^(TEST|FLOW)-D\d+$/.test(d.id) || oldDriverNames[d.id] === d.name),
    shipments:merge('shipments.json',oldShipments,shipments,s => removedIds.has(s.id ?? s.customerId))
  };
  if (reset) {
    const activity = load('activity.json') as any[];
    save('activity.json',activity.filter(a => !removedIds.has(a.id) && !shipments.some(s => s.id === a.id)));
  }
  return result;
}
