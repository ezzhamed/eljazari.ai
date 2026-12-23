"""eljazari.ai — Model: a user's language-model choice and encrypted API keys."""

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import JSON, DateTime, String, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from db.base import Base


class UserLLMSettings(Base):
    __tablename__ = "user_llm_settings"

    user_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    # Empty: follow the server's environment.
    provider: Mapped[str] = mapped_column(String(32), nullable=False, default="")
    # {provider: {role: model}}
    models: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    # {provider: {"token": Fernet ciphertext, "last4": "…"}}; never plaintext.
    api_keys: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    custom_base_url: Mapped[str] = mapped_column(String(500), nullable=False, default="")
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )

    def __repr__(self) -> str:
        return f"<UserLLMSettings user={self.user_id} provider={self.provider or 'server'}>"
