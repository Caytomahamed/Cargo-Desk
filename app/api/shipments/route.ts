import { load, save } from '../../../agent/memory/store.ts';
import { newShipment } from '../../../agent/shipments.ts';

export const runtime = 'nodejs';
export async function POST(request: Request) {
  let data: any;
  try { data = await request.json(); } catch { return Response.json({ error: 'Invalid form' }, { status: 400 }); }
  if (!load('customers.json').some((c: any) => c.id === data?.customerId) ||
      !load('locations.json').some((l: any) => l.id === data?.locationId) ||
      typeof data?.arrivalDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(data.arrivalDate) ||
      typeof data?.item !== 'string' || !data.item.trim() ||
      typeof data?.kg !== 'number' || !Number.isFinite(data.kg) || data.kg <= 0 ||
      typeof data?.fee !== 'number' || !Number.isFinite(data.fee) || data.fee < 0)
    return Response.json({ error: 'Choose a customer, location, date and valid shipment details' }, { status: 400 });
  const rows = load('shipments.json');
  const shipment = newShipment(rows, { customerId: data.customerId, locationId: data.locationId,
    arrivalDate: data.arrivalDate, item: data.item.trim(), kg: data.kg, fee: data.fee });
  rows.push(shipment); save('shipments.json', rows);
  return Response.json({ id: shipment.id }, { status: 201 });
}
