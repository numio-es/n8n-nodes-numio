# Numio for n8n

Use [Numio](https://numio.es/) financial reports in n8n to monitor margins, track indicators and prepare monthly statements for your companies or accounting clients.

**Pilot availability.** This integration requires access to the Numio automations API. Check that you can create a Numio API key before installing the node. The examples use read-only requests and include no credentials.

## Installation

The package name is `@numiosoftware/n8n-nodes-numio`. For local testing, follow the development instructions below. Once the package is published, self-hosted administrators can install it from **Settings → Community nodes** if their instance allows community packages.

## Set up

1. In Numio settings, open the integrations and automations panel as a company, firm owner or administrator. Choose n8n, select the companies or customers, and copy the new key once. If the panel is unavailable, check your role, plan and access to the integration with your Numio administrator.
2. In n8n, create a **Numio API** credential and paste the key. A connection check reads `GET /me`. Use a separate key per connection and revoke unused keys in Numio.
3. Choose **List Entities** for one item per authorized entity. In a report node, select a company or map the `id` from the previous step into **Entity Name or ID**.
4. Choose **Get Financial Summary**, **Get Financial Indicators** or **Get Profit and Loss Statement**. The report covers the previous calendar month by default. To specify a period, open **Additional Fields** and enter both inclusive dates in YYYY-MM-DD format. For indicators you can also enter comma-separated codes such as `I0002,I0003,I0015`.

The summary returns EUR amounts and `margin_pct` in percentage points. A value of 10 means 10%. Indicator rows have their own units. Statement rows are aggregate accounting lines. Preserve nulls. Limit alerts to complete periods with positive revenue and a numeric margin.

## What the node reads

The node sends read-only requests to `https://app.numio.es/api/automations/v1/`. The connection can only read the entities you selected when you issued the key. Clients added later require a new selection. If names match, use the entity ID in the selector.

| Operation | Output |
| --- | --- |
| List Entities | One item per company or client with `id`, `name` and `type`. The node reads all pages. |
| Get Financial Summary | Revenue, expenses, profit and profit margin for one entity and period. |
| Get Financial Indicators | One report with an `items` array of codes, names, values and units. The default codes are `I0002,I0003,I0015`. |
| Get Profit and Loss Statement | One report with an `items` array of line codes, names and amounts. |

Use periods of up to 366 days. The default month follows Europe/Madrid time. Each report includes `entity_id`, `start`, `end`, `currency` and `coverage`. If coverage is `partial` or `empty`, review the source data before using the results.

## Check margins without a spreadsheet

Import [margin-check.json](https://github.com/realdavid7/n8n-nodes-numio/blob/main/examples/margin-check.json) into an instance with the Numio node installed. Assign the same Numio API credential to both Numio nodes and select **Execute workflow**. The workflow reads the first 45 authorized entities and checks the previous calendar month. It stops at a filter, without sending messages or writing to a spreadsheet.

The last step shows reports with complete coverage, positive revenue and a numeric margin below 10%. For example, with margins of 8% and 25%, only the 8% report appears. Inspect **Read last month's summaries** to see all reports before filtering. For more than 45 entities, use the batched workflow below.

## Update a spreadsheet in batches

Import [last-month.json](https://github.com/realdavid7/n8n-nodes-numio/blob/main/examples/last-month.json) with the node installed. Assign a Numio credential to both Numio nodes. Attach a test spreadsheet with a tab named Numio and the following headers.

```text
report_key,entity_id,start,end,currency,coverage,revenue,expenses,profit,margin_pct,alert_candidate
```

Set the spreadsheet ID, refresh the column mapping, and choose `report_key` for matching. Run twice with a fictitious account. Each entity and period should have one row. The inactive schedule is Monday at 08:00 Madrid time. To send a notification, require `alert_candidate` and check a persistent record keyed by `report_key` to avoid repeats.

Use a dedicated key for the pilot and avoid overlapping runs. The flow checks the portfolio size after listing the entities. Above 900 entities it stops before requesting reports or updating the sheet. Narrow the selection in Numio for larger portfolios. Reports run in batches of 45 with a one-second initial delay and a 66-second pause between batches. A run for 200 entities needs two list requests, five batches and about four and a half minutes of waiting. Allow additional time for API calls. The sheet receives all rows together after the final batch.

The pilot stays within 60 requests per minute and 1,000 per hour for a single run, including up to nine pages of entities. Other runs or shared keys can still hit those limits. The Numio node itself makes one report call per input item. Keep the loop and the wait when adapting the example for larger portfolios.

A 401 calls for a new key. Check membership and plan on 403. Re-list entities after a 404 and wait for the requested interval on 429. Use synthetic data for tests and keep workflow execution histories private.

## Support

For questions about access to Numio, contact [Numio support](mailto:info@numio.es). To report a connector bug, include the n8n version, the node version and a minimal example using fictitious data. Keep API keys, financial data and workflow execution logs out of public issues.

## Local development

Use Node.js 24 and npm. Run `npm ci --ignore-scripts`, `npm run lint`, `npm test` and `npm pack --dry-run`. Tests exercise the compiled node with an offline n8n execution context. For interactive checks use `npm run dev`.
