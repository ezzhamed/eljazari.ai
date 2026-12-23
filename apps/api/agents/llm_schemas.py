"""JSON schemas the design and code models must answer with.

Written for the strictest provider: every object closed, every property
required, no numeric ranges (several providers reject them). Ranges are checked
afterwards by the Pydantic models and the mission normaliser.

Before these, Ollama was asked for «an object» and a model could answer
``"arm_length_mm": null``; every such design was replaced by the rule-based one
(benchmark run 4, ar-hover-camera, 3 of 3).
"""

from __future__ import annotations

from typing import Any


def _object(**properties: dict[str, Any]) -> dict[str, Any]:
    return {
        "type": "object",
        "properties": properties,
        "required": list(properties),
        "additionalProperties": False,
    }


def _enum(*values: str) -> dict[str, Any]:
    return {"type": "string", "enum": list(values)}


def _number(description: str) -> dict[str, Any]:
    return {"type": "number", "description": description}


def _integer(description: str) -> dict[str, Any]:
    return {"type": "integer", "description": description}


def _string(description: str) -> dict[str, Any]:
    return {"type": "string", "description": description}


DESIGN_SCHEMA = _object(
    topology=_enum("quadcopter", "hexacopter", "octocopter", "tricopter", "bicopter", "fixed_wing"),
    frame=_object(
        type=_enum("X", "H", "Y", "V", "X8", "wing"),
        arm_length_mm=_number("centre to motor axis, millimetres"),
        center_body=_object(
            length=_number("millimetres"),
            width=_number("millimetres"),
            height=_number("millimetres"),
        ),
    ),
    propulsion={
        "type": "array",
        "description": "one entry when every motor is the same",
        "items": _object(
            motor=_string("stator size and KV, for example 2806-1300KV"),
            propeller=_string("four digits, diameter and pitch, for example 7040"),
            position=_string("for example front_left"),
        ),
    },
    battery=_object(
        type=_enum("LiPo", "Li-Ion", "LiFe"),
        cells=_integer("cells in series"),
        capacity_mah=_integer("milliampere-hours"),
        weight_g=_number("grams"),
    ),
    payload=_object(
        max_weight_g=_number("grams"), mount_type=_enum("bottom", "top", "front", "gimbal")
    ),
    electronics=_object(
        flight_controller=_enum("PX4", "Betaflight", "ArduPilot"),
        gps={"type": "boolean"},
        compass={"type": "boolean"},
    ),
)

MISSION_PLAN_SCHEMA = _object(
    mission_summary=_string("one sentence"),
    mission_type=_enum("square_patrol", "survey", "photo", "custom"),
    takeoff_altitude_m=_number("metres above home"),
    cruise_speed_ms=_number("metres per second"),
    hold_time_s=_number("seconds to hold at each waypoint, 0 for none"),
    return_to_home={"type": "boolean"},
    waypoints={
        "type": "array",
        "items": _object(
            name=_string("short name"),
            north_m=_number("metres north of the previous waypoint"),
            east_m=_number("metres east of the previous waypoint"),
            down_m=_number("metres down from the previous waypoint, usually 0"),
            action=_enum("fly", "capture", "return"),
        ),
    },
)
