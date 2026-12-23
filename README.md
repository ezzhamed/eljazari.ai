<p align="center">
  <img src="apps/web/public/eljazari-logo.png" alt="eljazari.ai logo" width="140" />
</p>

<h1 align="center">eljazari.ai</h1>

<p align="center">
  <strong>Describe a drone and its mission. Get a design, mission code, and a checked PX4 simulation flight.</strong>
</p>

<p align="center">
  <a href="https://github.com/ezzhamed/eljazari.ai/actions/workflows/ci.yml"><img src="https://github.com/ezzhamed/eljazari.ai/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-emerald.svg" alt="License: MIT"></a>
  <a href="https://python.org/"><img src="https://img.shields.io/badge/Python-3.11%E2%80%933.13-3776AB?logo=python&logoColor=white" alt="Python 3.11–3.13"></a>
  <a href="https://nodejs.org/"><img src="https://img.shields.io/badge/Node-22.13%2B-339933?logo=node.js&logoColor=white" alt="Node 22.13+"></a>
  <a href="#status"><img src="https://img.shields.io/badge/status-research-blue.svg" alt="Status: research"></a>
</p>

<p align="center"><a href="docs/SETUP.md">Setup guide</a> · <a href="#first-run">First run</a> · <a href="#documentation">Documentation</a></p>

<p align="center">
  <img src="docs/media/demo.gif" alt="A request for a roof-inspection quadcopter goes through design review, mission-code review and a PX4 SITL flight of a 20 m square, which the acceptance gate accepts" width="900" />
  <br />
  <sub>A run on the development machine with local models and PX4 SITL. Waits are sped up and labelled, and still moments are cut. <a href="docs/media/demo.mp4">Full-quality video (MP4)</a> · <a href="#about-the-video">About the video</a></sub>
</p>

---

eljazari.ai is an open-source workflow that turns a request such as *"a quadcopter carrying a 300 g sensor, fly a 20 m square at 15 m"*, in English or Arabic, into:

1. a design, and a bill of materials from the component catalogue;
2. a flight model of **that** aircraft;
3. PX4/MAVSDK mission code, checked by a safety layer and approved by you;
4. a flight in PX4 SITL + Gazebo, accepted only if it flew the mission;
5. a report that says what was and was not validated.

**Scope:** "tested" means software-in-the-loop simulation with a flight model estimated from manufacturer data. It is not calibration, hardware testing or airworthiness.

## One window, from request to report

| Design in the CAD Explorer | Mission code, before you approve it |
|---|---|
| <img src="docs/media/design.jpg" alt="The generated quadcopter drawn to scale beside the conversation, with the design waiting for approval" /> | <img src="docs/media/mission-code.jpg" alt="mission.py open for review, with Approve and Request changes" /> |
| **The flight, replayed from its telemetry** | **The gate's verdict and the report** |
| <img src="docs/media/flight.jpg" alt="Replay of the 20 m square flown in PX4 SITL" /> | <img src="docs/media/report.jpg" alt="The report of an accepted flight, with a score of 94 out of 100" /> |

## What you can ask for

Requests flown or refused with version 2.0 on 2026-12-23, with local models and real PX4/Gazebo SITL. This checks that the process works; it is not a success rate ([all nine requests](docs/BENCHMARK.md#status-in-200)).

| Request | Result |
|---|---|
| Quadcopter, 300 g, 20 m square at 15 m | Accepted: largest path error 0.52 m |
| Hexacopter, 1 kg, 40 m east at 20 m, hover 10 s there | Accepted: came within 0.11 m, held 11.5 s |
| Octocopter, 2 kg, hover at 10 m (in Arabic) | Accepted: held 10.9 s, within 0.08 m of home |
| Quadcopter, 2 kg, hover for 5 hours | Refused: the best of 3,792 part combinations hovers for 4 min |
| Fixed-wing survey plane | Refused: only flat X quad-, hexa- and octocopters are supported |

## What works today

| | Capability | Evidence |
|---|---|---|
| **Works** | Component selection that refuses infeasible sets (payload, endurance, voltage, fit) | [Propulsion](docs/PROPULSION_EVIDENCE.md) |
| **Works** | A flight model of the generated aircraft, built from published motor tests; the simulator attests the aircraft it spawned | [Flight model](docs/FLIGHT_MODEL_SITL.md) |
| **Works** | Mission code runs only if identical to the approved version, in a sandbox with no network, secrets or host files | [Sandbox](docs/MISSION_SANDBOX.md) |
| **Works** | A deterministic gate accepts a flight only if it matched its mission: path within 1 m, altitude RMSE ≤ 0.5 m, hold time, landing point, disarmed after landing, battery never below 30%, no stale telemetry stream | [Acceptance](docs/SIMULATION_ACCEPTANCE.md) |
| **Works** | Ten injected faults (battery, GPS, geofence, link, PX4 killed, motor out, stale attitude, no disarm, low reserve) all end in a rejection with the expected reason | [Faults](docs/SIMULATION_ACCEPTANCE.md#faults-injected-in-sitl) |
| **Works** | Language models from Ollama, or by API key from Anthropic, OpenAI, Google Gemini, OpenRouter or an OpenAI-compatible server | [Setup](docs/SETUP.md#language-models) |
| **Works** | Durable checkpoints, one run per project across workers, one simulator per host | [Checkpoints](docs/DURABLE_CHECKPOINTS.md) · [Workers](docs/MULTIWORKER.md) |
| **Measured before 2.0** | Benchmark on real SITL, two runs of 48 with the same scores: supported 20/21, impossible 15/15, unsupported 6/6, and no wrong acceptance | [Benchmark](docs/BENCHMARK.md) |
| Experimental | Docker simulation runtime; calibration tools (no hardware result yet) | [Flight model](docs/FLIGHT_MODEL_SITL.md) · [Calibration](docs/CALIBRATION.md) |
| Not yet | Independent bench data, calibrated dynamics, HIL, flight on real hardware | |

Two limits to know first:

- **Flights need the manufacturer data.** A clean clone without the optional local import cannot produce an accepted flight.
- **The small local model rarely designs the aircraft that flies.** Its proposals often fail the design checks, and a deterministic baseline replaces them; the app says so and gives the reason. It can also miss a change you ask for in review, so read the new version before you approve it.

## How it works

```mermaid
flowchart LR
    P([Prompt]) --> D[Design<br/>AircraftVerse RAG]
    D -.->|your review| C[Components<br/>+ flight model]
    C --> K[Mission code<br/>MAVSDK]
    K --> S[Safety layer]
    S -.->|your review| F[SITL flight<br/>in a sandbox]
    F --> G{Acceptance<br/>gate}
    G -->|fixable failure| K
    G --> R[(Report · BOM · URDF)]
```

LLM agents write the design and the code; a LangGraph orchestrator runs the stages and pauses for your approval after the design and after the code. Acceptance is decided by deterministic checks, not by an LLM. Details: [Architecture](docs/architecture.md).

## Quick start

Needs Python 3.11–3.13, Node 22.13+ (or Node 24), npm 10+, Docker, and [Ollama](https://ollama.com/) or an API key for a [model provider](docs/SETUP.md#language-models). With Ollama, expect about 13 GB of downloads ([what and why](docs/SETUP.md#downloads)). Flights also need PX4 and Gazebo, in WSL or Linux ([steps](docs/SETUP.md#px4-and-gazebo)) or in the Docker simulation image.

| Host | Design, code and web app | Run generated mission code | PX4 SITL flight |
|---|---|---|---|
| Linux (Ubuntu 24.04) | Yes | Yes, in the [sandbox](docs/MISSION_SANDBOX.md) (needs unprivileged user namespaces) | Yes: native PX4 or the Docker simulation image |
| Windows 11 | Yes | Yes, inside WSL2 | Yes, in WSL2 |
| macOS | Yes | No: the sandbox needs Linux, so generated code is refused | Untested; the Docker simulation image expects Linux host networking |

The three Ollama models take about 10 GB on disk and run on CPU; a GPU only makes them faster. The development machine's run times are in the [setup guide](docs/SETUP.md#timings).

```bash
git clone https://github.com/ezzhamed/eljazari.ai.git && cd eljazari.ai
cp .env.example .env
docker compose -f infrastructure/docker-compose.dev.yml up -d postgres redis
```

Run `ollama serve` in a separate terminal and leave it running. From the repository root:

```bash
# Backend
cd apps/api
python -m venv .venv && source .venv/bin/activate     # Windows: .venv\Scripts\activate
pip install -r requirements.txt
python -m scripts.bootstrap_components       # optional; without it no flight can be accepted (see below)
python -m scripts.prepare_assets --all        # models, embedder, index (asks first)
alembic upgrade head
uvicorn main:socket_app --port 8000
```

```bash
# Frontend — in a new terminal, from the repository root
npm ci --legacy-peer-deps
npm run dev -w @eljazari/web                          # http://localhost:3000
```

`bootstrap_components` downloads the manufacturer's published motor tests and builds a local catalogue under `.local/components`, which Git ignores. It needs internet access to the manufacturer's site, and the data is not redistributed with this repository ([why](docs/LOCAL_COMPONENT_DATA.md)). Without it, design and code generation still work, but the acceptance gate refuses every flight because no motor has measured thrust data.

The [setup guide](docs/SETUP.md) covers each step, the CLI, configuration, ground control, production and troubleshooting.

## First run

1. Open <http://localhost:3000>, pick a template (for example *Camera hover*) or describe your own mission, and send it. The model button in the message box chooses the provider.
2. The run pauses after the design. Check the aircraft, its weight and its components, then approve it or type what to change.
3. It pauses again after the mission code and the safety review. Approve the code; only this exact code can fly. A change request makes a new version, which waits for its own approval.
4. The simulation flies the generated aircraft in PX4 SITL. The **Flight** tab shows the flight path, and the run ends with the gate's verdict and the **Report** tab.

A first run takes about 5–9 minutes on the development machine, most of it in the language models.

With local models, leave about 6 GB of memory free for the 7B mission model. Without it, the step fails or times out and a deterministic mission is used instead.

If PX4 and Gazebo are not installed, the run stops at the simulation with demo telemetry (`simulated_fallback`), and the gate always rejects that. That is expected, not a fault: install the simulator ([steps](docs/SETUP.md#px4-and-gazebo)) and check it with `python scripts/doctor.py` from `apps/api`.

To run without the web stack:

```bash
python cli.py --prompt "A small quadcopter carrying a 150 g camera. Take off, hover at 10 m for 20 seconds, then land." --auto-approve
```

### About the video

The request is *"A quadcopter for roof inspection carrying a 300 g sensor. Fly a 20 m square at 15 m altitude, then return and land."* It was recorded on 2026-12-23 on a laptop with 16 GB of memory and no dedicated GPU.

- **Design:** `gemma3:4b` proposed 10-inch propellers whose tips would reach 299 m/s, over the limit of 272. The design checks refused them, and the baseline design was used.
- **Mission code:** `qwen2.5-coder:7b` planned it on the second attempt. The first ran out of memory; it and the change request that started the second are cut.
- **Flight:** 1.6 minutes in PX4 SITL, accepted by the gate, score 94 of 100.

## Documentation

| Topic | Documents |
|---|---|
| Use and operate | [Setup guide](docs/SETUP.md) · [WSL setup](docs/WSL_API_SETUP.md) · [Troubleshooting](docs/troubleshooting.md) · [Clean-clone reproduction](docs/REPRODUCTION.md) |
| How it is built | [Architecture and API](docs/architecture.md) · [Research foundation](docs/research.md) · [Dataset](data/aircraftverse/README.md) |
| Evidence and limits | [Flight model](docs/FLIGHT_MODEL_SITL.md) · [Acceptance gate](docs/SIMULATION_ACCEPTANCE.md) · [Mission sandbox](docs/MISSION_SANDBOX.md) · [Propulsion data](docs/PROPULSION_EVIDENCE.md) · [Benchmark](docs/BENCHMARK.md) · [Calibration](docs/CALIBRATION.md) |
| Project | [Development history](docs/history/README.md) · [Phase map](docs/phases.md) · [Release gate](docs/RELEASE_GATE.md) · [Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) |

## Status

**Research software** (`2.0.0`). Interfaces, data formats and the API can change between releases without notice. See the [changelog](CHANGELOG.md).

This is a reference implementation, not a drone-engineering product. It does not replace eCalc, CAD, Mission Planner or hardware-in-the-loop testing for an aircraft you would fly. Known limitations are listed in the [setup guide](docs/SETUP.md#known-limitations).

## Contributing and security

Contributions are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md) and the [Code of Conduct](CODE_OF_CONDUCT.md). Report vulnerabilities privately as described in [SECURITY.md](SECURITY.md). Note that `POST /api/auth/token` is a development helper, not authentication.

## License and citation

Code: [MIT](LICENSE). The bundled AircraftVerse design data is **CC-BY-4.0**, not MIT ([details](data/aircraftverse/DATASET_LICENSE.md)). T-MOTOR extracts and derived propulsion tables are **not included** in the public distribution. Import them locally for flight checks using the [component-data guide](docs/LOCAL_COMPONENT_DATA.md).

Cite this project with [CITATION.cff](CITATION.cff) (GitHub's **Cite this repository** button), or:

```bibtex
@software{hamed2026eljazari,
  author  = {Hamed, Ezzaldin},
  title   = {eljazari.ai: a multi-agent system for drone design, code generation and simulated flight test},
  year    = {2026},
  version = {2.0.0},
  url     = {https://github.com/ezzhamed/eljazari.ai},
  license = {MIT}
}
```

Cite the design corpus separately:

```bibtex
@inproceedings{aircraftverse2023,
  author    = {Cobb, Adam D. and Roy, Anirban and Elenius, Daniel and Heim, F. Michael and Swenson, Brian and Whittington, Sydney and Walker, James D. and Bapty, Theodore and Hite, Joseph and Ramani, Karthik and McComb, Christopher and Jha, Susmit},
  title     = {AircraftVerse: A Large-Scale Multimodal Dataset of Aerial Vehicle Designs},
  booktitle = {Advances in Neural Information Processing Systems (NeurIPS) Datasets and Benchmarks},
  year      = {2023},
  doi       = {10.5281/zenodo.6525446}
}
```

Named for [Ismail al-Jazari](https://en.wikipedia.org/wiki/Ismail_al-Jazari) (1136–1206), whose *Book of Knowledge of Ingenious Mechanical Devices* described machines precisely enough to be rebuilt from the text. Built on [PX4](https://px4.io/), [Gazebo](https://gazebosim.org/), [MAVSDK](https://mavsdk.mavlink.io/), [LangGraph](https://langchain-ai.github.io/langgraph/) and [AircraftVerse](https://zenodo.org/records/6525446).
