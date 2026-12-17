from functools import cached_property

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str = "postgresql+asyncpg://lab:lab@localhost:5432/lab"

    # Auth
    jwt_secret: str = "change-me-in-production"
    access_token_ttl_minutes: int = 60
    refresh_token_ttl_days: int = 30
    # Совместимость: поля используются в /meta и в баннере PWA.
    # dev_mode выключен — вход теперь только через Keycloak.
    dev_mode: bool = False
    dev_mode_allowed_ips: str = ""
    dev_mode_allowed_emails: str = ""
    google_client_id: str = ""

    library_dir: str = "/data/library"
    library_inbox_dir: str = "/data/library-inbox"
    library_host_path: str = "./library_data"
    library_inbox_host_path: str = "./library_inbox"
    library_max_mb: int = 50
    library_max_djvu_mb: int = 300
    library_use_accel: bool = True
    library_accel_prefix: str = "/library-files/"
    library_require_mount: bool = False

    @property
    def dev_mode_allowed_ips_list(self) -> list[str]:
        return [s.strip() for s in self.dev_mode_allowed_ips.split(",") if s.strip()]

    @property
    def dev_mode_allowed_emails_list(self) -> list[str]:
        return [s.strip().lower() for s in self.dev_mode_allowed_emails.split(",") if s.strip()]
    # Keycloak
    keycloak_internal_url: str = "http://keycloak:8080/auth"
    public_origin: str = "https://localhost"
    keycloak_public_url: str = ""
    keycloak_realm: str = "lab"
    keycloak_client_id: str = "lab-pwa"
    initial_admin_emails: str = ""

    @property
    def initial_admin_emails_list(self) -> list[str]:
        return [e.strip().lower() for e in self.initial_admin_emails.split(",") if e.strip()]

    @property
    def keycloak_jwks_url(self) -> str:
        return f"{self.keycloak_internal_url}/realms/{self.keycloak_realm}/protocol/openid-connect/certs"

    @property
    def keycloak_public_base(self) -> str:
        base = self.keycloak_public_url or f"{self.public_origin.rstrip('/')}/auth"
        return base.rstrip("/")

    @property
    def keycloak_issuer(self) -> str:
        return f"{self.keycloak_public_base}/realms/{self.keycloak_realm}"

    # Telegram / bot integration
    bot_token: str = ""
    internal_api_secret: str = "change-me-internal-secret"
    telegram_bot_webhook_url: str = ""

    # Misc
    pwa_public_url: str = "https://lab.example.ru"
    cors_origins: str = "http://localhost:5173,http://localhost:4173"
    scheduler_enabled: bool = True
    reserve_minutes: int = 30
    link_code_ttl_minutes: int = 10
    seed_admin_email: str = "admin@lab.test"

    @cached_property
    def google_admin_emails_list(self) -> list[str]:
        return [e.strip().lower() for e in self.google_admin_emails.split(",") if e.strip()]

    @cached_property
    def cors_origins_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @cached_property
    def dev_mode_allowed_ips_list(self) -> list[str]:
        return [x.strip() for x in self.dev_mode_allowed_ips.split(",") if x.strip()]

    @cached_property
    def dev_mode_allowed_emails_list(self) -> list[str]:
        return [x.strip().lower() for x in self.dev_mode_allowed_emails.split(",") if x.strip()]


settings = Settings()