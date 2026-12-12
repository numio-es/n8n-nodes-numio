const test = require('node:test');
const assert = require('node:assert/strict');
const { Expression, executeFilter, FilterValueSchema } = require('n8n-workflow');
const flow = require('../examples/margin-check.json');
const metadata = require('../nodes/Numio/Numio.node.json');

const [, list, limit, summary, filter] = flow.nodes;

test('Manual margin check reads at most 45 reports and stops at the filter', () => {
  assert.equal(flow.active, false);
  assert.deepEqual(flow.nodes.map(node => node.type), [
    'n8n-nodes-base.manualTrigger', metadata.node, 'n8n-nodes-base.limit',
    metadata.node, 'n8n-nodes-base.filter',
  ]);
  for (const [index, node] of flow.nodes.entries()) {
    assert.equal(node.credentials, undefined);
    const next = flow.nodes[index + 1];
    assert.deepEqual(flow.connections[node.name], next
      ? { main: [[{ node: next.name, type: 'main', index: 0 }]] }
      : undefined);
  }
  assert.deepEqual(list.parameters, { operation: 'entities' });
  assert.deepEqual(limit.parameters, { maxItems: 45, keep: 'firstItems' });
  assert.deepEqual(summary.parameters, { operation: 'summary', entityId: '={{ $json.id }}' });
});

test('n8n keeps only complete reports with positive revenue and a numeric margin below 10%', () => {
  const rule = FilterValueSchema.parse(filter.parameters.conditions);
  function passes(overrides) {
    const $json = { coverage: 'complete', revenue: 10000, margin_pct: 8, ...overrides };
    const conditions = rule.conditions.map(condition => ({
      ...condition,
      leftValue: Expression.resolveWithoutWorkflow(condition.leftValue.slice(1), { $json, Number }),
    }));
    return executeFilter({ ...rule, conditions });
  }

  for (const margin_pct of [-3, 0, 8, 9.99]) {
    assert.equal(passes({ margin_pct }), true);
  }
  for (const margin_pct of [10, 25, null, undefined, '8', NaN, -Infinity]) {
    assert.equal(passes({ margin_pct }), false);
  }
  for (const revenue of [0, -1, null, '10000', Infinity]) {
    assert.equal(passes({ revenue }), false);
  }
  for (const coverage of ['partial', 'empty']) {
    assert.equal(passes({ coverage }), false);
  }
});
