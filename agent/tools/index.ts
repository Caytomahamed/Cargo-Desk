import { load, save, text } from "../memory/store.ts";
import { shipmentKey, changeShipment } from '../shipments.ts';
import { checkDriverTime } from '../delivery-agreement.ts';
type Args = Record<string, string>;
const tool = (name: string, description: string, keys: string[], run: (a: Args) => unknown) => ({
  run,
  spec: { name, description, input_schema: { type: "object",
    properties: Object.fromEntries(keys.map((k) => [k, { type: "string" }])), required: keys } },
});
function update(id: string, change: Record<string, unknown>) {
  const all = load("shipments.json");
  const s = all.find((x: any) => shipmentKey(x) === id);
  if (!s) return "No such customer";
  changeShipment(s, change, change.status === 'offered' ? 'A suitable free driver was offered the shipment' : undefined);
  save("shipments.json", all);
  return s;
}
export const tools = [
  tool("get_customer", "Customer, shipment and memory by shipment ID", ["id"], ({ id }) => {
    const shipment = load('shipments.json').find((s: any) => shipmentKey(s) === id);
    const customerId = shipment?.customerId ?? id;
    return { customer: load('customers.json').find((c: any) => c.id === customerId), shipment,
      memory: load('memory.json')[customerId] ?? [] };
  }),
  tool("read_cargo_rules", "Office and payment rules", [], () => text("cargo-rules.md")),
  tool("send_message", "Message a customer or driver", ["to", "message"], ({ to, message }) => {
    console.log(`\n  [to ${to}] ${message}`);
    return "sent";
  }),
  tool("set_choice", "choice is pickup or delivery", ["id", "choice"], ({ id, choice }) =>
    ["pickup", "delivery"].includes(choice) ? update(id, { status: choice === 'delivery' ? 'delivery_time' : 'pickup' }) : "Invalid choice"),
  tool("offer_driver", "Pick a free driver for a delivery", ["id"], ({ id }) => {
    const s = load("shipments.json").find((x: any) => shipmentKey(x) === id);
    if (s?.status !== "delivery" || !s.deliveryTime || !s.deliveryConfirmed) return "Customer has not confirmed a delivery time and price";
    const drivers = load("drivers.json");
    const d = drivers.find((x: any) => {
      if (!x.free || x.maxKg < s.kg || (s.rejectedDrivers ?? []).includes(x.id)) return false;
      try { if (s.agreement) checkDriverTime(load('shipments.json'), id, x.id, s.agreement.time); }
      catch { return false; }
      return true;
    });
    if (!d) return "No free driver. Offer pickup or waiting, and ask_staff.";
    d.free = false;
    save('drivers.json', drivers);
    update(id, { status: "offered", driver: d.id, deliveryPrice: d.price });
    return { driver: d.id, deliveryPrice: d.price, shipmentFee: s.fee, total: s.fee + d.price };
  }),
  tool("save_memory", "Remember a fact about a customer", ["id", "fact"], ({ id, fact }) => {
    const m = load("memory.json");
    (m[id] ??= []).push(fact);
    save("memory.json", m);
    return "saved";
  }),
  tool("ask_staff", "Ask a human", ["question"], ({ question }) => {
    console.log(`\n  [STAFF] ${question}`);
    return "Staff will answer later. Do not promise anything.";
  }),
];
