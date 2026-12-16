// Re-export shim. The sortable column header moved to components/ui/TableHeader
// (#1894, slice 2 of #1882); this path keeps its five importers compiling
// unchanged, and is removed in slice 4i (#1904) once they are renamed.
export { default } from '@ui/components/ui/TableHeader';
