# MCP evaluation
Recommendation: add a thin MCP server later, wrapping the same Agent API (no direct DB access).
Tools: tasks_search, tasks_create, tasks_update_fields, tasks_complete, tasks_delete (controlled), lists_manage.
Each MCP client authenticates with its own actor token; scopes/revocation/audit identical to REST.
Free/self-hosted, runs beside PocketBase on Hetzner. Not required for 6.0 cutover; REST first.
