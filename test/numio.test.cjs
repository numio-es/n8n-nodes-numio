const test = require('node:test');
const assert = require('node:assert/strict');
const { Numio } = require('../dist/nodes/Numio/Numio.node.js');
const { NumioApi } = require('../dist/credentials/NumioApi.credentials.js');
const node = new Numio();

test('Public package name, credential, examples and documentation agree', () => {
  const pkg = require('../package.json');
  const metadata = require('../dist/nodes/Numio/Numio.node.json');
  const fullName = pkg.name + '.' + node.description.name;
  assert.equal(metadata.node, fullName);
  const repo = pkg.repository.url.replace(/^git\+/, '').replace(/\.git$/, '');
  assert.equal(new NumioApi().documentationUrl, repo + '#set-up');
  assert.equal(metadata.resources.credentialDocumentation[0].url, repo + '#set-up');
  assert.equal(metadata.resources.primaryDocumentation[0].url, repo + '#readme');
  for (const flow of [require('../examples/margin-check.json'), require('../examples/last-month.json')]) {
    const nodes = flow.nodes.filter(n => n.type === fullName);
    assert.equal(nodes.length, 2);
    assert.ok(flow.nodes.every(n => !n.credentials));
  }
});

function context(params, statusCode = 200) {
  const calls = [];
  return {
    calls,
    getNode: () => ({ name: 'Numio', type: 'numio' }),
    getInputData: () => [{ json: {} }],
    getNodeParameter: (key, i, fallback) => params[key] ?? fallback,
    continueOnFail: () => false,
    helpers: {
      async httpRequestWithAuthentication(type, options) {
        calls.push({type, ...options});
        const period = { entity_id:options.qs.entity_id, start:'2026-03-01', end:'2026-03-31', coverage:'complete' };
        const body = options.url.endsWith('/entities')
          ? { items: [{ id:String(options.qs.offset), name:'Synthetic' }], total:2 }
          : options.url.endsWith('/financial-summary')
            ? { ...period, revenue:50, expenses:50, profit:0, margin_pct:0 }
            : { ...period, items:[{ code:'I0002', value:50 }] };
        return { body, statusCode, headers: { 'retry-after':'9' } };
      },
    },
  };
}

test('Credentials call /me, Numio auth and pagination are used for both selectors and list', async () => {
  const credential = new NumioApi();
  assert.equal(credential.test.request.url, '/me');
  assert.equal(credential.authenticate.properties.headers['X-Numio-API-Key'], '={{$credentials.apiKey}}');
  const ctx = context({operation:'entities'});
  const [rows] = await node.execute.call(ctx);
  assert.deepEqual(rows.map(row => row.json.id), ['0','1']);
  assert.deepEqual(ctx.calls.map(call => call.qs.offset), [0,1]);
  assert.ok(ctx.calls.every(c => c.type === credential.name && c.method === 'GET' && c.disableFollowRedirect));
  const options = await node.methods.loadOptions.getEntities.call(ctx);
  assert.deepEqual(options.map(row => row.value), ['0','1']);
  assert.deepEqual(options.map(row => row.description), ['0','1']);
});

test('All three reports preserve values, entity, optional dates and codes', async () => {
  for (const [operation, path] of [['summary','financial-summary'],['pnl','profit-and-loss'],['indicators','indicators']]) {
    const dates = {start:'2026-03-01',end:'2026-03-31'};
    const ctx = context({operation, entityId:'demo', additionalFields:{...dates, codes:'I0002'}});
    const [[item]] = await node.execute.call(ctx);
    assert.equal(item.json.entity_id, 'demo');
    if (operation === 'summary') assert.equal(item.json.margin_pct, 0);
    else assert.equal(item.json.items.length, 1);
    assert.equal(ctx.calls[0].url, 'https://app.numio.es/api/automations/v1/' + path);
    assert.deepEqual(ctx.calls[0].qs, {entity_id:'demo', ...dates, ...(operation === 'indicators' && {codes:'I0002'})});
  }
});

test('Rejects an HTML response, a malformed list or a report for another entity', async () => {
  for (const [operation,body] of [
    ['summary','<html>Unavailable</html>'],
    ['entities',{items:[{name:'Unknown'}],total:1}],
    ['pnl',{entity_id:'other',start:'2026-03-01',end:'2026-03-31',items:[]}],
  ]) {
    const ctx = context({operation,entityId:'demo'});
    ctx.helpers.httpRequestWithAuthentication = async () => ({statusCode:200,body});
    await assert.rejects(node.execute.call(ctx), /Unexpected response/);
  }
});

test('Missing end date, 403, 429 and continue on failure', async () => {
  const params = {operation:'summary', entityId:'demo'};
  await assert.rejects(node.execute.call(context({...params, additionalFields:{start:'2025-01-01'}})), /both dates/);
  await assert.rejects(node.execute.call(context(params,403)), /connection/);
  await assert.rejects(node.execute.call(context(params,429)), /9 seconds/);
  const ctx = context(params, 429);
  ctx.continueOnFail = () => true;
  const [[item]] = await node.execute.call(ctx);
  assert.match(item.json.error, /9 seconds/);
});
