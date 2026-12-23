"""Deterministic requirement extraction from an Arabic or English mission prompt.

These values are the request's explicit numbers — payload, total mass, altitude,
endurance, hover time, path size and topology — and everything that must honour
the request reads them from here: the design agent's validation, the code agent,
the start-of-run feasibility gate and the acceptance gate. A number the parser
cannot bind is left unset (or listed in ``unresolved``); nothing is guessed.
"""

from __future__ import annotations

import math
import re
from dataclasses import dataclass, field


@dataclass(slots=True)
class MissionWaypointSegment:
    name: str
    north_m: float
    east_m: float
    down_m: float = 0.0
    action: str = "fly"
    hold_s: float = 0.0


@dataclass(slots=True)
class MissionSpec:
    original: str
    normalized: str
    language: str
    use_case: str = "general"
    topology: str | None = None
    altitude_m: float | None = None
    duration_min: float | None = None
    square_size_m: float | None = None
    hover_duration_s: float | None = None
    # The whole mission is a hover above the takeoff point.
    stationary: bool = False
    # «at each corner»: the hover above applies to every waypoint.
    hover_at_every_waypoint: bool = False
    # The one place the request names as a distance and a compass direction.
    destination_ne_m: tuple[float, float] | None = None
    payload_g: float | None = None
    max_total_mass_g: float | None = None
    camera_required: bool = False
    geofence_radius_m: float | None = None
    waypoints: list[MissionWaypointSegment] = field(default_factory=list)
    # Explicit quantities the parser saw but could not bind to one meaning.
    unresolved: list[str] = field(default_factory=list)

    @property
    def estimated_distance_m(self) -> float:
        return estimate_relative_path_distance(self.waypoints)

    def estimated_duration_s(self, cruise_speed_ms: float = 5.0) -> float:
        travel_s = 0.0
        if cruise_speed_ms > 0:
            travel_s = self.estimated_distance_m / cruise_speed_ms
        overhead_s = 20.0 + (len(self.waypoints) * 2.0)
        requested_s = (self.duration_min or 0.0) * 60.0
        return round(max(travel_s + overhead_s, requested_s), 1)


# Arabic-Indic and Persian digits, and the Arabic decimal separator.
_DIGITS = str.maketrans("٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹٫", "01234567890123456789.")
# Harakat, tanween and tatweel: «كيلوغراماً» and «كيلوغراما» are one word.
_ARABIC_MARKS = re.compile("[ً-ْـ]")
# Letter variants folded for matching only: أ إ آ ٱ → ا, ة → ه, ى → ي.
_FOLD = str.maketrans("أإآٱةى", "ااااهي")


def normalize_prompt(text: str) -> str:
    text = text.replace("×", "x").translate(_DIGITS)
    return " ".join(_ARABIC_MARKS.sub("", text).split())


def _matchable(text: str) -> str:
    return normalize_prompt(text).lower().translate(_FOLD)


_NUM = r"(?<![\w.+-])(\d+(?:\.\d+)?)"
_KG = (
    r"kilograms?(?![a-z])|kilos?(?![a-z])|kgs?(?![a-z])"
    r"|كيلو\s?(?:غرام|جرام)\w*|كيلوغ\w*|كغم?(?!\w)|كجم(?!\w)|كلغ(?!\w)|كيلو(?!\s?متر)(?!\w)"
)
_G = r"grams?(?![a-z])|gr(?![a-z])|g(?![a-z])|غرام\w*|جرام\w*|غم(?!\w)|جم(?!\w)|غ(?!\w)"
_KM = r"kilomet(?:er|re)s?(?![a-z])|km(?![a-z])|كيلومتر\w*|كم(?!\w)"
_M = r"met(?:er|re)s?(?![a-z])|m(?![a-z])|مترا|متر|امتار|م(?!\w)"
_MASS = re.compile(_NUM + r"\s*-?\s*(?:(?P<kg>" + _KG + r")|(?P<g>" + _G + r"))")
_LENGTH = r"\s*(?:(?P<km>" + _KM + r")|(?P<m>" + _M + r"))"

_PAYLOAD_SUBJECT = (
    r"payload|camera|sensor|lidar|gimbal|package|parcel|box|cargo|load|tank|sprayer|fpv"
    r"|kit|bottle|bag|حموله|كاميرا|حساس\w*|مستشعر\w*|طرد|صندوق|خزان|شحنه|حزمه|جهاز|عبوه"
)
_CARRY = (
    r"carry|carries|carrying|carried|lift|lifts|lifting|hold|holds|holding|deliver|delivers"
    r"|delivering|transport|transports|transporting|with"
    r"|تحمل|يحمل|بحموله|لحمل|تنقل|ينقل|ترفع|يرفع|مع"
)
_AIRCRAFT = (
    r"drone|quadcopter|hexacopter|octocopter|multicopter|multirotor|copter|aircraft|uav"
    r"|quad|airframe|vehicle|طائره|الطائره|درون|الدرون|مركبه"
)
_WEIGH = r"weigh|weighs|weighing|weight|mass|وزن|وزنها|وزنه|يزن|تزن|كتله|كتلتها"
_TOTAL = (
    r"total|all[- ]up|takeoff|take-off|overall|gross"
    r"|اجمالي|الاجمالي|الكلي|كلي|بالكامل"
)


def _words(pattern: str) -> re.Pattern[str]:
    return re.compile(r"(?<!\w)(?:" + pattern + r")(?!\w)")


_PAYLOAD_RE = _words(_PAYLOAD_SUBJECT)
_CARRY_RE = _words(_CARRY)
_AIRCRAFT_RE = _words(_AIRCRAFT)
_WEIGH_RE = _words(_WEIGH)
_TOTAL_RE = _words(_TOTAL)
_CLAUSE_END = re.compile(r"[.;!?؛\n]")


def _last(pattern: re.Pattern[str], text: str) -> int | None:
    found = None
    for match in pattern.finditer(text):
        found = match.start()
    return found


def _classify_mass(text: str, start: int, end: int) -> str:
    """'payload', 'total' or 'unknown' for the mass mentioned at text[start:end]."""
    after = text[end : end + 30].lstrip(" -")
    if _TOTAL_RE.match(after) or after.startswith("in total"):
        return "total"
    if _AIRCRAFT_RE.match(after):
        return "total"
    if _PAYLOAD_RE.match(after):
        return "payload"

    before = text[max(0, start - 60) : start]
    boundary = None
    for boundary in _CLAUSE_END.finditer(before):
        pass
    if boundary is not None:
        before = before[boundary.end() :]
    subject = _last(_PAYLOAD_RE, before)
    carry = _last(_CARRY_RE, before)
    payload = max((p for p in (subject, carry) if p is not None), default=None)
    total = _last(_TOTAL_RE, before)
    weigh = _last(_WEIGH_RE, before)
    if total is not None and (payload is None or total > payload):
        return "total"
    if weigh is not None:
        # «camera weighing 200 g» versus «a quadcopter weighing 250 g»: the
        # nearest noun before the verb says whose weight it is.
        head = before[:weigh]
        noun_payload = _last(_PAYLOAD_RE, head)
        noun_aircraft = _last(_AIRCRAFT_RE, head)
        if noun_payload is not None and (noun_aircraft is None or noun_payload > noun_aircraft):
            return "payload"
        if noun_aircraft is not None:
            return "total"
        return "payload" if payload is not None else "unknown"
    if payload is not None:
        return "payload"
    return "unknown"


def _masses(text: str) -> tuple[set[float], set[float], list[str]]:
    payload: set[float] = set()
    total: set[float] = set()
    unknown: list[str] = []
    for match in _MASS.finditer(text):
        value = float(match.group(1)) * (1000.0 if match.group("kg") else 1.0)
        if not math.isfinite(value):
            continue
        kind = _classify_mass(text, match.start(), match.end())
        if kind == "payload":
            payload.add(value)
        elif kind == "total":
            total.add(value)
        else:
            unknown.append(match.group(0))
    return payload, total, unknown


def extract_payload_g(text: str) -> float | None:
    """Read an explicit payload/camera mass; do not infer it from total mass.

    Ambiguous, conflicting declarations are left unspecified for review.
    """
    payload, _, _ = _masses(_matchable(text))
    return payload.pop() if len(payload) == 1 else None


def parse_mission_spec(prompt: str) -> MissionSpec:
    normalized = normalize_prompt(prompt)
    text = _matchable(prompt)
    language = "ar" if any("؀" <= c <= "ۿ" for c in prompt) else "en"

    spec = MissionSpec(
        original=prompt,
        normalized=normalized,
        language=language,
    )
    spec.topology = _extract_topology(text)
    spec.altitude_m = _extract_altitude_m(text)
    spec.duration_min = _extract_duration_min(text)

    payload, total, unknown = _masses(text)
    if len(payload) == 1:
        spec.payload_g = next(iter(payload))
    elif len(payload) > 1:
        spec.unresolved.append(
            "conflicting payload masses: " + ", ".join(f"{v:g} g" for v in sorted(payload))
        )
    if len(total) == 1:
        spec.max_total_mass_g = next(iter(total))
    elif len(total) > 1:
        spec.unresolved.append(
            "conflicting total masses: " + ", ".join(f"{v:g} g" for v in sorted(total))
        )
    spec.unresolved.extend(f"unclassified mass '{item}'" for item in unknown)

    spec.hover_duration_s = _extract_hover_s(text)
    spec.stationary = _is_stationary_hover(text, spec)
    spec.hover_at_every_waypoint = bool(
        re.search(
            r"\b(?:each|every)\s+(?:corner|waypoint|point|stop|vertex)|كل\s+(?:زاويه|ركن|نقطه|محطه)",
            text,
        )
    )
    spec.square_size_m = _extract_square_size_m(text)
    if spec.square_size_m is None:
        spec.destination_ne_m = _extract_destination(text)
    spec.camera_required = bool(
        re.search(r"camera|photography|photo|imaging|كاميرا|تصوير|صور", text)
    )
    spec.use_case = _detect_use_case(text, spec.camera_required)
    spec.geofence_radius_m = _compute_geofence_radius(spec.square_size_m)

    if spec.square_size_m:
        action = "capture" if spec.camera_required else "fly"
        spec.waypoints = build_square_relative_waypoints(spec.square_size_m, action=action)

    return spec


def build_square_relative_waypoints(
    size_m: float, action: str = "fly"
) -> list[MissionWaypointSegment]:
    side = max(float(size_m), 5.0)
    return [
        MissionWaypointSegment("leg_1", north_m=side, east_m=0.0, action=action),
        MissionWaypointSegment("leg_2", north_m=0.0, east_m=side, action=action),
        MissionWaypointSegment("leg_3", north_m=-side, east_m=0.0, action=action),
        MissionWaypointSegment("leg_4", north_m=0.0, east_m=-side, action=action),
    ]


def estimate_relative_path_distance(waypoints: list[MissionWaypointSegment]) -> float:
    return round(sum(math.hypot(wp.north_m, wp.east_m) for wp in waypoints), 1)


# Whole words only: the old substring test read «electric» as a tricopter and
# «orbit» as a bicopter.
_TOPOLOGIES = (
    (
        "fixed_wing",
        r"fixed[- ]?wing|airplane|plane|winged|delta wing|two wings?"
        r"|(?:ذات\s+)?(?:ال)?جناح\s+(?:ال)?ثابت|ثابته?\s+(?:ال)?جناح",
    ),
    (
        "octocopter",
        r"octocopters?|octo(?:rotor|copter)?|octa(?:copter|rotor)|8[- ]?(?:rotor|motor|prop)s?"
        r"|eight[- ](?:rotor|motor|prop)s?"
        r"|ثمانيه?\s+(?:ال)?(?:محركات|مراوح|دوارات)|(?:8|ثماني|ثمان)\s+(?:محركات|مراوح)|اوكتوكوبتر",
    ),
    (
        "hexacopter",
        r"hexacopters?|hexa(?:rotor|copter)?|6[- ]?(?:rotor|motor|prop)s?|six[- ](?:rotor|motor|prop)s?"
        r"|سداسيه?|(?:6|سته|ست)\s+(?:محركات|مراوح)|هيكساكوبتر|هكساكوبتر",
    ),
    (
        "tricopter",
        r"tricopters?|tri(?:rotor|copter)|3[- ]?(?:rotor|motor)s?|three[- ](?:rotor|motor)s?"
        r"|ثلاثيه?\s+(?:ال)?(?:محركات|مراوح|دوارات)|(?:3|ثلاث|ثلاثه)\s+(?:محركات|مراوح)",
    ),
    (
        "bicopter",
        r"bicopters?|bi(?:rotor|copter)|2[- ]?(?:rotor|motor)s?|two[- ](?:rotor|motor)s?"
        r"|ثنائيه?\s+(?:ال)?(?:محركات|مراوح)",
    ),
    (
        "quadcopter",
        r"quadcopters?|quad(?:rotor|copter)?s?|4[- ]?(?:rotor|motor|prop)s?"
        r"|four[- ](?:rotor|motor|prop)s?"
        r"|رباعيه?|(?:4|اربع|اربعه)\s+(?:محركات|مراوح)|كوادكوبتر|كواد",
    ),
)
_TOPOLOGY_RES = tuple((name, _words(pattern)) for name, pattern in _TOPOLOGIES)


def _extract_topology(text: str) -> str | None:
    for topology, pattern in _TOPOLOGY_RES:
        if pattern.search(text):
            return topology
    return None


def _length_m(match: re.Match[str]) -> float:
    return float(match.group(1)) * (1000.0 if match.group("km") else 1.0)


_NOT_ALTITUDE = (
    r"(?!\s*(?:to the |due |الي |باتجاه |نحو )?(?:ال)?"
    r"(?:north|south|east|west|away|from|radius|square|x\b|by\b|شمال|جنوب|شرق|غرب|مربع))"
)
_ALTITUDE_PATTERNS = tuple(
    re.compile(pattern)
    for pattern in (
        # «altitude of 20 m», «altitude 20»
        r"altitude\s*(?:of\s*)?" + _NUM + r"(?:" + _LENGTH + r")?",
        # «at 15 m altitude», «15 m high», «15 m agl»
        _NUM + _LENGTH + r"\s+(?:altitude|high|agl|above ground)",
        # «takes off to 12 m», «climb to 3000 m», «hover at 10 m», «fly at 12 m»
        r"(?:takeoff|takes?\s+off|climbs?|climbing|ascends?|ascending|rises?|reach(?:es)?|hover(?:s|ing)?"
        r"|fly(?:ing)?|flies|cruise|cruising)"
        r"(?:\s+(?:to|at|up to))?\s*(?:an?\s+altitude\s+of\s+)?" + _NUM + _LENGTH + _NOT_ALTITUDE,
        # «على ارتفاع 10 أمتار», «بارتفاع 15 متراً», «إلى ارتفاع 3000 متر»
        r"ارتفاع\s*(?:يبلغ\s*|قدره\s*|حوالي\s*)?" + _NUM + _LENGTH,
        # «تصعد إلى 3000 متر», «تحلق على 20 متر»
        r"(?:تصعد|يصعد|ترتفع|يرتفع|تحلق|يحلق|تحوم|يحوم|تطير|يطير)\s+(?:الى|حتى|على|عند)\s*"
        + _NUM
        + _LENGTH
        + _NOT_ALTITUDE,
    )
)


def _extract_altitude_m(text: str) -> float | None:
    for pattern in _ALTITUDE_PATTERNS:
        match = pattern.search(text)
        if match:
            if match.groupdict().get("m") is None and match.groupdict().get("km") is None:
                return float(match.group(1))  # «altitude 20» without a unit
            return _length_m(match)
    return None


_HOURS = r"hours?(?![a-z])|hrs?(?![a-z])|ساعات|ساعه"
_MINUTES = r"minutes?(?![a-z])|mins?(?![a-z])|دقيقه|دقائق"


def _extract_duration_min(text: str) -> float | None:
    """Requested flight time or endurance, in minutes. Hover dwell is separate."""
    match = re.search(_NUM + r"\s*(?:(?P<h>" + _HOURS + r")|(?P<min>" + _MINUTES + r"))", text)
    if match:
        return float(match.group(1)) * (60.0 if match.group("h") else 1.0)
    if re.search(r"ساعتين|ساعتان", text):
        return 120.0
    if re.search(r"دقيقتين|دقيقتان", text):
        return 2.0
    if re.search(r"(?:لمده|مده)\s+ساعه(?!\w)|\ban hour\b|\bone hour\b", text):
        return 60.0
    return None


_SECONDS = r"(?P<s>seconds?(?![a-z])|secs?(?![a-z])|s(?![a-z])|ثانيه|ثوان\w*|ثواني)"
_HOVER_UNITS = r"\s*(?:" + _SECONDS + r"|(?P<min>" + _MINUTES + r"))"


# Counts written as words, read only directly before a unit of time.
_COUNT_WORDS = {
    "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8, "nine": 9,
    "ten": 10, "fifteen": 15, "twenty": 20, "thirty": 30, "forty": 40, "sixty": 60,
    "ثلاث": 3, "ثلاثه": 3, "اربع": 4, "اربعه": 4, "خمس": 5, "خمسه": 5, "ست": 6, "سته": 6,
    "سبع": 7, "سبعه": 7, "ثمان": 8, "ثماني": 8, "ثمانيه": 8, "تسع": 9, "تسعه": 9,
    "عشر": 10, "عشره": 10, "خمس عشره": 15, "عشرين": 20, "عشرون": 20, "ثلاثين": 30,
    "ثلاثون": 30, "اربعين": 40, "اربعون": 40, "ستين": 60, "ستون": 60,
}  # fmt: skip
_COUNT_WORD = re.compile(
    r"(?<!\w)(ل?)(" + "|".join(sorted(_COUNT_WORDS, key=len, reverse=True)) + r")"
    r"(?=[ -](?:seconds?|secs?|minutes?|mins?|ثانيه|ثوان|دقيقه|دقائق))"
)
# «لدقيقتين», «for a minute», «لمدة دقيقة», «half a minute»
_TIME_PHRASES = (
    (re.compile(r"\bhalf a minute\b|نصف دقيقه"), "30 seconds"),
    (re.compile(r"(?<!\w)ل?ثانيت(?:ين|ان)(?!\w)"), "2 seconds"),
    (re.compile(r"(?<!\w)ل?دقيقت(?:ين|ان)(?!\w)"), "2 minutes"),
    (re.compile(r"\bfor (?:a|one) minute\b"), "for 1 minutes"),
    (re.compile(r"(?<!\w)(?:لمده دقيقه|لدقيقه)(?!\w)"), "لمده 1 minutes"),
)
_HOLD_VERB = (
    r"(?:\b(?:hover|loiter|wait|paus)(?:e|s|es|ing|ed)?\b"
    r"|تحوم|يحوم|الحوم|تحويم|[تي]نتظر|انتظار|[تي]توقف)"
)
# «stay airborne for 20 minutes» is an endurance, so these count only with seconds.
_STAY_VERB = r"(?:\b(?:hold|stay)(?:s|ing)?\b|[تي]بقي|البقاء)"
# The rest of the clause, up to the next step of the mission.
_CLAUSE = (
    r"(?:(?!\bthen\b|\b(?:and|before) (?:fly|mov|return|com)|(?<!\w)ثم(?!\w)|(?<!\w)و[تي](?:طير|عود))"
    r"(?:[^.;,،؛]|\.(?=\d))){0,60}?"
)
_FOR = r"(?:\bfor|لمده|مده|(?<!\w)ل)\s*(?:about |around |approximately |حوالي |نحو )?"
_THERE = r"(?:\s+(?:there|in place|هناك|فوقها|فوقه|في مكانها|في مكانه))?\s+"
_NOT_EVERY = r"(?<!every )(?<!each )(?<!كل )"
_HOVER_TIMES = tuple(
    re.compile(pattern)
    for pattern in (
        # «hover at 10 m for 20 seconds», «تحوم على ارتفاع 10 أمتار لمدة 20 ثانية»
        _HOLD_VERB + _CLAUSE + _FOR + _NUM + _HOVER_UNITS,
        # «hover there 2 minutes», «تحوم هناك 8 ثوانٍ»
        _HOLD_VERB + _THERE + _NUM + _HOVER_UNITS,
        # A number of seconds needs no «for»: it is never an endurance.
        r"(?:" + _HOLD_VERB + "|" + _STAY_VERB + ")" + _CLAUSE + _NOT_EVERY + _NUM
        + r"[ -]?" + _SECONDS,
        # «a 20 second hover»
        _NUM + r"[ -]?" + _SECONDS + r"[ -]hover",
    )
)  # fmt: skip


def _extract_hover_s(text: str) -> float | None:
    for phrase, digits in _TIME_PHRASES:
        text = phrase.sub(digits, text)
    text = _COUNT_WORD.sub(lambda m: f"{m.group(1)} {_COUNT_WORDS[m.group(2)]}".strip(), text)
    for pattern in _HOVER_TIMES:
        match = pattern.search(text)
        if match:
            value = float(match.group(1)) * (60.0 if match.groupdict().get("min") else 1.0)
            if math.isfinite(value) and value > 0:
                return value
    return None


_TRAVEL = re.compile(
    r"\b(?:square|survey|north|south|east|west|waypoint|forward|backward|circle|orbit|route"
    r"|patrol|move|moving|fly|travel)\b"
    r"|مربع|مسار|شمال|جنوب|شرق|غرب|نقطه|دائره|تطير|يطير|تتحرك|يتحرك|تنتقل|ينتقل|دوريه"
)
# Jobs that imply a route when the request gives no hover time.
_ROUTE_JOB = re.compile(
    r"\b(?:map|mapping|scan|scanning|inspect|inspection|search|follow|track|deliver|delivery|race"
    r"|racing|spray|spraying)\b|مسح|خرائط|فحص|بحث|توصيل|سباق|رش|مراقبه|تتبع"
)
_HOVER = re.compile(r"\bhover(?:s|ing)?\b|تحوم|يحوم|الحوم|تحويم")


def _is_stationary_hover(text: str, spec: MissionSpec) -> bool:
    """«Hover at 10 m, then land», with or without a time.

    Without a time it used to be left to the model, which flew a 100 m square.
    """
    if _TRAVEL.search(text):
        return False
    if spec.hover_duration_s is not None:
        return True
    return bool(_HOVER.search(text) and spec.altitude_m is not None and not _ROUTE_JOB.search(text))


_DIRECTIONS = (
    ("north|شمال", 1.0, 0.0),
    ("south|جنوب", -1.0, 0.0),
    ("east|شرق", 0.0, 1.0),
    ("west|غرب", 0.0, -1.0),
)


def _extract_destination(text: str) -> tuple[float, float] | None:
    """(north, east) in metres of «30 m north», when the request names just one.

    A route of several legs, or «north-east», is left to the planner.
    """
    found: set[tuple[float, float]] = set()
    if re.search(r"(?:north|south)[- ]?(?:east|west)|(?:شمال|جنوب)\s*(?:ال)?(?:شرق|غرب)", text):
        return None
    for names, north, east in _DIRECTIONS:
        pattern = _NUM + _LENGTH + r"\s*(?:to the |due |الي |باتجاه |نحو )?(?:ال)?(?:" + names + ")"
        for match in re.finditer(pattern, text):
            distance = _length_m(match)
            found.add((north * distance, east * distance))
    return found.pop() if len(found) == 1 else None


def _extract_square_size_m(text: str) -> float | None:
    size_match = re.search(r"(\d+(?:\.\d+)?)\s*[x]\s*(\d+(?:\.\d+)?)", text)
    if size_match:
        width = float(size_match.group(1))
        height = float(size_match.group(2))
        if min(width, height) > 0 and abs(width - height) / max(width, height) <= 0.2:
            return round((width + height) / 2.0, 1)

    patterns = [
        r"(?:square(?: path| patrol)?)\s*" + _NUM + _LENGTH,
        _NUM + _LENGTH + r"\s*square\b",
        # «مسار مربع طول ضلعه 25 متراً», «مربع 20 متر»
        r"مربع\w*\s*(?:طول\s+ضلعه\s*|ضلعه\s*|بطول\s*)?" + _NUM + _LENGTH,
    ]
    for pattern in patterns:
        match = re.search(pattern, text)
        if match:
            return _length_m(match)
    return None


def _detect_use_case(text: str, camera_required: bool) -> str:
    buckets = [
        ("cargo", ("cargo", "delivery", "freight", "توصيل", "شحن")),
        ("racing", ("racing", "fpv", "acro", "سباق")),
        ("inspection", ("inspection", "industrial", "warehouse", "فحص", "مراقبه")),
        ("mapping", ("mapping", "survey", "long range", "مسح", "خرائط")),
        ("rescue", ("rescue", "sar", "search", "انقاذ", "بحث")),
        ("photography", ("photography", "photo", "camera", "تصوير", "كاميرا")),
    ]
    for use_case, patterns in buckets:
        if any(pattern in text for pattern in patterns):
            return use_case
    return "photography" if camera_required else "general"


def _compute_geofence_radius(square_size_m: float | None) -> float | None:
    if not square_size_m:
        return None
    return round(max(200.0, square_size_m * 1.5), 1)
