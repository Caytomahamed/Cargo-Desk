import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, unlinkSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performAction, getActivity } from '../agent/dashboard-actions.ts';

test('staff confirms payment and shares contacts after driver acceptance', async () => {
  const original = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), 'cargo-actions-'));
  const data = join(dir, 'data');
  mkdirSync(data);
  const files: string[] = [];
  const put = (name: string, value: unknown) => {
    const file = join(data, name + '.json');
    if (!files.includes(file)) files.push(file);
    writeFileSync(file, JSON.stringify(value));
  };
  put('customers', [{ id: '1', name: 'Test Customer', phone: '0001', area: 'North' }]);
  put('drivers', [{ id: 'D1', name: 'Test Driver', phone: '0002', plate: 'TEST', free: false }]);
  put('locations', []);
  put('shipments', [{ customerId: '1', status: 'offered', driver: 'D1' }]);
  files.push(join(data, 'activity.json'));
  try {
    process.chdir(dir);
    const events = await performAction({ action: 'driver', id: '1', answer: 'accept' });
    assert.equal(events.filter(e => e.kind === 'send_message').length, 3);
    const codes = await performAction({ action: 'paid', id: '1' });
    assert.equal(codes.filter(e => e.kind === 'send_message').length, 0);
    const shipments = JSON.parse(readFileSync(join(data, 'shipments.json'), 'utf8'));
    assert.equal(shipments[0].status, 'assigned');
    assert.equal(shipments[0].paid, true);
    assert.equal(getActivity().length, 2);
    await assert.rejects(performAction({ action: 'driver', id: '1', answer: 'accept' }));
  } finally {
    process.chdir(original);
    for (const file of files) unlinkSync(file);
    rmdirSync(data); rmdirSync(dir);
  }
});
