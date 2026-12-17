export interface User {
  id: number
  google_email: string | null
  telegram_id: number | null
  full_name: string | null
  role: 'admin' | 'user'
  default_grant_id: number | null
  is_active: boolean
  accounts_linked: boolean
  created_at: string
}

export interface TokenPair {
  access_token: string
  refresh_token: string
  token_type: string
  expires_in: number
}

export interface Nomenclature {
  id: number
  name: string
  synonyms: string[] | null
  cas_number: string | null
  unit: string
  category: string
  tracking_mode: 'free' | 'per_unit' | 'by_measure'
  storage_temp: string | null
  min_stock: number
  is_hazardous: boolean
  sds_link: string | null
  manufacturer_code: string | null
  manufacturer: string | null
  description: string | null
  pack_size: number | null
  external_id: string | null
  nomenclature_code: string
  created_at: string
  deactivated_at: string | null
  deactivation_reason: string | null
  pii_removed_at: string | null
}

export interface PackageInfo {
  id: number
  display_code: string
  nomenclature_id: number
  nomenclature_name: string | null
  unit: string | null
  category: string | null
  tracking_mode: string | null
  batch_number: string | null
  nominal_amount: number | null
  current_amount: number | null
  expiry_date: string | null
  zone: string
  location: string | null
  placement_status: 'pending' | 'placed'
  opened_at: string | null
  grant_id: number | null
  grant_code: string | null
  grant_manager: string | null
  datamatrix_code: string
  label_printed: boolean
  reserved_by_id: number | null
  reserved_by_name: string | null
  reserved_until: string | null
  created_by_id: number | null
  created_at: string
  updated_at: string
}

export interface PackageDetail extends PackageInfo {
  nomenclature: Nomenclature | null
  opened_by_name: string | null
}

export interface TransactionInfo {
  id: number
  package_id: number
  package_code: string
  user_id: number | null
  user_name: string | null
  grant_id: number | null
  type: string
  amount: number | null
  from_location: string | null
  to_location: string | null
  timestamp: string
  comment: string | null
}

export interface Grant {
  id: number
  code: string
  manager_name: string
  expiry_date: string | null
  is_active: boolean
}

export interface PurchaseOrder {
  id: number
  nomenclature_id: number | null
  nomenclature_name: string | null
  name_temp: string | null
  expected_quantity: number | null
  expected_date: string | null
  supplier: string | null
  invoice_number: string | null
  grant_id: number | null
  grant_code: string | null
  status: 'ordered' | 'received' | 'cancelled'
  created_by_id: number | null
  created_by_name: string | null
  created_at: string
}

export interface SearchResult {
  id: number
  name: string
  synonyms: string[] | null
  cas_number: string | null
  unit: string
  category: string
  tracking_mode: string
  storage_temp: string | null
  nomenclature_code: string
  packages_available: number
  total_amount: number
  expired_amount: number
}

export interface FrequentItem {
  nomenclature_id: number
  name: string
  unit: string
  uses: number
}

export interface Page<T> {
  items: T[]
  total: number
  limit: number
  offset: number
}

export interface LocationInfo {
  id: number
  code: string
  shelf_count: number
  has_sections: boolean
  note: string | null
  package_count: number
  created_at: string
}

export interface MapShelf {
  shelf: string
  package_count: number
}

export interface MapLocation {
  code: string
  room: string
  furniture: string
  shelf_count: number
  has_sections: boolean
  note: string | null
  in_directory: boolean
  shelves: MapShelf[]
}

export interface InventoryLine {
  id: number
  package_id: number
  expected_amount: number | null
  counted_amount: number | null
  counted_at: string | null
  package_code: string | null
  nomenclature_name: string | null
  unit: string | null
  tracking_mode: string | null
  location: string | null
  current_amount: number | null
}

export interface InventorySession {
  id: number
  scope: string
  status: 'open' | 'closed' | 'cancelled'
  note: string | null
  started_at: string
  closed_at: string | null
}

export interface InventorySessionListItem extends InventorySession {
  lines_total: number
  counted: number
  discrepancies: number
}

export interface InventorySessionDetail extends InventorySession {
  lines: InventoryLine[]
}

export interface InventoryCloseResult {
  session_id: number
  status: string
  corrections_applied: number
  skipped: number
}

export interface LibraryDocument {
  id: number
  title: string
  category: string
  description: string | null
  tags: string[] | null
  file_name: string
  mime_type: string
  size_bytes: number
  sha256: string
  version: number
  is_archived: boolean
  uploaded_by_id: number | null
  created_at: string
  updated_at: string
  snippet?: string | null
  content_match?: boolean
}

export interface LibraryDocumentPage {
  items: LibraryDocument[]
  total: number
  limit: number
  offset: number
}

export interface LibraryCategory {
  category: string
  count: number
}

export interface LibraryRevision {
  id: number
  version: number
  file_name: string
  mime_type: string
  size_bytes: number
  sha256: string
  note: string | null
  uploaded_by_id: number | null
  uploaded_at: string
}

export interface LibraryView {
  id: number
  document_id: number
  document_title: string | null
  user_id: number | null
  user_name: string | null
  kind: 'view' | 'download'
  version: number
  viewed_at: string
}

export interface LibraryReindexResult {
  processed: number
  extracted: number
  skipped: number
  remaining: number
}

export interface InboxFile {
  rel_path: string
  file_name: string
  category: string
  size_bytes: number
  status: 'ready' | 'duplicate' | 'unsupported' | 'too_large'
  reason: string | null
}

export interface InboxPreview {
  inbox_dir: string
  inbox_host_path: string
  files: InboxFile[]
  ready_count: number
}

export interface ImportItemResult {
  rel_path: string
  file_name: string
  category: string
  status: 'created' | 'skipped' | 'error'
  reason: string | null
  doc_id: number | null
}

export interface ImportResult {
  created: number
  skipped: number
  failed: number
  indexed: number
  items: ImportItemResult[]
}

export interface InboxPurgeItem {
  rel_path: string
  file_name: string
  category: string
  size_bytes: number
  status: 'deleted' | 'error'
  reason: string | null
}

export interface InboxPurgeResult {
  deleted: number
  failed: number
  freed_bytes: number
  items: InboxPurgeItem[]
}

export interface MountDetails {
  mounted: boolean
  mount_point: string | null
  host_path: string | null
  source: string | null
  fs_type: string | null
}

export interface LibraryStorageInfo {
  library_dir: string
  library_host_path: string
  inbox_dir: string
  inbox_host_path: string
  library_exists: boolean
  library_writable: boolean
  library_mounted: boolean
  file_count: number
  total_bytes: number
  inbox_exists: boolean
  inbox_file_count: number
  require_mount: boolean
  library_mount: MountDetails
  inbox_mount: MountDetails
}