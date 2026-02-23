from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class RiskResult:
    risk_score: int
    risk_level: str
    severity: int
    probability: int
    reason: str


def assess_risk(*, violation: str, exceed_amount: float | None = None) -> RiskResult:
    v = (violation or "").lower()

    severity = 1
    probability = 1
    reason = violation

    if "pressure" in v:
        severity = 3
        probability = 2
    elif "oxygen" in v:
        severity = 3
        probability = 2
    elif "battery" in v:
        severity = 2
        probability = 2
    elif "temperature" in v:
        severity = 3
        probability = 1

    if exceed_amount is not None and exceed_amount >= 10:
        probability = min(3, probability + 1)

    risk = severity * probability
    if risk <= 3:
        level = "Low"
    elif risk <= 6:
        level = "Medium"
    else:
        level = "High"

    return RiskResult(
        risk_score=int(risk),
        risk_level=level,
        severity=int(severity),
        probability=int(probability),
        reason=str(reason),
    )
