"""Users' own language-model choice: storage, encryption, resolution.

Keys are encrypted with a key derived from ``API_SECRET_KEY`` before they reach
the database, so a database copy alone does not reveal them. They are write-only
through the API: after saving, only the last four characters can be read back.
Changing ``API_SECRET_KEY`` makes stored keys unreadable; users enter them again.
"""

from __future__ import annotations

import base64
import logging
import uuid
from typing import Any

from cryptography.fernet import Fernet, InvalidToken
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from sqlalchemy.ext.asyncio import AsyncSession

from config.settings import settings
from models.llm_settings import UserLLMSettings
from models.project import Project
from services.llm_config import (
    PROVIDERS,
    LLMConfig,
    LLMConfigError,
    default_base_url,
    default_models,
    environment_config,
    server_key,
    validate_base_url,
    validate_model_name,
)

logger = logging.getLogger(__name__)

EDITABLE_ROLES = ("design", "code", "eval")


def _cipher() -> Fernet:
    key = HKDF(
        algorithm=hashes.SHA256(), length=32, salt=None, info=b"eljazari/llm-api-keys/v1"
    ).derive(settings.api_secret_key.encode())
    return Fernet(base64.urlsafe_b64encode(key))


def _bound(user_id: uuid.UUID, provider: str, key: str) -> bytes:
    # The owner and provider are inside the ciphertext, so a row's token copied
    # to another user or provider does not decrypt to a usable key.
    return f"{user_id}\n{provider}\n{key}".encode()


def encrypt_key(user_id: uuid.UUID, provider: str, key: str) -> dict[str, str]:
    token = _cipher().encrypt(_bound(user_id, provider, key)).decode()
    return {"token": token, "last4": key[-4:]}


def decrypt_key(user_id: uuid.UUID, provider: str, stored: dict[str, Any] | None) -> str:
    """The key, or "" when it cannot be read with the current secret."""
    if not stored:
        return ""
    try:
        owner, saved_provider, key = (
            _cipher().decrypt(str(stored.get("token", "")).encode()).decode().split("\n", 2)
        )
    except (InvalidToken, ValueError):
        logger.warning("A stored %s key cannot be decrypted; the user must re-enter it", provider)
        return ""
    return key if (owner, saved_provider) == (str(user_id), provider) else ""


def clean_api_key(value: str) -> str:
    key = value.strip()
    if not 8 <= len(key) <= 400 or not key.isascii() or not key.isprintable() or " " in key:
        raise LLMConfigError("This does not look like an API key")
    return key


def custom_url_allowed() -> bool:
    """A user-chosen address makes the server call it: development only (SSRF)."""
    return not settings.is_production


def build_user_config(
    user_id: uuid.UUID, row: UserLLMSettings | None, provider: str | None = None
) -> LLMConfig:
    """What this user's runs use; ``provider`` asks for another than the active one."""
    selected = provider or (row.provider if row else "")
    if not selected:
        return environment_config()
    if selected not in PROVIDERS:
        raise LLMConfigError(f"Unknown provider {selected[:40]!r}")
    if row is None:
        row = UserLLMSettings(
            user_id=user_id, provider="", models={}, api_keys={}, custom_base_url=""
        )

    saved = {k: v for k, v in (row.models or {}).get(selected, {}).items() if v}
    environment = environment_config()
    base = (
        dict(environment.models) if environment.provider == selected else default_models(selected)
    )
    if "eval" in saved:
        base.pop("default", None)  # reports follow the evaluation model
    models = base | saved

    own_key = decrypt_key(user_id, selected, (row.api_keys or {}).get(selected))
    base_url = default_base_url(selected)
    own_url = row.custom_base_url if selected == "custom" and custom_url_allowed() else ""
    if own_url:
        # The operator's key belongs to the operator's address, never to this one.
        return LLMConfig(selected, models, own_url, own_key, "user")
    return LLMConfig(selected, models, base_url, own_key or server_key(selected), "user")


async def load_user_config(db: AsyncSession, user_id: uuid.UUID) -> LLMConfig:
    return build_user_config(user_id, await db.get(UserLLMSettings, user_id))


async def load_project_config(db: AsyncSession, project_id: uuid.UUID) -> LLMConfig:
    """The configuration of the project's owner: their run, their provider and key."""
    project = await db.get(Project, project_id)
    if project is None:
        return environment_config()
    return await load_user_config(db, project.user_id)


async def save_user_settings(
    db: AsyncSession,
    user_id: uuid.UUID,
    *,
    provider: str,
    models: dict[str, str] | None = None,
    api_key: str | None = None,
    base_url: str | None = None,
) -> UserLLMSettings:
    """Validate and store. ``provider=""`` returns to the server's configuration."""
    row = await db.get(UserLLMSettings, user_id)
    if row is None:
        row = UserLLMSettings(
            user_id=user_id, provider="", models={}, api_keys={}, custom_base_url=""
        )
        db.add(row)
    if not provider:
        row.provider = ""
        await db.flush()
        return row
    if provider not in PROVIDERS:
        raise LLMConfigError(f"Unknown provider {provider[:40]!r}")

    keys = dict(row.api_keys or {})
    if provider == "custom" and base_url is not None and base_url.strip():
        if not custom_url_allowed():
            raise LLMConfigError(
                "In production the custom address is set by the operator (LLM_CUSTOM_BASE_URL)"
            )
        new_url = validate_base_url(base_url)
        if new_url != row.custom_base_url:
            keys.pop("custom", None)  # a key is never sent to a different address
        row.custom_base_url = new_url
    if api_key is not None and api_key.strip():
        keys[provider] = encrypt_key(user_id, provider, clean_api_key(api_key))
    row.api_keys = keys

    if models is not None:
        cleaned = {
            role: validate_model_name(models[role])
            for role in EDITABLE_ROLES
            if (models.get(role) or "").strip()
        }
        row.models = {**(row.models or {}), provider: cleaned}
    row.provider = provider

    config = build_user_config(user_id, row)
    if config.spec.needs_key and not config.api_key:
        raise LLMConfigError(f"{config.spec.label} needs an API key")
    if not config.base_url:
        raise LLMConfigError("The custom provider needs a base URL")
    config.model_for("design")
    await db.flush()
    return row


async def delete_user_key(db: AsyncSession, user_id: uuid.UUID, provider: str) -> None:
    row = await db.get(UserLLMSettings, user_id)
    if row is None:
        return
    row.api_keys = {k: v for k, v in (row.api_keys or {}).items() if k != provider}
    if row.provider == provider and PROVIDERS[provider].needs_key and not server_key(provider):
        row.provider = ""
    await db.flush()
