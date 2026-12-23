"""Which language model answers which agent, and with whose key.

Every agent asks for a *role* (design, code, eval, default); this module maps the
role to a provider and a model. The configuration comes from the environment, or
from the settings a user saved in the UI (:mod:`services.llm_settings`), which the
pipeline installs for the duration of that user's run.

A key lives here only in memory. It is excluded from ``repr``, is never put in
the LangGraph state (checkpoints are stored), and is sent to its own provider's
address and nowhere else.
"""

from __future__ import annotations

import ipaddress
import re
from collections.abc import Iterator, Mapping
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass, field
from typing import Literal
from urllib.parse import urlsplit

from config.settings import settings

Role = Literal["design", "code", "eval", "default"]
ROLES: tuple[Role, ...] = ("design", "code", "eval", "default")
Protocol = Literal["ollama", "anthropic", "openai", "chat"]

_MODEL_NAME = re.compile(r"[A-Za-z0-9][\w.:/@+-]{0,199}")


class LLMConfigError(ValueError):
    """The configuration cannot be used; the message is safe to show."""


@dataclass(frozen=True)
class ProviderSpec:
    id: str
    label: str
    protocol: Protocol
    base_url: str = ""
    # Provider defaults, checked against each vendor's model list on 2026-12-23.
    models: Mapping[str, str] = field(default_factory=dict)
    key_setting: str = ""
    keys_url: str = ""

    @property
    def is_local(self) -> bool:
        return self.id == "ollama"

    @property
    def needs_key(self) -> bool:
        return self.id not in {"ollama", "custom"}


PROVIDERS: dict[str, ProviderSpec] = {
    spec.id: spec
    for spec in (
        ProviderSpec("ollama", "Ollama (local)", "ollama"),
        ProviderSpec(
            "anthropic",
            "Anthropic Claude",
            "anthropic",
            "https://api.anthropic.com",
            {"design": "claude-opus-5-6", "code": "claude-opus-5-6", "eval": "claude-haiku-5-5"},
            "anthropic_api_key",
            "https://platform.claude.com/settings/keys",
        ),
        ProviderSpec(
            "openai",
            "OpenAI",
            "openai",
            "https://api.openai.com/v1",
            {"design": "gpt-6.2-sol", "code": "gpt-6.2-sol", "eval": "gpt-6-luna"},
            "openai_api_key",
            "https://platform.openai.com/api-keys",
        ),
        ProviderSpec(
            "gemini",
            "Google Gemini",
            "chat",
            "https://generativelanguage.googleapis.com/v1beta/openai",
            {
                "design": "gemini-3.8-flash",
                "code": "gemini-3.8-flash",
                "eval": "gemini-3.5-flash-lite",
            },
            "gemini_api_key",
            "https://aistudio.google.com/apikey",
        ),
        ProviderSpec(
            "openrouter",
            "OpenRouter",
            "chat",
            "https://openrouter.ai/api/v1",
            {
                "design": "anthropic/claude-opus-5.6",
                "code": "anthropic/claude-opus-5.6",
                "eval": "anthropic/claude-haiku-5.5",
            },
            "openrouter_api_key",
            "https://openrouter.ai/settings/keys",
        ),
        ProviderSpec("custom", "Custom server", "chat", key_setting="llm_custom_api_key"),
    )
}


@dataclass(frozen=True)
class LLMConfig:
    provider: str
    models: Mapping[str, str]
    base_url: str
    api_key: str = field(default="", repr=False)
    source: Literal["environment", "user"] = "environment"

    @property
    def spec(self) -> ProviderSpec:
        return PROVIDERS[self.provider]

    def model_for(self, role: str) -> str:
        model = self.models.get(role) or self.models.get("eval") or self.models.get("design")
        if not model:
            raise LLMConfigError(f"No model is configured for {self.spec.label}")
        return model

    def describe(self, role: str) -> str:
        """`provider/model`, for logs and run records."""
        return f"{self.provider}/{self.model_for(role)}"


def validate_model_name(name: str) -> str:
    name = name.strip()
    if not _MODEL_NAME.fullmatch(name):
        raise LLMConfigError(f"{name[:80]!r} is not a valid model name")
    return name


def validate_base_url(url: str) -> str:
    """An absolute http(s) address without credentials; http only to a private host.

    A key sent over plain http to a public address can be read on the way.
    """
    url = url.strip().rstrip("/")
    try:
        parts = urlsplit(url)
        host = parts.hostname or ""
        _ = parts.port
    except ValueError as exc:
        raise LLMConfigError("The base URL is not valid") from exc
    if parts.scheme not in {"http", "https"} or not host:
        raise LLMConfigError("The base URL must start with http:// or https://")
    if parts.username or parts.password or parts.query or parts.fragment:
        raise LLMConfigError("The base URL must not contain credentials, a query or a fragment")
    if parts.scheme == "http" and not _is_private_host(host):
        raise LLMConfigError("A public server must be reached over https://")
    return url


def _is_private_host(host: str) -> bool:
    if host == "localhost" or host.endswith((".localhost", ".local", ".internal")):
        return True
    try:
        address = ipaddress.ip_address(host)
    except ValueError:
        return "." not in host  # a container or LAN name
    return address.is_loopback or address.is_private


def ollama_models() -> dict[str, str]:
    return {
        "design": settings.ollama_design_model,
        "code": settings.ollama_code_model,
        "eval": settings.ollama_eval_model,
        "default": settings.ollama_default_model,
    }


def default_models(provider: str) -> dict[str, str]:
    return ollama_models() if provider == "ollama" else dict(PROVIDERS[provider].models)


def server_key(provider: str) -> str:
    """The key the operator set in the environment, if any."""
    name = PROVIDERS[provider].key_setting
    return getattr(settings, name).get_secret_value().strip() if name else ""


def default_base_url(provider: str) -> str:
    if provider == "ollama":
        return settings.ollama_base_url.rstrip("/")
    if provider == "custom":
        return settings.llm_custom_base_url.strip().rstrip("/")
    return PROVIDERS[provider].base_url


def environment_config() -> LLMConfig:
    provider = settings.llm_provider
    overrides = {
        "design": settings.llm_design_model,
        "code": settings.llm_code_model,
        "eval": settings.llm_eval_model,
    }
    models = default_models(provider) | {k: v.strip() for k, v in overrides.items() if v.strip()}
    return LLMConfig(provider, models, default_base_url(provider), server_key(provider))


_active: ContextVar[LLMConfig | None] = ContextVar("llm_config", default=None)


def current_llm_config() -> LLMConfig:
    """The configuration of the running pipeline, or the environment's."""
    return _active.get() or environment_config()


@contextmanager
def use_llm_config(config: LLMConfig | None) -> Iterator[None]:
    token = _active.set(config)
    try:
        yield
    finally:
        _active.reset(token)
