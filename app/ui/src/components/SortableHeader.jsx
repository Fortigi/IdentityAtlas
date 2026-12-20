// Re-export shim. The sortable column header moved to components/ui/TableHeader
// (#1894) with its API unchanged; this path keeps its five importers compiling
// and is removed in slice 4i (#1904).

export { default } from '@ui/components/ui/TableHeader';
