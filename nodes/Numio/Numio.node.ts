import type {
	IDataObject, IExecuteFunctions, ILoadOptionsFunctions, INodeExecutionData,
	INodePropertyOptions, INodeType, INodeTypeDescription,
} from 'n8n-workflow';
import { NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';

const operations = {
	summary: 'financial-summary',
	indicators: 'indicators',
	pnl: 'profit-and-loss',
};
type Context = IExecuteFunctions | ILoadOptionsFunctions;
type Entity = IDataObject & { id: string; name: string };

async function get(ctx: Context, path: string, qs: IDataObject) {
	const response = await ctx.helpers.httpRequestWithAuthentication.call(ctx, 'numioApi', {
		url: 'https://app.numio.es/api/automations/v1/' + path,
		method: 'GET',
		qs,
		json: true,
		timeout: 20000,
		disableFollowRedirect: true,
		returnFullResponse: true,
		ignoreHttpStatusErrors: true,
	});
	if (response.statusCode === 429) {
		throw new NodeOperationError(ctx.getNode(),
			'Numio rate limit reached. Retry after ' + (response.headers['retry-after'] || 60) + ' seconds.');
	}
	if (response.statusCode !== 200) {
		throw new NodeOperationError(ctx.getNode(), response.body?.error?.message || 'Check your Numio connection and inputs.');
	}
	const body = response.body;
	const valid = path === 'entities'
		? Array.isArray(body?.items) && Number.isSafeInteger(body.total) && body.total >= 0
			&& body.items.every((item: Entity) => typeof item?.id === 'string' && typeof item.name === 'string')
		: body?.entity_id === qs.entity_id && typeof body.start === 'string' && typeof body.end === 'string'
			&& (path === 'financial-summary'
				? ['revenue', 'expenses', 'profit', 'margin_pct'].every((key) => body[key] === null || Number.isFinite(body[key]))
				: Array.isArray(body.items));
	if (!valid) {
		throw new NodeOperationError(ctx.getNode(), 'Unexpected response from Numio. Check the API connection.');
	}
	return body;
}

async function listEntities(ctx: Context): Promise<Entity[]> {
	const result: Entity[] = [];
	let more = true;
	while (more) {
		const { items, total } = await get(ctx, 'entities', { offset: result.length, limit: 100 });
		result.push(...items);
		more = items.length > 0 && result.length < total;
	}
	return result;
}

export class Numio implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Numio',
		name: 'numio',
		icon: { light: 'file:numio.svg', dark: 'file:numio.svg' },
		usableAsTool: true,
		group: ['input'],
		version: 1,
		subtitle: '={{$parameter["operation"]}}',
		description: 'Read company and customer financial reports from Numio',
		defaults: { name: 'Numio' },
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'numioApi', required: true }],
		properties: [
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				options: [
					{ name: 'Get Financial Indicators', value: 'indicators', action: 'Get financial indicators' },
					{ name: 'Get Financial Summary', value: 'summary', action: 'Get a financial summary' },
					{ name: 'Get Profit and Loss Statement', value: 'pnl', action: 'Get a profit and loss statement' },
					{ name: 'List Entities', value: 'entities', action: 'List entities' },
				],
				default: 'summary',
			},
			{
				displayName: 'Entity Name or ID',
				name: 'entityId',
				type: 'options',
				typeOptions: { loadOptionsMethod: 'getEntities' },
				required: true,
				displayOptions: { hide: { operation: ['entities'] } },
				default: '',
				description: 'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
			},
			{
				displayName: 'Additional Fields',
				name: 'additionalFields',
				type: 'collection',
				placeholder: 'Add Field',
				default: {},
				displayOptions: { hide: { operation: ['entities'] } },
				options: [
					{
						displayName: 'Start Date',
						name: 'start',
						type: 'string',
						default: '',
						placeholder: '2026-01-01',
						description: 'YYYY-MM-DD. Leave both dates blank for the last calendar month.',
					},
					{
						displayName: 'End Date',
						name: 'end',
						type: 'string',
						default: '',
						placeholder: '2026-01-31',
						description: 'Inclusive date in YYYY-MM-DD. Set both dates or neither.',
					},
					{
						displayName: 'Indicator Codes',
						name: 'codes',
						type: 'string',
						default: '',
						placeholder: 'I0002,I0003,I0015',
						description: 'Comma-separated indicator codes. Leave blank for the default set.',
						displayOptions: { show: { '/operation': ['indicators'] } },
					},
				],
			},
		],
	};

	methods = {
		loadOptions: {
			async getEntities(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const entities = await listEntities(this);
				return entities.map(({ id, name }) => ({ name, value: id, description: id }));
			},
		},
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const result: INodeExecutionData[] = [];
		const input = this.getInputData();
		for (let i = 0; i < input.length; i++) {
			try {
				const op = this.getNodeParameter('operation', i) as string;
				if (op === 'entities') {
					for (const entity of await listEntities(this)) {
						result.push({ json: entity, pairedItem: i });
					}
					continue;
				}
				if (!Object.prototype.hasOwnProperty.call(operations, op)) {
					throw new NodeOperationError(this.getNode(), 'Choose a Numio operation.');
				}
				const entityId = this.getNodeParameter('entityId', i) as string;
				const fields = this.getNodeParameter('additionalFields', i, {}) as IDataObject;
				const { start, end } = fields;
				const codes = op === 'indicators' && fields.codes;
				if (!entityId || Boolean(start) !== Boolean(end)) {
					throw new NodeOperationError(this.getNode(), 'Choose an entity and supply both dates or neither.');
				}
				const qs = { entity_id: entityId, ...(start && { start, end }), ...(codes && { codes }) };
				const json = await get(this, operations[op as keyof typeof operations], qs);
				result.push({ json, pairedItem: i });
			} catch (error) {
				const message = error instanceof NodeOperationError ? error.message : 'Numio request failed. Check your connection.';
				if (!this.continueOnFail()) {
					throw new NodeOperationError(this.getNode(), message, { itemIndex: i });
				}
				result.push({ json: { error: message }, pairedItem: i });
			}
		}
		return [result];
	}
}
