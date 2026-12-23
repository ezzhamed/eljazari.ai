# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [2.0.0] — API-key model providers and a new workspace

Nine requests were taken from prompt to verdict with real PX4 SITL (`docs/BENCHMARK.md`). The full benchmark was not repeated, so its results in `docs/` come from earlier versions; `docs/RELEASE_GATE.md` requires the CI, security and SITL workflows on the exact commit before a tag.

### Added

- **Models by API key.** Every language-model call can use Anthropic, OpenAI, Google Gemini, OpenRouter or any OpenAI-compatible server, as well as Ollama. Set the provider for the server with `LLM_PROVIDER`, or choose provider, key and one model each for design, mission and analysis under **Models and API keys** in the app. Saved keys are encrypted, never returned by the API and never logged. A run uses its owner's choice. `docs/SETUP.md` has the details. Migration `0002_user_llm_settings`.
- **CAD Explorer.** The airframe is drawn to scale from the design: arm length, propeller diameter and pitch, battery, payload and gimbal. It has an exploded view, attitude sliders, poses, a parts list and export.
- Design checks that a language model's numbers must pass: propellers that do not overlap, a battery no lighter than a real pack of its capacity, a motor slow enough for its propeller (tip speed below Mach 0.8), thrust to weight of at least 1.5, a motor count that matches the airframe, and catalogue parts that fit. A design that fails goes back to a cloud model once with the reasons; otherwise the deterministic baseline is used.
- The acceptance gate checks that the vehicle came within 1 m of every commanded waypoint. A flight that stayed on the path but turned back early used to pass.

### Changed

- **New interface.** One window holds the conversation and a tabbed panel. The conversation reports what each stage produced, asks for approvals and takes change requests in the same box that starts a mission. The home page and the dashboard sidebar are gone; `/` opens the workspace.
- Local default models are unchanged. A newer 9B model did not design better in a small check on the development machine (`docs/BENCHMARK.md`).
- `next` 15.5.31, `transformers` 5.25.0, `filelock` 4.7.0 and patched transitive packages for published advisories.

### Added to the acceptance gate

- The acceptance gate checks three things its documentation listed as not enforced:
  - a landed vehicle must end disarmed. The mission runner recorded `armed=true` on every sample; it now records PX4's armed and landed state and keeps recording after touchdown until PX4 disarms;
  - the battery must never fall below the 30% reserve of flight rule RR001. PX4's simulated battery drains to 50% and holds there, so in SITL this catches a failed or drained battery, not the design's energy use;
  - every telemetry stream must be fresh when a sample is taken, not only position. The runner names any stream older than its limit (three delivery intervals, at least 1 s), and the gate rejects that record.
- Fault scenarios `stream`, `disarm` and `reserve` in `scripts/check_sitl_faults.py`, each of which must be rejected for its own reason.
- `sitl.yml` runs every fault scenario on the generated quadcopter and a motor failure on the hexacopter.
- Benchmark run 4 (`benchmarks/results/2026-10-26-v4`), suite v2 on the code above. It repeats run 3's scores: supported 20/21, impossible 15/15, unsupported 6/6. Its one supported failure is a mission the code model wrote at 24 m for a 12 m request, which the gate rejected; `docs/BENCHMARK.md` records why it was not retried.

### Fixed

- **Requesting changes was taken as an approval.** A design or mission turned down in review carried on as if approved, and the rejected mission code flew. It is now made again with the requested change and waits for a new approval.
- The flight path view was mirrored: east was drawn to the west.
- Propeller codes such as `5045` were drawn as 50 inches instead of 5.
- An octocopter's front motors were 0.57 arm lengths apart, so 15-inch propellers overlapped. It is now a regular octagon. **Octocopter flight models change**; the recorded octocopter flights used the old geometry.
- API validation errors showed as `[object Object]` in the app.
- A run that stopped early was shown as complete with every stage ticked, for example when no catalogue parts fit the design or the code never passed the safety check. It is now shown as failed, with the reason, and so is a run that dies on an internal error.
- Without a PX4 simulator, the run rewrote the mission code up to five times before giving up. It then asked the model to analyse the flight that never happened. It now stops, says that no simulator is available and makes neither set of model calls. The reason is kept with the project (migration `0003_report_without_a_flight`), the simulation stage is not ticked, and the report shows no safety or quality figures for it.
- The safety check reported an infinite loop for `while True` loops that do end with `return`, `raise` or `break`, and its line numbers did not match the code shown for review.
- When a model's design is not used, the design page says why.
- A run that was in progress when the API stopped stayed "Designing" for good. The next start marks it as failed. The reason a run failed is now kept, so it is still shown after a reload. The page keeps trying to reconnect, instead of giving up after ten attempts, and then reads the saved state, so it no longer waits for events it missed.
- A simulation image built from an earlier version flew with that version's mission runner, so its records lacked the armed and landed state. The current runner is now copied into each container.
- The monitor compared the flown distance with a straight line from take-off to landing. That line is almost zero for a flight that lands at home, so a perfect hover scored 0 for its path and was told to use shortest-path planning. It is now compared with the climb, the commanded waypoints, the return and the descent.
- The waypoint check could reject a correct flight. PX4 leaves `MISSION` mode on reaching the last waypoint, and only samples in that mode were read; a 20 m square was rejected for a closest pass of 1.04 m. Samples up to 0.3 s after the mode change now count.
- **A mission that left out part of the request could be accepted.** The gate now also measures the hover time and the destination from the telemetry, and a hover in place must stay in place (`docs/SIMULATION_ACCEPTANCE.md`):
  - «fly to a point 40 m east, hover there for 10 seconds» flew without the hover. The hover time was only used when the whole mission was a hover;
  - «hover at 10 m, then land», with no time, flew a 100 m square that the model had planned. It is now a 10 s hover;
  - «30 m north» was left to the model, and nothing checked where it went. A single named destination is now flown as stated.
- A hover time was read only in a few phrasings. «تحوم هناك 8 ثوانٍ» and «hover there 10 seconds» were dropped, so the flight had no hover and was accepted. Times without «for» or «لمدة», counts in words («عشر ثوانٍ», «ten seconds»), «لدقيقتين», and the verbs wait, loiter and hold are now read too.
- «fly 20 m to the south» was read as an altitude of 20 m.
- After a flight, the app shows the hover time computed from the catalogue parts that flew. The design's own estimate can be far off: an octocopter with a 2 kg camera was shown as 30 min and its parts give 10.5 min.
- The simulation's time limit came from the first number of seconds or minutes in the request, so «hover for 10 seconds» gave a 40 m flight 70 s in all and the record ended before PX4 disarmed. It now also allows for the climb, route, holds and landing of the mission that is flown.
- A propeller written as `9450x5.0` or `950` was read as 9,450 or 950 inches.
- The development Celery worker had no `API_SECRET_KEY` and could not start.
- Index `ix_monitor_reports_analysis_type` was declared by the model but never created (migration `0003_report_without_a_flight`).
- A clean manufacturer-data import now gives each motor its documented default curve. With no earlier declaration to keep, the importer fell back to the highest-voltage test by part number and declared the MN3508 KV380 with the 15*5 propeller instead of 13*4.4, so a fresh clone (and CI) failed `test_bundled_declaration_matches_only_its_own_test_condition`.
- `orjson` is no longer installed. PYSEC-2026-4403 to 4406 (two heap overflows, a use after free and a key collision) have no fixed release. `langsmith` 0.16.12 and `langgraph-checkpoint-postgres` 3.3.0 use `meteorjson`, a maintained fork, instead.
- `reportlab`, and `pillow` with it, is no longer installed. Pillow 13.0.0 has GHSA-rr9w-vmjp-9cg9 and no fixed release. The report PDF is plain text and is written by `utils/text_pdf.py`.
- `source-map-js` 1.2.2 in the lockfile (GHSA-68fv-2mgg-jv7q, high), which failed the production npm audit.

## [0.1.0-alpha.1] — first public release

The first public, experimental release. Results are software-in-the-loop simulation only; see the README's scope.

### Release preparation

- English documentation and interface text, with multilingual engineering fixtures retained.
- Updated frontend dependencies and Node 22 container builds using the workspace lockfile.
- Embedded SQLite/NumPy retrieval, PyJWT authentication, and patched checkpoint storage dependencies; blocking dependency audits.
- Stable map home across long flights, valid zero-coordinate handling, and container-compatible project paths.
- Private local import of manufacturer data and a clean source exporter with a checksum manifest.
- Version numbering restarts at `0.1.0-alpha.1`; the entries below record development before the public release.
- Vulnerabilities and conduct reports go through GitHub private reporting; the staging deploy runs only when enabled.

### Fixed

- The simulation record of a pipeline run is saved again. The graph ran on a worker thread with its own event loop but saved the record through the API loop's connection pool, which failed with "attached to a different loop"; the evaluation and report of that attempt were then not stored either. Graph nodes now use the run's own session factory.
- The Overview and Simulation pages no longer show "Rejected" between the end of a flight and the gate's evaluation.
- After a page reload the dashboard pages say the run is loading while it is restored, instead of "No design yet".

## Development history before the public release

These milestones were numbered 1.0.0 and 1.1.0 in the private development repository. They were never published as releases.

### Internal milestone 1.1.0 — 2026-05-12

#### Added — Phase 8: Real MAVSDK Code Generation
- **`apps/api/utils/coordinates.py`** — pure NED↔LLA conversions (spherical + WGS84 ellipsoid), haversine distance, polar-singularity guard. No external dependencies so it can run inside generated mission code on Pixhawk-embedded targets.
- **`apps/api/pipelines/mission_builder.py`** — `Waypoint` (NED + altitude + speed + camera/gimbal/loiter knobs), `MissionPlanSpec`, `MissionItemPayload` (1:1 mirror of `mavsdk.mission.MissionItem`), `build_mission_items()`, `render_mission_items_python()`.
- **`apps/api/pipelines/mavsdk_templates.py`** — `render_real_mavsdk_mission()` produces a complete runnable Python file: imports mavsdk, reads `DRONEPROMPT_MAVSDK_ADDRESS` from env, waits for connection + `is_global_position_ok`, runs preflight (gyro/accel/GPS≥3D≥8sats/battery≥50%), optionally uploads a circular geofence, arms, takes off, uploads + starts the mission, tracks `mission_progress`, RTLs, waits for `LandedState.ON_GROUND`.
- GSCE prompt templates (`code_generator.py`) rewritten — Layer 2 (Skill APIs) and Layer 4 (Examples) now teach the LLM real MAVSDK with an explicit "NOT ALLOWED" list of legacy skill-API names.
- SafetyLayer `APPROVED_FUNCTIONS` extended with every real MAVSDK plugin method plus stdlib helpers the template needs.

#### Added — Phase 9: High-Fidelity SITL Environment
- **`apps/api/services/sitl_environment.py`** — `SITLEnvironmentSpec` covering wind (N/E + gust + Dryden turbulence), GPS (jitter / multipath / sat count), compass interference, baro drift, telemetry rate, RC signal-loss schedule.
- 9 pre-built scenarios: `calm_indoor`, `ideal_outdoor`, `light_breeze`, `windy_outdoor`, `storm`, `gps_denied`, `gps_multipath_urban`, `magnetic_interference`, `hot_day_thermal_battery`.
- PX4 parameter mapping: emits `param set` commands for `EKF2_GPS_CTRL`, `EKF2_REQ_NSATS`, `EKF2_MAG_NOISE`, `EKF2_BARO_NOISE`, `COM_ARM_WO_GPS`, `SDLOG_PROFILE` (canonical PX4 v1.16 names).
- Gazebo commands: emits `gz topic -t /wind -m gz.msgs.Wind …` commands the orchestrator pipes into the live world.

#### Added — Phase 10: PID Auto-Tune Agent
- **`apps/api/agents/pid_tune_agent.py`** — `PIDGains` (with `MC_*_RATE_*` PX4 prefix mapping), `diagnose_axis()` three-tier classifier (oscillation / lag / saturation), adjusters (`adjust_for_oscillation` reduces P by 15% + raises D by 20%, `adjust_for_lag` raises P by 10%, `adjust_for_saturation` reduces all three terms by 15%), envelope clamping.
- Ziegler-Nichols seed: `fit_step_response()` fits a FOPDT model, `ziegler_nichols_seed()` emits initial P/I/D using classic open-loop rules.
- `PIDTuneAgent.tune()` — runs roll/pitch diagnosis, overrides with vehicle-wide pullback when motor saturation ≥ 95%.
- `render_param_script()` — produces a runnable PX4 `param set` script with one comment line per update.

#### Added — Phase 11: Production-Grade Evaluator
- **`apps/api/pipelines/flight_quality_solver.py`** — pure-Python solver (no numpy/scipy) producing `FlightQualityMetrics`: cross-track error (mean + max), position/altitude RMSE, heading RMSE, roll/pitch oscillation freq + power (naive DFT), attitude RMS, motor saturation peak/mean, hover drift, RTH closure error, tracking/stability/overall grades A-F.
- `MonitorAgent` integration — new `compute_flight_quality_metrics` tool in `_TOOL_DISPATCH` that aggregates across iterations (best tracking, worst stability, worst saturation, worst RTH).
- `MissionMetrics` extended with all Phase 11 fields; `_compute_score` blends in `flight_quality_score` with a renormalised weight, falling back to the legacy `path_efficiency` when Phase 11 metrics weren't computed.

#### Added — Phase 13: Failure Injection Harness
- **`apps/api/services/failure_injector.py`** — 7 `FailureScenario` cases (GPS jam, battery cell open, low-battery RTL, RC signal loss, motor failure, compass offset, ESC overheat), each with **MTTD / MTTSS budgets**.
- 3 synthetic telemetry stream generators (`make_battery_drain_stream`, `make_gps_loss_stream`, `make_connection_loss_stream`) — pure functions, no SITL needed.
- 3 reference protocol probes mirroring IP001-IP004: `battery_monitor_probe`, `connection_watchdog_probe`, `gps_loss_probe`.
- Battery stream design: linear drain crosses the trigger threshold exactly at `inject_at_t_s`, so MTTD measures the protocol latency from the fault crossing.

#### Added — Phase 14: Field-Ready Engineering Deliverables
- **`apps/api/pipelines/engineering_deliverables.py`** — `DeliverableBundle` Pydantic input model + 6 renderers:
  - `render_bom_csv` (RFC-4180 with totals row)
  - `render_bom_markdown` (GFM table)
  - `render_assembly_guide` (8-step canonical multicopter build order, propellers LAST)
  - `render_preflight_checklist` (4 sections, paper-usable `- [ ]` checkboxes)
  - `render_maintenance_schedule` (per flight / 10 h / 50 h / 200 h-annual)
  - `render_engineering_report` (top-level verdict + artefact paths)
- `render_all_deliverables()` returns `{filename: contents}` for all 6 files.

#### Added — Tests (+143 regression tests)
- `tests/test_mavsdk_codegen.py` — **26 new tests**: coordinate round-trip, pole-singularity guard, spherical vs WGS84 agreement, mission builder, "no skill-API leak" template guard, every required real MAVSDK call present.
- `tests/test_flight_quality.py` — **23 new tests**: PathSegment cross-track, peak-frequency DFT, perfect tracking grades A, drift > 5 m drops grade, oscillation/saturation warnings, MonitorAgent dispatch + score blending, regression for the May-2026 e2e drift case.
- `tests/test_failure_injector.py` — **19 new tests**: catalog completeness, MTTD ≤ MTTSS invariants, stream shapes, per-probe behaviour, full-scenario passes (low_battery / cell_open / radio_signal / gps_jam), failure paths.
- `tests/test_sitl_environment.py` — **28 new tests**: validation, wind/GPS classification, 9 scenarios retrievable, PX4 param mapping, Gazebo command rendering.
- `tests/test_pid_tune.py` — **22 new tests**: diagnosis, adjusters, FOPDT step-response fit, Z-N seed, agent end-to-end, Phase 11 integration.
- `tests/test_engineering_deliverables.py` — **25 new tests**: ComponentLine arithmetic, BOM (CSV + Markdown), assembly guide, preflight, maintenance, engineering report, all-in-one renderer.

#### Fixed
- Monitor report no longer claims "this report is not based on real SITL telemetry" after a successful `real_wsl_sitl` run. `ElJazariState` was missing `mission_started`, `mission_completed`, `telemetry_source`, etc., so LangGraph silently dropped them when `run_simulation` returned its partial dict. Added the missing channels to `graph/state.py`.
- `/api/projects/{id}/simulate/results` returned an empty list after orchestrator-driven simulations because only the manual `/simulate/start` router persisted Simulation rows. Added `_persist_simulation_record()` to `graph/nodes.py`, called from `run_simulation` as best-effort persistence (a DB error never aborts the pipeline).
- `resolve_sitl_runtime()` reported `is_real=true` for `mode=docker` without verifying that any PX4 SITL container was actually running. Added `_probe_docker_sitl_container()` that runs `docker ps` against configurable filters; falls back to mock with explicit diagnostics when nothing is found. `DRONEPROMPT_SKIP_DOCKER_PROBE=1` bypasses for users managing container lifecycle externally.

#### Test suite
- Backend: **717 passed / 0 failed** (was 540 → +143 new regression tests, +4 fixes in pre-existing tests)
- Frontend: `npm run lint`, `npx tsc --noEmit`, and `npm run build` continue to pass.

### Internal milestone 1.0.0 — 2026-05-09

#### Added
- **5 AI Agents + LangGraph Orchestrator**: Design, Code (GSCE), Safety, Test (Closed-Loop), Monitor (ReActEval)
- **Safe-LLM Supervision Layer**: 3-pillar safety (AST + Reachability + RAG Compliance) with code injection
- **Next.js 14 Dashboard**: 7 pages — Landing, Overview, Design, Code, Simulate, Monitor, WebGCS
- **Interactive 3D Viewer**: React Three Fiber with DroneViewer, FlightPathViewer, TelemetryOverlay, URDF loader
- **WebGCS Ground Control Station**: Leaflet map, SVG instruments, PID tuning, mission controls, event log
- **Real-time Pipeline**: FastAPI + Socket.io WebSocket layer with 20+ REST endpoints
- **HITL (Human-in-the-Loop)**: Design and code approval gates with LangGraph `interrupt_before`
- **AircraftVerse RAG**: ChromaDB-powered design search over 27,714 UAV designs
- **JSON → URDF/SDF Pipeline**: Full conversion with physics validation
- **Telemetry Normalization**: `normalizeTelemetryPoint()` for crash-free UI rendering
- **Windows WSL SITL**: Real PX4/Gazebo simulation through WSL with MAVSDK telemetry bridge
- **Docker Production Stack**: 10 services (API, Web, PostgreSQL, Redis, Ollama, Celery, Flower, Prometheus, Grafana, Nginx)
- **Kubernetes Manifests**: 8 service directories with HPA and GPU scheduling
- **CI/CD**: GitHub Actions — lint, test, build, Docker push (staging + production)
- **Monitoring**: Prometheus metrics scraping + Grafana dashboards + alerting rules
- **540+ Backend Tests**: 8 test suites covering all agents and pipelines
- **English**: Prompt support with an LTR interface

#### Security
- JWT authentication with configurable expiry
- Rate limiting (SlowAPI)
- Security headers (CSP, HSTS, X-Frame-Options)
- CORS and Trusted Host middleware
- Docker: no-new-privileges, cap_drop ALL, read-only filesystems
