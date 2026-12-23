# eljazari.ai — Research Foundation


The architecture borrows ideas from the papers below. **The "Reported Metric"
column is the result claimed by each source paper — not a measurement of this
implementation.** This project adapts the *techniques*; it does not reproduce
or benchmark those numbers.

| Paper | Technique we adapted | Reported Metric (from the paper) |
|-------|----------------------|----------------------------------|
| AGENT (arxiv:2504.08981) | Design-from-text + RAG pattern | 12s eval vs 120s simulation |
| GSCE (arxiv:2502.12531) | 4-layer prompt framework (Guidelines/Skill APIs/Constraints/Examples) | 7.6% → **90.9%** success |
| Taking Flight (arxiv:2506.07509) | PX4+ROS2+Ollama local-model stack | 100% valid commands (local models) |
| Closed-Loop UAV (arxiv:2507.01930) | Semantic telemetry → LLM evaluation loop | 85% success, 98.5% completeness |
| Hitachi ReActEval (arxiv:2510.00259) | Head + Worker ReActEval monitoring | Scalable fleet management |
| AircraftVerse (NeurIPS 2023) | Design dataset schema | 27,714 UAV designs (processed subset bundled in `data/aircraftverse/designs.json`) |

## Recent related work (reviewed for 2.0.0, December 2026)

Read to place this project, not reproduced. Nothing here is a claim about eljazari.ai.

| Paper | What it covers | Relation to this project |
|-------|----------------|--------------------------|
| arxiv:2512.02002 | Corrective code generation for PX4; reports 86.7% success | Same loop of simulate, explain, regenerate. Here a deterministic gate, not an LLM, decides |
| arxiv:2601.15486 | DroneServer: drone control exposed to language models | A tool interface at run time; here code is fixed and approved before flight |
| arxiv:2609.01404 | DroneCATS | Related evaluation work |
| arxiv:2606.12142 | AerialClaw | Related agent framework |
| arxiv:2606.31073 | MultiUAV-Plat | Several vehicles; out of scope here |
| arxiv:2510.21739 | NeLV | Language to mission planning |

PX4 1.18.0 and MAVSDK-Python 4.7.0 are out. This release stays on PX4 1.17 and MAVSDK 3.10.1, which every recorded flight used: moving needs a full SITL run first.
