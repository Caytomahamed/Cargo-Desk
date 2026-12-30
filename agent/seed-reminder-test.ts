import { load, save } from './memory/store.ts';
import { localDate } from './shipments.ts';

// A clean 3-customer / 3-driver / 1-shipment-each scenario for testing the Telegram bot.
// Each shipment starts at the warehouse, so staff still walk it through Advance (to the
// office) and Approve (sends the arrival message) themselves. The third customer has no
// real Telegram link, so nobody replies and the reminder, then the staff alert, can be
// observed firing once the shipment is approved.
export function seedReminderTest() {
  const locations = load('locations.json');
  const warehouse = locations.find((l: any) => l.type === 'warehouse' && String(l.name ?? '').trim().toLowerCase() === 'central warehouse')
    ?? locations.find((l: any) => l.type === 'warehouse');
  if (!warehouse) throw new Error('Central warehouse is missing');

  const customers = [
    { id: '1', name: 'Cali', phone: '252633148389', area: 'Main office area', demo: true },
    { id: '2', name: 'Hodan', phone: '252637638277', area: 'Main office area', demo: true },
    { id: '3', name: 'Faadumo', phone: '252699000003', area: 'Main office area', demo: true },
  ];
  const drivers = [
    { id: 'D1', name: 'Cayto', phone: '252636717613', vehicle: 'Motorcycle', plate: '33333', maxKg: 10, free: true, demo: true },
    { id: 'D2', name: 'Maxamed', phone: '252636000004', vehicle: 'Motorcycle', plate: '44444', maxKg: 10, free: true, demo: true },
    { id: 'D3', name: 'Guuled', phone: '252699000009', vehicle: 'Motorcycle', plate: '55555', maxKg: 10, free: true, demo: true },
  ];
  const items = [
    { item: 'Shoes', kg: 2, shipment_fee: 15000, delivery_fee: 5000 },
    { item: 'Books', kg: 3, shipment_fee: 17000, delivery_fee: 5000 },
    { item: 'Blender', kg: 4, shipment_fee: 19000, delivery_fee: 5000 },
  ];

  save('customers.json', customers);
  save('drivers.json', drivers);
  save('activity.json', []);

  const date = localDate();
  const shipments = customers.map((customer, i) => {
    const { item, kg, shipment_fee, delivery_fee } = items[i];
    const now = new Date().toISOString();
    return {
      id: 'S' + (i + 1), customerId: customer.id, item, kg, fulfillment: 'delivery',
      shipment_fee, delivery_fee, fee: shipment_fee,
      shipment_fee_paid: true, delivery_fee_paid: true, paid: true, demo: true,
      locationId: warehouse.id, arrivalDate: date, status: 'warehouse', ready: false,
      createdAt: now, statusSince: now,
      history: [{ time: now, reason: 'Staff confirmed arrival at warehouse', changes: { status: 'warehouse', locationId: warehouse.id, ready: false, arrivalDate: date } }],
    };
  });
  save('shipments.json', shipments);
  return { customers: customers.length, drivers: drivers.length, shipments: shipments.length };
}
