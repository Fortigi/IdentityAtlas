// Admin → Performance: the API and SQL performance metrics. Open to any
// signed-in caller (the /perf reads carry no permission of their own), so this
// half registers only the tab.

export default Object.freeze({
  key: 'performance',
  tab: true,
});
