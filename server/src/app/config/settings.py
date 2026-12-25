from collections.abc import Iterator
from pathlib import Path
from typing import Final, Literal
from urllib.parse import urlsplit

from pydantic import BaseModel, Field, SecretStr, field_validator
from pydantic.fields import FieldInfo
from pydantic_settings import BaseSettings, SettingsConfigDict

DEFAULT_DATA_DIR: Final[Path] = Path("~/Library/Application Support/Uyepress")
LOOPBACK_HOSTS: Final[frozenset[str]] = frozenset({"localhost", "127.0.0.1", "::1"})
REALM_URL_PATTERN: Final[str] = r"^https?://[^\s/?#]+(/[^\s/?#]+)*$"


class DatabaseSettings(BaseModel):
    """Postgres connection for the runtime and for migrations."""

    url: SecretStr | None = Field(
        default=None,
        description=(
            "Runtime DSN of the app role, postgresql+asyncpg://user:password@host:port/db;"
            " the server does not start without it"
        ),
    )
    migration_url: SecretStr | None = Field(
        default=None,
        description=(
            "DSN of the owner role that runs migrations at startup,"
            " postgresql+psycopg://...; the runtime DSN when unset"
        ),
    )
    pool_size: int = Field(
        default=5,
        ge=1,
        description="Connections kept open in the runtime pool",
    )
    max_overflow: int = Field(
        default=5,
        ge=0,
        description="Extra connections opened above pool_size under load",
    )


class TelegramSettings(BaseModel):
    """Telegram Bot API access for publishing."""

    bot_token: SecretStr | None = Field(
        default=None,
        description="Bot token from @BotFather; publishing answers 503 without it",
    )
    api_base_url: str | None = Field(
        default=None,
        description="Bot API server URL; the official server when unset",
    )


class UyedigSettings(BaseModel):
    """Transport, credentials, and limits for uyedig reference lookups."""

    browser_backend: Literal["local", "flaresolverr", "trawl"] = Field(
        default="trawl", description="Browser backend for uyedig HTML lookups"
    )
    trawl_url: str = Field(default="http://127.0.0.1:8192/scrape", description="TRAWL API endpoint")
    genius_token: SecretStr | None = Field(default=None, description="Genius API access token")
    soundcloud_client_id: SecretStr | None = Field(
        default=None, description="SoundCloud API client ID"
    )

    lastfm_api_key: SecretStr | None = Field(default=None, description="Last.fm API key")
    discogs_token: SecretStr | None = Field(
        default=None,
        description="Discogs personal access token",
    )
    youtube_api_key: SecretStr | None = Field(
        default=None,
        description="YouTube Data API key",
    )
    adapter_timeout: float = Field(
        default=30.0,
        gt=0,
        description="Seconds one uyedig source may take before it is skipped",
    )
    concurrency: int = Field(
        default=8,
        ge=1,
        description="Uyedig sources queried at the same time",
    )
    proxy_url: SecretStr | None = Field(
        default=None,
        description="http(s):// proxy of the sources in proxy_sources; TRAWL uses it for them too",
    )
    proxy_sources: list[str] = Field(
        default_factory=list,
        description="Uyedig sources that always go through proxy_url, as a JSON array",
    )


class SpotifySettings(BaseModel):
    """Spotify app credentials, shared by uyedig lookups and the album player."""

    client_id: SecretStr | None = Field(
        default=None, description="Spotify client ID; sent to the browser for sign-in"
    )
    client_secret: SecretStr | None = Field(
        default=None,
        description="Spotify client secret",
    )

    @property
    def public_client_id(self) -> str | None:
        """Client ID for browser sign-in (PKCE); an app identifier that is not secret."""
        value = self.client_id
        return (value.get_secret_value().strip() or None) if value is not None else None


class CoverSettings(BaseModel):
    """Cover candidate selection."""

    min_size: int = Field(
        default=1000,
        ge=1,
        description="Minimum width and height in pixels of a cover candidate",
    )
    max_candidates: int = Field(
        default=6,
        ge=1,
        description="Cover candidates downloaded per review",
    )


class SchedulerSettings(BaseModel):
    """Scheduled publication loop."""

    interval_seconds: float = Field(
        default=30.0,
        gt=0,
        description="Seconds between scans for due publications",
    )
    missed_grace_minutes: int = Field(
        default=15,
        ge=0,
        description="Minutes past its time after which a publication is marked missed",
    )


class LookupSettings(BaseModel):
    """Background reference lookup jobs."""

    max_concurrent_jobs: int = Field(
        default=2,
        ge=1,
        description="Reference lookups running at the same time",
    )


class ReaderSettings(BaseModel):
    """Related-review groups of the public reader."""

    shared_tags_min: int = Field(
        default=3,
        ge=1,
        description="Hashtags two reviews must share for the shared-tags group",
    )


class AuthSettings(BaseModel):
    """Admin sign-in: one password and a signed session cookie."""

    session_secret: SecretStr | None = Field(
        default=None,
        description=(
            "Key that signs session cookies, at least 32 random bytes (hex);"
            " a random key per process when unset, so sessions end on restart"
        ),
    )
    admin_password_hash: SecretStr | None = Field(
        default=None,
        description=(
            "argon2id hash of the admin password from `python -m app.tools.hash_password`;"
            " admin sign-in is disabled and every admin route answers 401 when unset"
        ),
    )
    cookie_name: str = Field(
        default="uyepress_session",
        pattern=r"^[A-Za-z0-9_-]{1,64}$",
        description="Name of the session cookie",
    )
    session_ttl_days: int = Field(
        default=30,
        ge=1,
        le=365,
        description="Days a session lasts after sign-in",
    )
    cookie_secure: bool | None = Field(
        default=None,
        description="Send the cookie over HTTPS only; on in production by default",
    )


class KeycloakSettings(BaseModel):
    """Keycloak realm whose access tokens open the admin area, beside the password."""

    issuer: str = Field(
        pattern=REALM_URL_PATTERN,
        description="Public URL of the realm, equal to the `iss` claim",
    )
    internal_url: str = Field(
        pattern=REALM_URL_PATTERN,
        description="URL of the realm on the container network, for the signing keys",
    )
    audience: str = Field(
        default="uyepress-api",
        min_length=1,
        description="Required member of the `aud` claim",
    )
    client_id: str = Field(
        default="uyepress",
        min_length=1,
        description="Client that must have obtained the token (`azp`)",
    )
    timeout: float = Field(
        default=3.0,
        gt=0,
        description="Seconds to fetch the signing keys",
    )


class Settings(BaseSettings):
    """Load application settings from the environment."""

    model_config = SettingsConfigDict(
        env_prefix="UYEPRESS_",
        env_file=".env",
        env_nested_delimiter="__",
        extra="ignore",
    )

    name: str = Field(default="uyepress", description="OpenAPI title")
    environment: Literal["development", "production", "test"] = Field(
        default="development",
        description="Deployment environment",
    )
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"] = Field(
        default="INFO",
        description="Root log level",
    )
    log_format: Literal["json", "console"] | None = Field(
        default=None,
        description="Log renderer; console in development and json otherwise",
    )
    docs_enabled: bool | None = Field(
        default=None,
        description="Serve /docs and /openapi.json; disabled in production",
    )
    cors_origins: list[str] = Field(
        default_factory=list,
        description="Browser origins allowed by CORS; empty disables CORS",
    )
    cors_allow_credentials: bool = Field(
        default=False,
        description="Allow cookies and credentials in CORS requests",
    )
    cors_allow_headers: list[str] = Field(
        default_factory=lambda: ["Authorization", "Content-Type", "X-Request-ID"],
        description="Request headers allowed by CORS",
    )
    allowed_hosts: list[str] = Field(
        default_factory=lambda: ["localhost", "127.0.0.1"],
        description="Accepted Host headers; localhost is always allowed for probes",
    )
    public_base_url: str = Field(
        default="http://localhost:8011",
        pattern=r"^https?://[^/?#\s]+$",
        description=(
            "Origin of the public site, for absolute links in posts and link previews;"
            " posts link to it unless its host is loopback"
        ),
    )
    site_description: str = Field(
        default="Album reviews from the uye Telegram channel",
        max_length=300,
        description="Description of the site in link previews and search results",
    )
    data_dir: Path = Field(
        default=DEFAULT_DATA_DIR,
        validate_default=True,
        description="Directory for covers and the uyedig cache",
    )
    database: DatabaseSettings = Field(
        default_factory=DatabaseSettings,
        description="Postgres database",
    )
    telegram: TelegramSettings = Field(
        default_factory=TelegramSettings,
        description="Telegram publishing",
    )
    uyedig: UyedigSettings = Field(
        default_factory=UyedigSettings,
        description="Uyedig reference lookups",
    )
    spotify: SpotifySettings = Field(
        default_factory=SpotifySettings,
        description="Spotify app credentials",
    )
    covers: CoverSettings = Field(default_factory=CoverSettings, description="Cover candidates")
    scheduler: SchedulerSettings = Field(
        default_factory=SchedulerSettings,
        description="Scheduled publications",
    )
    lookup: LookupSettings = Field(
        default_factory=LookupSettings,
        description="Background reference lookups",
    )
    reader: ReaderSettings = Field(default_factory=ReaderSettings, description="Public reader")
    auth: AuthSettings = Field(default_factory=AuthSettings, description="Admin sign-in")
    keycloak: KeycloakSettings | None = Field(
        default=None,
        description="Admin login through Keycloak; off when unset",
    )

    @field_validator("public_base_url", mode="before")
    @classmethod
    def strip_trailing_slash(cls, value: object) -> object:
        """Accept the origin with a trailing slash."""
        return value.rstrip("/") if isinstance(value, str) else value

    @field_validator("data_dir")
    @classmethod
    def expand_data_dir(cls, value: Path) -> Path:
        """Expand `~` in the data directory."""
        return value.expanduser()

    @property
    def covers_dir(self) -> Path:
        """Directory for stored cover images."""
        return self.data_dir / "covers"

    @property
    def uyedig_cache_path(self) -> Path:
        """SQLite cache file of uyedig responses."""
        return self.data_dir / "uyedig-cache.sqlite"

    @property
    def resolved_log_format(self) -> Literal["json", "console"]:
        """Select the explicit log format or the environment default."""
        if self.log_format is not None:
            return self.log_format
        return "console" if self.environment == "development" else "json"

    @property
    def resolved_cookie_secure(self) -> bool:
        """Select the explicit cookie setting or the environment default."""
        if self.auth.cookie_secure is not None:
            return self.auth.cookie_secure
        return self.environment == "production"

    @property
    def site_link_base_url(self) -> str | None:
        """Public origin that posts link to; None for a loopback host that Telegram cannot open."""
        host = urlsplit(self.public_base_url).hostname or ""
        return (
            None if host in LOOPBACK_HOSTS or host.endswith(".localhost") else self.public_base_url
        )

    @property
    def resolved_docs_enabled(self) -> bool:
        """Select the explicit docs setting or the environment default."""
        if self.docs_enabled is not None:
            return self.docs_enabled
        return self.environment != "production"


def nested_model(field: FieldInfo) -> type[BaseModel] | None:
    """Return the settings model of an optional nested section, if the field is one."""
    for candidate in getattr(field.annotation, "__args__", (field.annotation,)):
        if isinstance(candidate, type) and issubclass(candidate, BaseModel):
            return candidate
    return None


def env_fields(
    model: type[BaseModel] = Settings,
    prefix: str = "UYEPRESS_",
) -> Iterator[tuple[str, FieldInfo]]:
    """Yield every leaf setting with its environment variable name."""
    for name, field in model.model_fields.items():
        variable = f"{prefix}{name.upper()}"
        section = nested_model(field)
        if section is None:
            yield variable, field
        else:
            yield from env_fields(section, f"{variable}__")


def load_settings() -> Settings:
    """Load environment and .env settings for one application instance."""
    return Settings()
