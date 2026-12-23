"""Model providers: requests, answers, failures, stored keys and whose run uses what."""

from __future__ import annotations

import json
import logging
import uuid

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import SecretStr
from sqlalchemy.exc import OperationalError

from agents.design_agent import DesignAgent, _stated_battery_cells, _stated_max_weight_g
from agents.llm_schemas import DESIGN_SCHEMA, MISSION_PLAN_SCHEMA
from config.settings import settings
from db.session import get_db
from middleware.auth import CurrentUser, get_current_user
from models.llm_settings import UserLLMSettings
from models.project import Project
from services import llm_service, pipeline_runtime
from services.llm_config import (
    PROVIDERS,
    LLMConfig,
    LLMConfigError,
    current_llm_config,
    default_base_url,
    environment_config,
    use_llm_config,
    validate_base_url,
    validate_model_name,
)
from services.llm_service import LLMError, LLMService, LLMTimeout, RoleLLM, llm_budget_s
from services.llm_settings import (
    build_user_config,
    decrypt_key,
    delete_user_key,
    encrypt_key,
    load_project_config,
    save_user_settings,
)

KEY = "sk-test-test-test-test-test"
SCHEMA = {
    "type": "object",
    "properties": {"ok": {"type": "boolean"}},
    "required": ["ok"],
    "additionalProperties": False,
}
ANSWERS = {
    "ollama": {"response": '{"ok": true}', "done_reason": "stop"},
    "anthropic": {
        "stop_reason": "end_turn",
        "content": [
            {"type": "thinking", "thinking": ""},
            {"type": "text", "text": '{"ok": true}'},
        ],
    },
    "openai": {
        "status": "completed",
        "output": [
            {"type": "reasoning", "summary": []},
            {"type": "message", "content": [{"type": "output_text", "text": '{"ok": true}'}]},
        ],
    },
    "chat": {"choices": [{"finish_reason": "stop", "message": {"content": '{"ok": true}'}}]},
}


@pytest.fixture(autouse=True)
def _no_developer_provider(monkeypatch):
    """The developer's own provider and keys must not decide these tests."""
    for name in ("anthropic", "openai", "gemini", "openrouter", "llm_custom"):
        monkeypatch.setattr(settings, f"{name}_api_key", SecretStr(""))
    monkeypatch.setattr(settings, "llm_provider", "ollama")
    for role in ("design", "code", "eval"):
        monkeypatch.setattr(settings, f"llm_{role}_model", "")
    monkeypatch.setattr(settings, "llm_custom_base_url", "")

    async def no_wait(_seconds):
        return None

    monkeypatch.setattr(llm_service.asyncio, "sleep", no_wait)


def config_for(provider: str, key: str = KEY) -> LLMConfig:
    base = "http://localhost:9000/v1" if provider == "custom" else default_base_url(provider)
    models = dict(PROVIDERS[provider].models) or {"design": "m1", "eval": "m2"}
    return LLMConfig(provider, models, base, "" if provider == "ollama" else key)


def service(handler) -> LLMService:
    return LLMService(transport=httpx.MockTransport(handler))


@pytest.mark.asyncio
@pytest.mark.parametrize("provider", list(PROVIDERS))
async def test_each_provider_gets_its_own_request_shape(provider):
    seen: list[httpx.Request] = []

    def handler(request):
        seen.append(request)
        return httpx.Response(200, json=ANSWERS[PROVIDERS[provider].protocol])

    config = config_for(provider)
    text = await service(handler).generate("hi", role="design", schema=SCHEMA, config=config)
    assert json.loads(text) == {"ok": True}
    request, body = seen[0], json.loads(seen[0].content)
    assert body["model"] == config.model_for("design")
    protocol = PROVIDERS[provider].protocol
    if protocol == "ollama":
        assert request.url.path == "/api/generate"
        # A top-level temperature, as sent before v2, is ignored by Ollama.
        assert body["options"]["temperature"] == 0.3 and "temperature" not in body
        assert body["think"] is False and body["format"] == SCHEMA
        assert "authorization" not in request.headers
        return
    assert "temperature" not in body  # current reasoning models reject it
    if protocol == "anthropic":
        assert str(request.url) == "https://api.anthropic.com/v1/messages"
        assert request.headers["x-api-key"] == KEY
        assert request.headers["anthropic-version"] == "2026-10-21"
        assert body["output_config"]["format"] == {"type": "json_schema", "schema": SCHEMA}
        assert body["max_tokens"] >= 16_000
    elif protocol == "openai":
        assert str(request.url) == "https://api.openai.com/v1/responses"
        assert request.headers["authorization"] == f"Bearer {KEY}"
        assert body["text"]["format"]["schema"] == SCHEMA and body["store"] is False
    else:
        assert request.url.path.endswith("/chat/completions")
        assert body["response_format"]["json_schema"]["schema"] == SCHEMA


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "provider,answer,fragment",
    [
        ("anthropic", {"stop_reason": "refusal", "content": []}, "declined"),
        ("anthropic", {"stop_reason": "max_tokens", "content": []}, "cut off"),
        ("anthropic", {"stop_reason": "schema_enforcement_failed", "content": []}, "stopped early"),
        (
            "openai",
            {"status": "incomplete", "incomplete_details": {"reason": "max_output_tokens"}},
            "incomplete",
        ),
        ("gemini", {"choices": [{"finish_reason": "length", "message": {}}]}, "cut off"),
        ("openrouter", {"choices": []}, "no answer"),
        ("ollama", {"response": '{"topology": "qu', "done_reason": "length"}, "cut off"),
        ("ollama", {"response": " ", "done_reason": "stop"}, "empty"),
    ],
)
async def test_a_partial_or_refused_answer_is_an_error(provider, answer, fragment):
    with pytest.raises(LLMError, match=fragment):
        await service(lambda _: httpx.Response(200, json=answer)).generate(
            "hi", config=config_for(provider)
        )


@pytest.mark.asyncio
async def test_a_model_without_schema_support_is_asked_for_plain_json():
    bodies = []

    def handler(request):
        bodies.append(json.loads(request.content))
        if "json_schema" in request.content.decode():
            return httpx.Response(400, json={"error": {"message": "json_schema not supported"}})
        return httpx.Response(200, json=ANSWERS["chat"])

    await service(handler).generate("hi", schema=SCHEMA, config=config_for("custom"))
    assert [b["response_format"]["type"] for b in bodies] == ["json_schema", "json_object"]


@pytest.mark.asyncio
async def test_a_rate_limit_is_retried_and_a_bad_key_is_not():
    calls = []

    def limited(request):
        calls.append(1)
        if len(calls) < 3:
            return httpx.Response(429, headers={"retry-after": "1"})
        return httpx.Response(200, json=ANSWERS["anthropic"])

    assert await service(limited).generate("hi", config=config_for("anthropic"))
    assert len(calls) == 3

    calls.clear()

    def denied(request):
        calls.append(1)
        return httpx.Response(401, json={"error": {"message": f"invalid key {KEY}"}})

    with pytest.raises(LLMError, match="answered 401") as caught:
        await service(denied).generate("hi", config=config_for("openai"))
    assert len(calls) == 1
    assert KEY not in str(caught.value)


@pytest.mark.asyncio
async def test_a_redirect_is_not_followed_with_the_key():
    hosts = []

    def handler(request):
        hosts.append(request.url.host)
        return httpx.Response(307, headers={"location": "https://elsewhere.example/v1"})

    with pytest.raises(LLMError, match="answered 307"):
        await service(handler).generate("hi", config=config_for("openai"))
    assert hosts == ["api.openai.com"]


@pytest.mark.asyncio
async def test_a_timeout_is_a_timeout_and_a_missing_key_never_calls_out():
    def slow(request):
        raise httpx.ReadTimeout("", request=request)

    with pytest.raises(TimeoutError) as caught:
        await service(slow).generate("hi", config=config_for("ollama"), request_timeout=5)
    assert isinstance(caught.value, LLMTimeout) and "within 5 s" in str(caught.value)

    def never(request):
        raise AssertionError("called without a key")

    with pytest.raises(LLMError, match="No API key"):
        await service(never).generate("hi", config=config_for("anthropic", key=""))


@pytest.mark.asyncio
async def test_models_are_listed_for_each_protocol():
    ollama = service(lambda _: httpx.Response(200, json={"models": [{"name": "b"}, {"name": "a"}]}))
    assert await ollama.list_models(config_for("ollama")) == ["a", "b"]
    gemini = service(
        lambda _: httpx.Response(200, json={"data": [{"id": "models/gemini-3.8-flash"}]})
    )
    assert await gemini.list_models(config_for("gemini")) == ["gemini-3.8-flash"]


def test_a_key_does_not_appear_in_a_printed_configuration():
    assert KEY not in repr(config_for("anthropic"))


def _objects(schema):
    if schema.get("type") == "object":
        yield schema
        for child in schema["properties"].values():
            yield from _objects(child)
    elif schema.get("type") == "array":
        yield from _objects(schema["items"])


@pytest.mark.parametrize("schema", [DESIGN_SCHEMA, MISSION_PLAN_SCHEMA])
def test_the_schemas_keep_to_what_every_provider_enforces(schema):
    for node in _objects(schema):
        assert node["additionalProperties"] is False
        assert node["required"] == list(node["properties"])
    text = json.dumps(schema)
    assert not any(word in text for word in ('"minimum"', '"maximum"', '"oneOf"', '"minItems"'))


def test_the_active_configuration_is_scoped_to_its_run():
    assert current_llm_config().provider == "ollama"
    with use_llm_config(config_for("openai")):
        assert current_llm_config().provider == "openai"
        assert llm_budget_s(20) == 180
    assert current_llm_config().provider == "ollama" and llm_budget_s(20) == 20


@pytest.mark.asyncio
async def test_a_role_model_is_resolved_when_it_is_called():
    llm = RoleLLM("eval", temperature=0.0)
    seen = []

    def handler(request):
        seen.append((request.url.host, json.loads(request.content)["model"]))
        return httpx.Response(200, json=ANSWERS["anthropic"])

    llm._service = service(handler)
    with use_llm_config(config_for("anthropic")):
        await llm.ainvoke("hi")
    assert seen == [("api.anthropic.com", "claude-haiku-5-5")]


def test_the_environment_selects_provider_model_and_key(monkeypatch):
    monkeypatch.setattr(settings, "llm_provider", "anthropic")
    monkeypatch.setattr(settings, "anthropic_api_key", SecretStr(KEY))
    monkeypatch.setattr(settings, "llm_code_model", "claude-sonnet-5-6")
    config = environment_config()
    assert config.api_key == KEY and config.source == "environment"
    assert config.model_for("code") == "claude-sonnet-5-6"
    assert config.model_for("default") == config.model_for("eval") == "claude-haiku-5-5"


@pytest.mark.parametrize(
    "url",
    [
        "ftp://host/v1",
        "http://example.com/v1",
        "https://user:pw@example.com/v1",
        "https://example.com/v1?key=1",
        "not a url",
        "http://8.8.8.8/v1",
    ],
)
def test_unsafe_addresses_are_refused(url):
    with pytest.raises(LLMConfigError):
        validate_base_url(url)


def test_usable_addresses_and_model_names_pass():
    assert validate_base_url("http://localhost:1234/v1/") == "http://localhost:1234/v1"
    assert validate_base_url("http://192.168.1.5:8000/v1") == "http://192.168.1.5:8000/v1"
    assert validate_base_url("https://llm.example.com/v1") == "https://llm.example.com/v1"
    assert validate_model_name(" anthropic/claude-opus-5.6 ") == "anthropic/claude-opus-5.6"
    assert validate_model_name("qwen3.5:9b") == "qwen3.5:9b"
    with pytest.raises(LLMConfigError):
        validate_model_name("m\nX-Injected: 1")


# ── Stored settings ──────────────────────────────────────────────────────────


class FakeSession:
    """The three calls the settings service makes, over a dictionary."""

    def __init__(self) -> None:
        self.rows: dict = {}

    async def get(self, model, key):
        return self.rows.get((model, key))

    def add(self, row) -> None:
        self.rows[(type(row), row.user_id)] = row

    async def flush(self) -> None:
        return None


USER, OTHER = uuid.uuid4(), uuid.uuid4()


def test_a_stored_key_belongs_to_one_user_and_one_provider(monkeypatch):
    stored = encrypt_key(USER, "openai", KEY)
    assert KEY not in json.dumps(stored) and stored["last4"] == KEY[-4:]
    assert decrypt_key(USER, "openai", stored) == KEY
    assert decrypt_key(OTHER, "openai", stored) == ""
    assert decrypt_key(USER, "custom", stored) == ""
    monkeypatch.setattr(settings, "api_secret_key", "another-secret-of-at-least-32-characters")
    assert decrypt_key(USER, "openai", stored) == ""


@pytest.mark.asyncio
async def test_a_users_choice_is_saved_and_used_for_their_projects_only():
    db = FakeSession()
    await save_user_settings(
        db, USER, provider="anthropic", api_key=KEY, models={"eval": "claude-sonnet-5-6"}
    )
    mine, theirs = uuid.uuid4(), uuid.uuid4()
    db.rows[(Project, mine)] = Project(id=mine, user_id=USER, name="m", prompt="p")
    db.rows[(Project, theirs)] = Project(id=theirs, user_id=OTHER, name="t", prompt="p")
    config = await load_project_config(db, mine)
    assert (config.provider, config.api_key, config.source) == ("anthropic", KEY, "user")
    assert config.model_for("design") == "claude-opus-5-6"
    assert config.model_for("default") == "claude-sonnet-5-6"
    assert (await load_project_config(db, theirs)).provider == "ollama"
    await save_user_settings(db, USER, provider="")
    assert (await load_project_config(db, mine)).source == "environment"


@pytest.mark.asyncio
async def test_a_provider_without_a_key_is_refused_and_removing_one_returns_to_the_server():
    db = FakeSession()
    with pytest.raises(LLMConfigError, match="needs an API key"):
        await save_user_settings(db, USER, provider="openai")
    db = FakeSession()
    await save_user_settings(db, USER, provider="openai", api_key=KEY)
    await delete_user_key(db, USER, "openai")
    row = db.rows[(UserLLMSettings, USER)]
    assert row.provider == "" and "openai" not in row.api_keys


@pytest.mark.asyncio
async def test_a_key_is_never_sent_to_another_address(monkeypatch):
    db = FakeSession()
    models = {"design": "local-model"}
    await save_user_settings(
        db,
        USER,
        provider="custom",
        base_url="http://localhost:1234/v1",
        api_key=KEY,
        models=models,
    )
    row = db.rows[(UserLLMSettings, USER)]
    assert build_user_config(USER, row).api_key == KEY
    # The operator's key does not follow the user's address either.
    monkeypatch.setattr(settings, "llm_custom_api_key", SecretStr("operator-key-1234"))
    await save_user_settings(
        db, USER, provider="custom", base_url="https://other.example/v1", models=models
    )
    moved = build_user_config(USER, row)
    assert moved.base_url == "https://other.example/v1" and moved.api_key == ""


@pytest.mark.asyncio
async def test_production_refuses_a_users_own_address(monkeypatch):
    monkeypatch.setattr(settings, "environment", "production")
    with pytest.raises(LLMConfigError, match="set by the operator"):
        await save_user_settings(
            FakeSession(), USER, provider="custom", base_url="https://internal.example/v1"
        )


# ── The router ───────────────────────────────────────────────────────────────


@pytest.fixture
def client():
    from routers import llm

    db = FakeSession()
    app = FastAPI()
    app.include_router(llm.router, prefix="/api/llm")
    app.dependency_overrides[get_db] = lambda: db
    app.dependency_overrides[get_current_user] = lambda: CurrentUser(str(USER), {})
    return TestClient(app)


def test_the_api_saves_a_key_and_never_returns_it(client):
    before = client.get("/api/llm/settings").json()
    assert before["active_provider"] == "ollama" and before["source"] == "environment"
    saved = client.put("/api/llm/settings", json={"provider": "anthropic", "api_key": KEY})
    assert saved.status_code == 200, saved.text
    body = client.get("/api/llm/settings")
    assert KEY not in saved.text and KEY not in body.text
    info = next(p for p in body.json()["providers"] if p["id"] == "anthropic")
    assert info["key_source"] == "own" and info["key_last4"] == KEY[-4:]
    assert body.json()["active_provider"] == "anthropic" and body.json()["ready"] is True
    gone = client.delete("/api/llm/keys/anthropic").json()
    assert gone["active_provider"] == "ollama"


def test_a_rejected_key_is_not_echoed(client):
    answer = client.put("/api/llm/settings", json={"provider": "openai", "api_key": "x y z secret"})
    assert answer.status_code == 422 and "x y z" not in answer.text
    too_long = client.put("/api/llm/settings", json={"provider": "openai", "api_key": "s" * 500})
    assert too_long.status_code == 422 and "sssss" not in too_long.text
    incomplete = client.put("/api/llm/settings", json={"api_key": KEY})
    assert incomplete.status_code == 422 and KEY not in incomplete.text


# ── The pipeline ─────────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_unreadable_settings_never_move_a_run_to_the_cloud(monkeypatch, caplog):
    class Broken:
        async def __aenter__(self):
            raise OperationalError("select", {}, Exception("database is down"))

        async def __aexit__(self, *_):
            return None

    project = str(uuid.uuid4())
    with caplog.at_level(logging.WARNING):
        assert await pipeline_runtime._owner_llm_config(project, Broken) is None
    monkeypatch.setattr(settings, "llm_provider", "openai")
    with pytest.raises(OperationalError):
        await pipeline_runtime._owner_llm_config(project, Broken)


def test_seconds_are_not_read_as_battery_cells():
    assert _stated_battery_cells("hover for 20 s at 10 m") is None
    assert _stated_battery_cells("hover 15s then land") is None
    assert _stated_battery_cells("a 6S quadcopter") == 6
    assert _stated_battery_cells("use a 4s battery") == 4


def test_a_payload_limit_is_not_read_as_the_aircrafts_mass():
    assert _stated_max_weight_g("a drone under 800g") == 800
    assert _stated_max_weight_g("carry a payload under 500 g") is None


@pytest.fixture
def design_agent(monkeypatch):
    monkeypatch.setattr(DesignAgent, "_build_embeddings", staticmethod(lambda: None))
    return DesignAgent()


@pytest.mark.parametrize(
    "prompt",
    [
        "a drone for aerial photography",
        "a hexacopter for cargo delivery",
        "an octocopter for industrial inspection",
        "a tricopter",
        "a racing drone",
        "a quadcopter for mapping",
    ],
)
def test_the_baseline_is_a_buildable_layout(design_agent, prompt):
    """The octocopter baseline had 15-inch propellers on motors 268 mm apart."""
    design = design_agent._rule_based_design(prompt)
    violations = design_agent._design_violations(
        prompt, design, design_agent.calculator.estimate(design)
    )
    assert not [v for v in violations if v.startswith(("Propellers", "Battery", "Motor"))]


def test_overlapping_propellers_and_impossible_batteries_are_named(design_agent):
    design = design_agent._rule_based_design("a quadcopter")
    design.frame.arm_length_mm = 80.0
    design.battery.weight_g = 100.0
    text = " | ".join(
        design_agent._design_violations(
            "a quadcopter", design, design_agent.calculator.estimate(design)
        )
    )
    assert "Propellers overlap" in text and "Wh/kg" in text


@pytest.mark.parametrize(
    ("motor", "propeller", "cells", "fits"),
    [
        ("2205-2300KV", "5045", 4, True),
        ("2814-900KV", "1045", 4, True),
        ("4114-320KV", "1555", 6, True),
        # What a local model designed for a 300 g roof-inspection payload.
        ("SSHH-2205-2300KV", "1045-10x4.5", 4, False),
    ],
)
def test_a_motor_too_fast_for_its_propeller_is_named(design_agent, motor, propeller, cells, fits):
    design = design_agent._rule_based_design("a quadcopter")
    design.frame.arm_length_mm = 400.0
    design.battery.cells, design.battery.weight_g = cells, 900.0
    for unit in design.propulsion:
        unit.motor, unit.propeller = motor, propeller
    violations = design_agent._design_violations(
        "a quadcopter", design, design_agent.calculator.estimate(design)
    )
    assert any(v.startswith("Motor and propeller") for v in violations) is not fits


@pytest.mark.asyncio
async def test_a_cloud_model_is_told_what_its_design_missed(monkeypatch):
    monkeypatch.setattr(DesignAgent, "_build_embeddings", staticmethod(lambda: None))
    agent = DesignAgent()

    def design(topology):
        return json.dumps(
            {
                "topology": topology,
                "frame": {
                    "type": "X",
                    "arm_length_mm": 250,
                    "center_body": {"length": 180, "width": 120, "height": 45},
                },
                "propulsion": [
                    {"motor": "2806-1300KV", "propeller": "7040", "position": "front_left"}
                ],
                "battery": {"type": "LiPo", "cells": 4, "capacity_mah": 5000, "weight_g": 480},
                "payload": {"max_weight_g": 200, "mount_type": "bottom"},
                "electronics": {"flight_controller": "PX4", "gps": True, "compass": True},
            }
        )

    prompts = []

    def handler(request):
        prompts.append(json.loads(request.content)["messages"][0]["content"])
        text = design("quadcopter" if len(prompts) == 1 else "hexacopter")
        return httpx.Response(
            200, json={"stop_reason": "end_turn", "content": [{"type": "text", "text": text}]}
        )

    agent.llm_service = service(handler)
    with use_llm_config(config_for("anthropic")):
        result = await agent.run("a hexacopter for mapping")
    assert len(prompts) == 2 and "Topology mismatch" in prompts[1]
    assert result.design_tree.topology == "hexacopter"
    assert len(result.design_tree.propulsion) == 6
    assert result.generation_method == "llm_only"
    assert result.diagnostics["llm_model"] == "anthropic/claude-opus-5-6"
