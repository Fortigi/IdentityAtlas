// Admin → Account Linking: the rules that link orphan accounts to identities.
//
// Gated on admin.crawlers (the Crawlers feature owns that permission — linking
// is part of running the sync), so this feature declares no permission of its
// own. The router lives in routes/accountLinking.js, mounted on /api directly.

export default Object.freeze({
  key: 'account-linking',
  tab: true,

  routePermissions: {
    'GET /account-linking/config': ['admin.crawlers'],
    'PUT /account-linking/config': ['admin.crawlers'],
    'POST /account-linking/runs': ['admin.crawlers'],
  },

  // AccountLinkingConfig is seeded by the base clean-database seed: the derived
  // AccountLinkingRuns rows it owns hang off that row.
  tables: [
    { table: 'AccountLinkingConfig', label: 'config', group: 'riskRules', reason: 'Account-linking rules.' },
  ],
});
