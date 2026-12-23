"""One client for every language model the agents can use.

Ollama is called through its own API; Anthropic through the Messages API; OpenAI
through the Responses API; Gemini, OpenRouter and any other compatible server
through Chat Completions. Plain HTTP, so a provider adds no dependency.

Rules every provider follows here:

* the model is an untrusted author: its text is parsed and validated by the
  caller, and a truncated or refused answer is an error, never a short answer;
* cloud models get no ``temperature`` (the current reasoning models reject it)
  and a token budget that leaves room for thinking, which counts towards it;
* error messages carry the provider's reason and never the key.
"""

from __future__ import annotations

import asyncio
import json
import logging
import random
from typing import Any

import httpx

from services.llm_config import LLMConfig, Role, current_llm_config

logger = logging.getLogger(__name__)

ANTHROPIC_VERSION = "2026-10-21"
# Thinking counts towards the limit on the current Claude and GPT models. An
# answer here is a few hundred tokens; the rest is headroom, not a target.
CLOUD_MAX_TOKENS = 16_000
CLOUD_MIN_TIMEOUT_S = 180.0
MAX_ATTEMPTS = 3
MAX_RETRY_WAIT_S = 20.0
_RETRY_STATUS = {408, 409, 429, 500, 502, 503, 504, 529}


class LLMError(RuntimeError):
    """A model call failed. The message is safe to log and to show."""

    def __init__(self, message: str, *, status: int | None = None) -> None:
        super().__init__(message)
        self.status = status


class LLMTimeout(LLMError, TimeoutError):
    """The model did not answer in time."""


def _redact(text: str, config: LLMConfig) -> str:
    return text.replace(config.api_key, "[key]") if config.api_key else text


def _error_detail(response: httpx.Response, config: LLMConfig) -> str:
    try:
        body = response.json()
    except ValueError:
        body = None
    if isinstance(body, list) and body:  # Gemini wraps errors in a list
        body = body[0]
    detail: Any = None
    if isinstance(body, dict):
        error = body.get("error", body.get("detail"))
        detail = error.get("message") if isinstance(error, dict) else error
    text = str(detail) if detail else response.reason_phrase
    return _redact(" ".join(text.split())[:300], config)


def _headers(config: LLMConfig) -> dict[str, str]:
    if not config.api_key:
        return {}
    if config.spec.protocol == "anthropic":
        return {"x-api-key": config.api_key, "anthropic-version": ANTHROPIC_VERSION}
    return {"Authorization": f"Bearer {config.api_key}"}


def _ensure_usable(config: LLMConfig) -> None:
    if config.spec.needs_key and not config.api_key:
        raise LLMError(
            f"No API key for {config.spec.label}. Add one in Settings → Models, or set "
            f"{config.spec.key_setting.upper()} on the server"
        )
    if not config.base_url:
        raise LLMError(f"No address is configured for {config.spec.label}")


def _retry_wait(response: httpx.Response | None, attempt: int) -> float:
    if response is not None:
        try:
            return min(MAX_RETRY_WAIT_S, max(0.0, float(response.headers["retry-after"])))
        except (KeyError, ValueError):
            pass
    return min(MAX_RETRY_WAIT_S, 2.0**attempt + random.uniform(0, 0.5))


def _anthropic_text(body: dict[str, Any]) -> str:
    reason = body.get("stop_reason")
    if reason == "refusal":
        raise LLMError("The model declined this request")
    if reason == "max_tokens":
        raise LLMError("The model's answer was cut off at the token limit")
    if reason not in {"end_turn", "stop_sequence"}:
        raise LLMError(f"The model stopped early ({reason})")
    return "".join(b.get("text", "") for b in body.get("content", []) if b.get("type") == "text")


def _responses_text(body: dict[str, Any]) -> str:
    if body.get("status") != "completed":
        why = (body.get("incomplete_details") or {}).get("reason") or body.get("status")
        raise LLMError(f"The model's answer is incomplete ({why})")
    parts = [
        part
        for item in body.get("output", [])
        if item.get("type") == "message"
        for part in item.get("content", [])
    ]
    if any(part.get("type") == "refusal" for part in parts):
        raise LLMError("The model declined this request")
    return "".join(part.get("text", "") for part in parts if part.get("type") == "output_text")


def _chat_text(body: dict[str, Any]) -> str:
    choices = body.get("choices") or []
    if not choices:
        raise LLMError("The provider returned no answer")
    choice = choices[0]
    message = choice.get("message") or {}
    reason = choice.get("finish_reason")
    if message.get("refusal") or reason == "content_filter":
        raise LLMError("The model declined this request")
    if reason == "length":
        raise LLMError("The model's answer was cut off at the token limit")
    return message.get("content") or ""


def _ollama_text(body: dict[str, Any]) -> str:
    if body.get("done_reason") == "length":
        raise LLMError("The model's answer was cut off at the token limit")
    return body.get("response") or ""


def llm_budget_s(local_s: float) -> float:
    """How long a caller should wait for the running configuration's model.

    ``local_s`` is tuned for a small model that starts answering at once; cloud
    models think first.
    """
    return local_s if current_llm_config().spec.is_local else max(local_s, CLOUD_MIN_TIMEOUT_S)


class LLMService:
    """Sends prompts to the provider configured for this run."""

    def __init__(
        self, timeout_s: float = 120.0, *, transport: httpx.AsyncBaseTransport | None = None
    ) -> None:
        self.timeout_s = timeout_s
        self._transport = transport

    def _client(self, timeout: float) -> httpx.AsyncClient:
        # One client per call: agents live in worker threads with their own event
        # loops, and a pooled connection cannot move between loops. Redirects stay
        # off (httpx's default) so a key never follows one to another host.
        return httpx.AsyncClient(
            timeout=httpx.Timeout(timeout, connect=min(15.0, timeout)), transport=self._transport
        )

    @staticmethod
    def _request(
        config: LLMConfig,
        model: str,
        prompt: str,
        *,
        temperature: float,
        schema: dict[str, Any] | None,
        schema_name: str,
        max_tokens: int,
        json_mode: bool,
    ) -> tuple[str, dict[str, Any]]:
        protocol = config.spec.protocol
        if protocol == "ollama":
            payload: dict[str, Any] = {
                "model": model,
                "prompt": prompt,
                "stream": False,
                # Thinking models (qwen3.5, gemma4) otherwise spend the whole token
                # budget reasoning; others ignore it.
                "think": False,
                "options": {"temperature": temperature, "num_predict": max_tokens},
            }
            if schema is not None:
                payload["format"] = schema
            elif json_mode:
                payload["format"] = "json"
            return "/api/generate", payload

        budget = max(max_tokens, CLOUD_MAX_TOKENS)
        if protocol == "anthropic":
            payload = {
                "model": model,
                "max_tokens": budget,
                "messages": [{"role": "user", "content": prompt}],
            }
            if schema is not None:
                payload["output_config"] = {"format": {"type": "json_schema", "schema": schema}}
            return "/v1/messages", payload
        if protocol == "openai":
            payload = {
                "model": model,
                "input": prompt,
                "max_output_tokens": budget,
                "store": False,
            }
            if schema is not None:
                payload["text"] = {
                    "format": {
                        "type": "json_schema",
                        "name": schema_name,
                        "schema": schema,
                        "strict": True,
                    }
                }
            return "/responses", payload
        payload = {
            "model": model,
            "messages": [{"role": "user", "content": prompt}],
            "max_tokens": budget,
        }
        if schema is not None:
            payload["response_format"] = {
                "type": "json_schema",
                "json_schema": {"name": schema_name, "schema": schema, "strict": True},
            }
        elif json_mode:
            payload["response_format"] = {"type": "json_object"}
        return "/chat/completions", payload

    async def generate(
        self,
        prompt: str,
        *,
        role: Role = "default",
        temperature: float = 0.3,
        schema: dict[str, Any] | None = None,
        schema_name: str = "answer",
        max_tokens: int = 1024,
        request_timeout: float | None = None,
        config: LLMConfig | None = None,
        model: str | None = None,
    ) -> str:
        """The model's text answer. Raises :class:`LLMError` when there is none.

        ``schema`` asks the provider to enforce a JSON schema. A model that does
        not support it answers 400; the call is then repeated asking for JSON
        only, and the caller's own validation decides.
        """
        config = config or current_llm_config()
        _ensure_usable(config)
        model = model or config.model_for(role)
        timeout = request_timeout or self.timeout_s
        if not config.spec.is_local:
            timeout = max(timeout, CLOUD_MIN_TIMEOUT_S)

        def build(with_schema: bool) -> tuple[str, dict[str, Any]]:
            return self._request(
                config,
                model,
                prompt,
                temperature=temperature,
                schema=schema if with_schema else None,
                schema_name=schema_name,
                max_tokens=max_tokens,
                json_mode=schema is not None,
            )

        try:
            body = await self._post(config, *build(True), timeout)
        except LLMError as exc:
            if schema is None or exc.status not in {400, 422}:
                raise
            logger.warning(
                "%s refused the JSON schema (%s); asking for plain JSON",
                config.describe(role),
                exc,
            )
            body = await self._post(config, *build(False), timeout)

        read = {
            "ollama": _ollama_text,
            "anthropic": _anthropic_text,
            "openai": _responses_text,
            "chat": _chat_text,
        }[config.spec.protocol]
        text = read(body).strip()
        if not text:
            raise LLMError("The model returned an empty answer")
        return text

    async def _post(
        self, config: LLMConfig, path: str, payload: dict[str, Any], timeout: float
    ) -> dict[str, Any]:
        label = config.spec.label
        # A local model is one process on this machine: repeating a slow call
        # only queues another one behind it.
        attempts = 1 if config.spec.is_local else MAX_ATTEMPTS
        async with self._client(timeout) as client:
            for attempt in range(1, attempts + 1):
                response: httpx.Response | None = None
                try:
                    response = await client.post(
                        f"{config.base_url}{path}", json=payload, headers=_headers(config)
                    )
                except httpx.TimeoutException as exc:
                    raise LLMTimeout(f"{label} did not answer within {timeout:.0f} s") from exc
                except httpx.HTTPError as exc:
                    if attempt == attempts:
                        raise LLMError(f"{label} is not reachable ({type(exc).__name__})") from exc
                else:
                    if response.is_success:
                        try:
                            body = response.json()
                        except (ValueError, json.JSONDecodeError) as exc:
                            raise LLMError(f"{label} did not answer with JSON") from exc
                        if not isinstance(body, dict):
                            raise LLMError(f"{label} answered in an unknown form")
                        return body
                    if response.status_code not in _RETRY_STATUS or attempt == attempts:
                        raise LLMError(
                            f"{label} answered {response.status_code}: "
                            f"{_error_detail(response, config)}",
                            status=response.status_code,
                        )
                await asyncio.sleep(_retry_wait(response, attempt))
        raise LLMError(f"{label} did not answer")  # pragma: no cover - loop always ends above

    async def list_models(self, config: LLMConfig | None = None) -> list[str]:
        """The models this key (or this Ollama server) can use."""
        config = config or current_llm_config()
        _ensure_usable(config)
        protocol = config.spec.protocol
        path = {"ollama": "/api/tags", "anthropic": "/v1/models?limit=100"}.get(protocol, "/models")
        async with self._client(20.0) as client:
            try:
                response = await client.get(f"{config.base_url}{path}", headers=_headers(config))
            except httpx.HTTPError as exc:
                raise LLMError(
                    f"{config.spec.label} is not reachable ({type(exc).__name__})"
                ) from exc
        if not response.is_success:
            raise LLMError(
                f"{config.spec.label} answered {response.status_code}: "
                f"{_error_detail(response, config)}",
                status=response.status_code,
            )
        try:
            body = response.json()
            if protocol == "ollama":
                return sorted(m["name"] for m in body.get("models", []))
            # Gemini lists "models/gemini-…"; the chat endpoint takes the bare name.
            return sorted(str(m["id"]).removeprefix("models/") for m in body.get("data", []))
        except (ValueError, KeyError, TypeError, AttributeError) as exc:
            raise LLMError(f"{config.spec.label} listed its models in an unknown form") from exc

    async def health_check(self, config: LLMConfig | None = None) -> bool:
        try:
            await self.list_models(config)
        except LLMError:
            return False
        return True


class RoleLLM:
    """A text-in, text-out model for one role, resolved when it is called.

    Agents are built once and reused across users' runs; resolving at call time
    keeps one user's provider and key out of another's run.
    """

    def __init__(
        self,
        role: Role,
        *,
        temperature: float,
        timeout_s: float = 120.0,
        max_tokens: int = 2048,
    ) -> None:
        self.role: Role = role
        self.temperature = temperature
        self.timeout_s = timeout_s
        self.max_tokens = max_tokens
        self._service = LLMService(timeout_s)

    async def ainvoke(self, prompt: str) -> str:
        return await self._service.generate(
            prompt,
            role=self.role,
            temperature=self.temperature,
            max_tokens=self.max_tokens,
            request_timeout=self.timeout_s,
        )
