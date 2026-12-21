// The MCP server's admin surface — the card on Admin → Experimental that shows
// the endpoint URL and the recent tool calls. It has no sub-tab of its own, so
// this half registers a router, a route expectation and a table, and no tab.

export default Object.freeze({
  key: 'mcp',
  router: true,

  routePermissions: {
    'GET /admin/mcp': ['admin.feature-flags'],
  },

  tables: [
    { table: 'McpToolCalls', label: 'audit', group: 'audit', reason: 'MCP tool calls.' },
  ],

  async seed({ q, mark }) {
    await q(`INSERT INTO "McpToolCalls" (tool,outcome) VALUES ($1,'ok')`, [mark]);
    return [{ table: 'McpToolCalls', where: 'tool = $1', params: [mark], expect: 'kept' }];
  },
});
