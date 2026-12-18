// The small toggle pill used for in-tab options on the detail pages (Diff's
// "compare with", Timeline's range, the access graph's toolbar): blue when on,
// light grey when off. One definition so those rows look the same everywhere.
export function pillClass(active) {
  return `px-2 py-0.5 rounded text-xs font-medium transition-colors ${
    active
      ? 'bg-blue-600 text-white dark:bg-blue-700'
      : 'bg-gray-100 text-gray-600 hover:bg-gray-200 dark:bg-gray-700 dark:text-gray-300 dark:hover:bg-gray-600'
  }`;
}
