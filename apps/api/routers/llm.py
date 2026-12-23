"""eljazari.ai — Language-model settings: provider, models and API keys.

Keys are write-only. Nothing here returns one; a saved key is shown as its last
four characters.
"""

from __future__ import annotations

from collections.abc import Callable, Coroutine
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from fastapi.exceptions import RequestValidationError
from fastapi.routing import APIRoute
from pydantic import BaseModel, Field, SecretStr
from sqlalchemy.ext.asyncio import AsyncSession

from db.session import get_db
from middleware.auth import AuthUser, CurrentUser
from middleware.rate_limit import llm_test_limit
from models.llm_settings import UserLLMSettings
from services.llm_config import (
    PROVIDERS,
    LLMConfig,
    LLMConfigError,
    default_models,
    server_key,
    validate_base_url,
    validate_model_name,
)
from services.llm_service import LLMError, LLMService
from services.llm_settings import (
    EDITABLE_ROLES,
    build_user_config,
    clean_api_key,
    custom_url_allowed,
    delete_user_key,
    save_user_settings,
)


class _NoEchoRoute(APIRoute):
    """Validation errors without the submitted values: FastAPI's default 422
    repeats the input, and the input here can be an API key."""

    def get_route_handler(self) -> Callable[[Request], Coroutine[Any, Any, Response]]:
        handler = super().get_route_handler()

        async def without_input(request: Request) -> Response:
            try:
                return await handler(request)
            except RequestValidationError as exc:
                errors = [{k: e[k] for k in ("type", "loc", "msg") if k in e} for e in exc.errors()]
                raise RequestValidationError(errors) from None

        return without_input


router = APIRouter(route_class=_NoEchoRoute)

ProviderId = Literal["ollama", "anthropic", "openai", "gemini", "openrouter", "custom"]


class ProviderInfo(BaseModel):
    id: str
    label: str
    local: bool
    needs_key: bool
    keys_url: str
    default_models: dict[str, str]
    models: dict[str, str]
    # "own": saved by this user; "server": set by the operator; "none"
    key_source: Literal["own", "server", "none"]
    key_last4: str | None = None


class LLMSettingsResponse(BaseModel):
    # What runs started now will use.
    active_provider: str
    active_models: dict[str, str]
    source: Literal["environment", "user"]
    ready: bool
    custom_base_url: str
    custom_url_allowed: bool
    providers: list[ProviderInfo]


class LLMSettingsUpdate(BaseModel):
    # None returns to the server's configuration.
    provider: ProviderId | None
    models: dict[str, str] | None = None
    api_key: SecretStr | None = Field(default=None, max_length=400)
    base_url: str | None = Field(default=None, max_length=500)


class ProviderProbe(BaseModel):
    """Values being typed; anything left out falls back to what is saved."""

    provider: ProviderId
    api_key: SecretStr | None = Field(default=None, max_length=400)
    base_url: str | None = Field(default=None, max_length=500)
    model: str | None = Field(default=None, max_length=200)


class ModelsResponse(BaseModel):
    models: list[str]


class TestResponse(BaseModel):
    ok: bool
    model: str
    message: str


def _bad_request(exc: Exception) -> HTTPException:
    return HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc))


def _editable(models) -> dict[str, str]:
    return {role: models[role] for role in EDITABLE_ROLES if models.get(role)}


def _describe(user: CurrentUser, row: UserLLMSettings | None) -> LLMSettingsResponse:
    config = build_user_config(user.user_uuid, row)
    infos = []
    for spec in PROVIDERS.values():
        stored = ((row.api_keys if row else None) or {}).get(spec.id)
        source: Literal["own", "server", "none"] = "none"
        if stored:
            source = "own"
        elif spec.key_setting and server_key(spec.id):
            source = "server"
        infos.append(
            ProviderInfo(
                id=spec.id,
                label=spec.label,
                local=spec.is_local,
                needs_key=spec.needs_key,
                keys_url=spec.keys_url,
                default_models=_editable(default_models(spec.id)),
                models=_editable(build_user_config(user.user_uuid, row, spec.id).models),
                key_source=source,
                key_last4=stored.get("last4") if stored else None,
            )
        )
    return LLMSettingsResponse(
        active_provider=config.provider,
        active_models=_editable(config.models),
        source=config.source,
        ready=bool(config.base_url) and (bool(config.api_key) or not config.spec.needs_key),
        custom_base_url=(row.custom_base_url if row else "") or "",
        custom_url_allowed=custom_url_allowed(),
        providers=infos,
    )


async def _probe_config(db: AsyncSession, user: CurrentUser, probe: ProviderProbe) -> LLMConfig:
    row = await db.get(UserLLMSettings, user.user_uuid)
    config = build_user_config(user.user_uuid, row, probe.provider)
    models = dict(config.models)
    if probe.model and probe.model.strip():
        models = {role: validate_model_name(probe.model) for role in EDITABLE_ROLES}
    key, base_url = config.api_key, config.base_url
    if probe.provider == "custom" and probe.base_url and probe.base_url.strip():
        if not custom_url_allowed():
            raise LLMConfigError("In production the custom address is set by the operator")
        typed = validate_base_url(probe.base_url)
        if typed != base_url:
            key = ""  # a saved key belongs to the saved address
        base_url = typed
    if probe.api_key and probe.api_key.get_secret_value().strip():
        key = clean_api_key(probe.api_key.get_secret_value())
    return LLMConfig(probe.provider, models, base_url, key, "user")


@router.get("/settings", response_model=LLMSettingsResponse)
async def read_settings(user: AuthUser, db: AsyncSession = Depends(get_db)) -> LLMSettingsResponse:
    return _describe(user, await db.get(UserLLMSettings, user.user_uuid))


@router.put("/settings", response_model=LLMSettingsResponse)
async def update_settings(
    body: LLMSettingsUpdate, user: AuthUser, db: AsyncSession = Depends(get_db)
) -> LLMSettingsResponse:
    try:
        row = await save_user_settings(
            db,
            user.user_uuid,
            provider=body.provider or "",
            models=body.models,
            api_key=body.api_key.get_secret_value() if body.api_key else None,
            base_url=body.base_url,
        )
    except LLMConfigError as exc:
        raise _bad_request(exc) from exc
    return _describe(user, row)


@router.delete("/keys/{provider}", response_model=LLMSettingsResponse)
async def delete_key(
    provider: ProviderId, user: AuthUser, db: AsyncSession = Depends(get_db)
) -> LLMSettingsResponse:
    await delete_user_key(db, user.user_uuid, provider)
    return _describe(user, await db.get(UserLLMSettings, user.user_uuid))


@router.post("/models", response_model=ModelsResponse)
@llm_test_limit
async def list_models(
    request: Request,
    response: Response,
    body: ProviderProbe,
    user: AuthUser,
    db: AsyncSession = Depends(get_db),
) -> ModelsResponse:
    """The models this key (or the local Ollama) offers."""
    try:
        config = await _probe_config(db, user, body)
        return ModelsResponse(models=await LLMService().list_models(config))
    except LLMConfigError as exc:
        raise _bad_request(exc) from exc
    except LLMError as exc:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc


@router.post("/test", response_model=TestResponse)
@llm_test_limit
async def test_connection(
    request: Request,
    response: Response,
    body: ProviderProbe,
    user: AuthUser,
    db: AsyncSession = Depends(get_db),
) -> TestResponse:
    """One short real answer: proves the key, the model and the JSON schema support."""
    try:
        config = await _probe_config(db, user, body)
        model = config.model_for("design")
    except LLMConfigError as exc:
        raise _bad_request(exc) from exc
    schema = {
        "type": "object",
        "properties": {"ready": {"type": "boolean"}},
        "required": ["ready"],
        "additionalProperties": False,
    }
    try:
        await LLMService(timeout_s=60).generate(
            'Answer with the JSON object {"ready": true}.',
            role="design",
            temperature=0.0,
            schema=schema,
            schema_name="ready",
            max_tokens=64,
            config=config,
        )
    except LLMError as exc:
        return TestResponse(ok=False, model=model, message=str(exc))
    return TestResponse(ok=True, model=model, message=f"{config.spec.label} answered")
