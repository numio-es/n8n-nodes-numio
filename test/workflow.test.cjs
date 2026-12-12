const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const flow = require('../examples/last-month.json');

const next = (node, port = 0) => {
  const targets = flow.connections[node.name].main[port];
  assert.equal(targets.length, 1);
  return flow.nodes.find(n => n.name === targets[0].node);
};
const list = flow.nodes.find(n => n.parameters.operation === 'entities');
const guard = next(list);
const loop = next(guard);
const rows = next(loop, 0);
const wait = next(loop, 1);
const report = next(wait);
const sheet = next(rows);
const check = vm.runInNewContext('($input) => { ' + guard.parameters.jsCode + ' }');
const row = vm.runInNewContext('($json) => { ' + rows.parameters.jsCode + ' }');
const pause = vm.runInNewContext('($runIndex) => ' + wait.parameters.amount.slice(3, -2));

test('Pilot loops through reports and upserts only after the final batch', () => {
  assert.equal(flow.active, false);
  assert.equal(loop.type, 'n8n-nodes-base.splitInBatches');
  assert.equal(loop.typeVersion, 3);
  assert.ok(!loop.parameters.options.reset);
  assert.equal(wait.type, 'n8n-nodes-base.wait');
  assert.equal(wait.parameters.resume, 'timeInterval');
  assert.equal(wait.parameters.unit, 'seconds');
  assert.equal(report.parameters.operation, 'summary');
  assert.equal(report.parameters.entityId, '={{ $json.id }}');
  assert.equal(next(report), loop);
  assert.equal(sheet.parameters.operation, 'appendOrUpdate');
  assert.deepEqual(sheet.parameters.columns.matchingColumns, ['report_key']);
});

test('Pilot batches fit the request budgets and preserve distinct report keys', () => {
  const size = loop.parameters.batchSize;
  assert.ok(Number.isInteger(size) && size > 0);
  for (const count of [1, 45, 46, 60, 200, 900]) {
    const input = Array.from({length: count}, (_, i) => ({json: {id: 'customer_' + i}}));
    const entities = check({all: () => input});
    const pages = Math.ceil(count / 100);
    const keys = new Set();
    assert.ok(pages + count <= 1000);
    assert.ok(pages + size <= 60);
    for (let offset = 0; offset < entities.length; offset += size) {
      if (offset > 0) assert.ok(pause(offset / size) > 60);
      for (const {json} of entities.slice(offset, offset + size)) {
        const data = {entity_id: json.id, start:'2026-03-01', end:'2026-03-31', coverage:'complete', revenue:500, margin_pct:0};
        const result = row(data).json;
        assert.ok(result.alert_candidate);
        assert.equal(row({...data, coverage:'partial'}).json.alert_candidate, false);
        assert.equal(row({...data, margin_pct:null}).json.alert_candidate, false);
        assert.equal(row({...data, revenue:0}).json.alert_candidate, false);
        assert.equal(row({...data, revenue:null}).json.alert_candidate, false);
        keys.add(result.report_key);
        keys.add(row(data).json.report_key);
      }
    }
    assert.equal(keys.size, count);
  }
  assert.throws(() => check({all: () => new Array(901)}), /900 entities/);
});
