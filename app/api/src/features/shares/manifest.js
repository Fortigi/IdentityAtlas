// Admin → Shared Matrices: who a matrix share is for, who opened it, and
// revoking it. Gated on data.share, a Export-group permission every sharer has,
// so the feature owns no admin permission; its routes live in
// routes/matrix/shares.js under the base route table.

export default Object.freeze({
  key: 'shares',
  tab: true,
});
