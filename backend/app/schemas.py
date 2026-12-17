from datetime import date, datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field, computed_field

from app.models import Zone


# ---------- Auth ----------
class GoogleAuthRequest(BaseModel):
    credential: str


class RefreshRequest(BaseModel):
    refresh_token: str


class TelegramAuthRequest(BaseModel):
    telegram_id: int | None = None
    init_data: str | None = None


class TokenPair(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    expires_in: int


# ---------- Users ----------
class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    google_email: str | None
    telegram_id: int | None
    full_name: str | None
    role: str
    default_grant_id: int | None
    is_active: bool
    accounts_linked: bool
    created_at: datetime
    deactivated_at: datetime | None = None
    deactivation_reason: str | None = None
    pii_removed_at: datetime | None = None


class LinkCodeOut(BaseModel):
    code: str
    expires_at: datetime


class LinkTelegramRequest(BaseModel):
    code: str = Field(min_length=6, max_length=6)
    telegram_id: int | None = None
    init_data: str | None = None


class LinkTelegramResult(BaseModel):
    linked: bool
    user_id: int
    full_name: str | None


class FrequentItem(BaseModel):
    nomenclature_id: int
    name: str
    unit: str
    uses: int


class FrequentOut(BaseModel):
    common: list[FrequentItem]
    personal: list[FrequentItem]


# ---------- Grants ----------
class GrantCreate(BaseModel):
    code: str = Field(min_length=1, max_length=50)
    manager_name: str = Field(min_length=1, max_length=255)
    expiry_date: date | None = None
    is_active: bool = True


class GrantUpdate(BaseModel):
    code: str | None = None
    manager_name: str | None = None
    expiry_date: date | None = None
    is_active: bool | None = None


class GrantOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    code: str
    manager_name: str
    expiry_date: date | None
    is_active: bool


# ---------- Nomenclature ----------
class NomenclatureCreate(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    synonyms: list[str] = []
    cas_number: str | None = Field(default=None, max_length=20)
    unit: str = Field(min_length=1, max_length=20)
    category: str = Field(min_length=1, max_length=50)
    tracking_mode: str = "free"
    storage_temp: str | None = Field(default=None, max_length=20)
    min_stock: Decimal = Decimal("0")
    is_hazardous: bool = False
    sds_link: str | None = None
    manufacturer_code: str | None = Field(default=None, max_length=100)
    manufacturer: str | None = Field(default=None, max_length=100)
    description: str | None = None
    pack_size: Decimal | None = None
    external_id: str | None = Field(default=None, max_length=50)


class NomenclatureUpdate(BaseModel):
    name: str | None = None
    synonyms: list[str] | None = None
    cas_number: str | None = None
    unit: str | None = None
    category: str | None = None
    tracking_mode: str | None = None
    storage_temp: str | None = None
    min_stock: Decimal | None = None
    is_hazardous: bool | None = None
    sds_link: str | None = None
    manufacturer_code: str | None = None
    manufacturer: str | None = None
    description: str | None = None
    pack_size: Decimal | None = None
    external_id: str | None = None


class NomenclatureOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    synonyms: list[str] | None
    cas_number: str | None
    unit: str
    category: str
    tracking_mode: str
    storage_temp: str | None
    min_stock: Decimal
    is_hazardous: bool
    sds_link: str | None
    manufacturer_code: str | None
    manufacturer: str | None
    description: str | None
    pack_size: Decimal | None
    external_id: str | None
    nomenclature_code: str
    created_at: datetime


class NomenclaturePage(BaseModel):
    items: list[NomenclatureOut]
    total: int
    limit: int
    offset: int


# ---------- Packages ----------
class PackageCreate(BaseModel):
    nomenclature_id: int
    batch_number: str | None = Field(default=None, max_length=100)
    nominal_amount: Decimal | None = None
    current_amount: Decimal | None = None
    expiry_date: date | None = None
    zone: Zone = Zone.storage
    location: str | None = Field(default=None, max_length=50)
    grant_id: int | None = None


class LocationUpdate(BaseModel):
    location: str = Field(min_length=1, max_length=50)
    zone: Zone | None = None


class OpenPackageRequest(BaseModel):
    location: str = Field(min_length=1, max_length=50)
    zone: Zone = Zone.in_use


class WriteOffRequest(BaseModel):
    amount: Decimal | None = None
    grant_id: int | None = None
    comment: str | None = None
    idempotency_key: str | None = None

class CorrectionRequest(BaseModel):
    new_amount: Decimal
    reason: str = Field(min_length=3, max_length=500)

class PackageOut(BaseModel):
    id: int
    nomenclature_id: int
    nomenclature_name: str | None = None
    unit: str | None = None
    category: str | None = None
    tracking_mode: str | None = None
    batch_number: str | None
    nominal_amount: Decimal | None
    current_amount: Decimal | None
    expiry_date: date | None
    zone: str
    location: str | None
    placement_status: str
    opened_at: datetime | None
    grant_id: int | None
    grant_code: str | None = None
    grant_manager: str | None = None
    datamatrix_code: str
    label_printed: bool
    reserved_by_id: int | None
    reserved_by_name: str | None = None
    reserved_until: datetime | None
    created_by_id: int | None
    created_at: datetime
    updated_at: datetime

    @computed_field  # type: ignore[prop-decorator]
    @property
    def display_code(self) -> str:
        return f"PKG-{self.id:05d}"


class PackageDetail(PackageOut):
    nomenclature: NomenclatureOut | None = None
    opened_by_name: str | None = None


class PackagePage(BaseModel):
    items: list[PackageOut]
    total: int
    limit: int
    offset: int


# ---------- Transactions ----------
class TransactionOut(BaseModel):
    id: int
    package_id: int
    package_code: str
    user_id: int | None
    user_name: str | None
    grant_id: int | None
    type: str
    amount: Decimal | None
    from_location: str | None
    to_location: str | None
    timestamp: datetime
    comment: str | None


class TransactionPage(BaseModel):
    items: list[TransactionOut]
    total: int
    limit: int
    offset: int


# ---------- Purchase orders ----------
class PurchaseOrderCreate(BaseModel):
    nomenclature_id: int | None = None
    name_temp: str | None = Field(default=None, max_length=255)
    expected_quantity: Decimal | None = None
    expected_date: date | None = None
    supplier: str | None = Field(default=None, max_length=255)
    invoice_number: str | None = Field(default=None, max_length=100)
    grant_id: int | None = None


class PurchaseOrderOut(BaseModel):
    id: int
    nomenclature_id: int | None
    nomenclature_name: str | None = None
    name_temp: str | None
    expected_quantity: Decimal | None
    expected_date: date | None
    supplier: str | None
    invoice_number: str | None
    grant_id: int | None
    grant_code: str | None = None
    status: str
    created_by_id: int | None
    created_by_name: str | None = None
    created_at: datetime


class PurchaseOrderPage(BaseModel):
    items: list[PurchaseOrderOut]
    total: int
    limit: int
    offset: int


class ReceiveRequest(BaseModel):
    quantities: list[Decimal] = Field(min_length=1)
    batch_number: str | None = None
    expiry_date: date | None = None
    grant_id: int | None = None
    location: str | None = Field(default=None, max_length=50)
    zone: Zone = Zone.storage
    nomenclature_id: int | None = None


class ReceiveResult(BaseModel):
    order_id: int
    status: str
    packages: list[PackageOut]


# ---------- Search / reports ----------
class SearchResultItem(BaseModel):
    id: int
    name: str
    synonyms: list[str] | None
    cas_number: str | None
    unit: str
    category: str
    tracking_mode: str
    storage_temp: str | None
    nomenclature_code: str
    packages_available: int
    total_amount: Decimal
    expired_amount: Decimal


class ConsumptionItem(BaseModel):
    nomenclature_id: int
    name: str
    unit: str
    total_amount: Decimal
    write_off_count: int


class GrantConsumptionReport(BaseModel):
    grant: GrantOut
    date_from: date | None
    date_to: date | None
    items: list[ConsumptionItem]
    total_write_offs: int

# ---------- Locations directory ----------
class LocationDirCreate(BaseModel):
    code: str = Field(min_length=3, max_length=50)
    shelf_count: int | None = Field(default=None, ge=1, le=99)
    has_sections: bool = False
    note: str | None = None

class LocationDirUpdate(BaseModel):
    shelf_count: int | None = Field(default=None, ge=1, le=99)
    has_sections: bool | None = None
    note: str | None = None

class LocationDirOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    code: str
    shelf_count: int
    has_sections: bool
    note: str | None
    package_count: int = 0
    created_at: datetime

class MapShelf(BaseModel):
    shelf: str
    package_count: int

class MapLocation(BaseModel):
    code: str
    room: str
    furniture: str
    shelf_count: int
    has_sections: bool
    note: str | None
    in_directory: bool
    shelves: list[MapShelf]

# ---------- Inventory ----------
class InventorySessionCreate(BaseModel):
    scope: str = Field(min_length=3, max_length=50)
    note: str | None = None

class InventoryCountRequest(BaseModel):
    package_id: int
    counted_amount: Decimal = Field(ge=0)

class InventoryCloseRequest(BaseModel):
    reason: str = Field(min_length=3, max_length=500)
    apply_missing_as_zero: bool = False

class InventoryLineOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    package_id: int
    expected_amount: Decimal | None
    counted_amount: Decimal | None
    counted_at: datetime | None
    package_code: str | None = None
    nomenclature_name: str | None = None
    unit: str | None = None
    tracking_mode: str | None = None
    location: str | None = None
    current_amount: Decimal | None = None

class InventorySessionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    scope: str
    status: str
    note: str | None
    started_at: datetime
    closed_at: datetime | None

class InventorySessionListItem(InventorySessionOut):
    lines_total: int
    counted: int
    discrepancies: int

class InventorySessionDetail(InventorySessionOut):
    lines: list[InventoryLineOut]

class InventoryCloseResult(BaseModel):
    session_id: int
    status: str
    corrections_applied: int
    skipped: int

# ---------- Library ----------
class DocumentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    title: str
    category: str
    description: str | None
    tags: list[str] | None
    file_name: str
    mime_type: str
    size_bytes: int
    sha256: str
    version: int
    is_archived: bool
    uploaded_by_id: int | None
    created_at: datetime
    updated_at: datetime
    snippet: str | None = None
    content_match: bool = False

class DocumentPage(BaseModel):
    items: list[DocumentOut]
    total: int
    limit: int
    offset: int

class DocumentUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=255)
    category: str | None = Field(default=None, min_length=1, max_length=80)
    description: str | None = None
    tags: list[str] | None = None

class DocumentRevisionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    version: int
    file_name: str
    mime_type: str
    size_bytes: int
    sha256: str
    note: str | None
    uploaded_by_id: int | None
    uploaded_at: datetime

class LibraryCategory(BaseModel):
    category: str
    count: int

class DocumentViewOut(BaseModel):
    id: int
    document_id: int
    document_title: str | None
    user_id: int | None
    user_name: str | None
    kind: str
    version: int
    viewed_at: datetime

class LibraryReindexResult(BaseModel):
    processed: int
    extracted: int
    skipped: int
    remaining: int

# ---------- Library inbox ----------
class InboxFileOut(BaseModel):
    rel_path: str
    file_name: str
    category: str
    size_bytes: int
    status: str
    reason: str | None

class InboxPreview(BaseModel):
    inbox_dir: str
    inbox_host_path: str
    files: list[InboxFileOut]
    ready_count: int

class ImportItemResult(BaseModel):
    rel_path: str
    file_name: str
    category: str
    status: str
    reason: str | None
    doc_id: int | None

class ImportResult(BaseModel):
    created: int
    skipped: int
    failed: int
    indexed: int
    items: list[ImportItemResult]

class InboxPurgeRequest(BaseModel):
    statuses: list[str] = Field(default_factory=lambda: ["unsupported", "too_large", "duplicate"])

class InboxPurgeItem(BaseModel):
    rel_path: str
    file_name: str
    category: str
    size_bytes: int
    status: str
    reason: str | None

class InboxPurgeResult(BaseModel):
    deleted: int
    failed: int
    freed_bytes: int
    items: list[InboxPurgeItem]

class MountDetailsOut(BaseModel):
    mounted: bool
    mount_point: str | None
    host_path: str | None
    source: str | None
    fs_type: str | None

class LibraryStorageInfo(BaseModel):
    library_dir: str
    library_host_path: str
    inbox_dir: str
    inbox_host_path: str
    library_exists: bool
    library_writable: bool
    library_mounted: bool
    file_count: int
    total_bytes: int
    inbox_exists: bool
    inbox_file_count: int
    require_mount: bool
    library_mount: MountDetailsOut
    inbox_mount: MountDetailsOut