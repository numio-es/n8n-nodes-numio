import type { IAuthenticateGeneric, ICredentialTestRequest, ICredentialType, INodeProperties } from 'n8n-workflow';

export class NumioApi implements ICredentialType {
	name = 'numioApi';
	displayName = 'Numio API';
	documentationUrl = 'https://github.com/realdavid7/n8n-nodes-numio#set-up';
	icon = 'file:../nodes/Numio/numio.svg' as const;
	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			required: true,
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: { headers: { 'X-Numio-API-Key': '={{$credentials.apiKey}}' } },
	};

	test: ICredentialTestRequest = {
		request: {
			baseURL: 'https://app.numio.es/api/automations/v1',
			url: '/me',
			method: 'GET',
			disableFollowRedirect: true,
		},
	};
}
