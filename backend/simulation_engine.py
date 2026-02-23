from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class FaultInjection:
    force_sensor_failure: bool = False
    force_overheating: bool = False
    force_battery_drop: bool = False


@dataclass(frozen=True)
class StandardLimits:
    name: str
    max_temp_limit_c: float
    min_accuracy_c: float


def load_standard(standard_name: str, custom_max_temp_limit_c: float, custom_min_accuracy_c: float) -> StandardLimits:
    if standard_name == "ISO 60601":
        return StandardLimits(
            name="ISO 60601",
            max_temp_limit_c=42.0,
            min_accuracy_c=0.1,
        )
    return StandardLimits(
        name="Custom",
        max_temp_limit_c=float(custom_max_temp_limit_c),
        min_accuracy_c=float(custom_min_accuracy_c),
    )


@dataclass(frozen=True)
class SimulationInputs:
    battery_capacity_mah: float
    current_draw_ma: float
    power_dissipation_w: float
    required_battery_life_hours: float
    required_accuracy_c: float

    standard_name: str
    custom_max_temp_limit_c: float
    custom_min_accuracy_c: float

    battery_component_id: str
    sensor_component_id: str
    mcu_component_id: str

    estimated_cost: float


@dataclass(frozen=True)
class SimulationOutputs:
    battery_life_hours: float
    final_temperature_c: float
    effective_accuracy_c: float

    safety_status: str
    compliance_status: str
    compliance_percent: int

    risk_score: int
    risk_level: str

    estimated_cost: float
    estimated_time_saved_hours: float

    standard_limits: StandardLimits
    standard_loaded_message: str
    traceability: list[dict[str, str]]

    suggestions: list[str]
    system_response: list[str]

    power_breakdown: dict[str, float]
    thermal_breakdown: dict[str, float]
    risk_breakdown: dict[str, int]

    temperature_series: list[dict[str, float]]
    battery_series: list[dict[str, float]]

    recommended_fixes: list[str]


@dataclass(frozen=True)
class WhatIfInputs:
    battery_percent: float
    ambient_temperature_c: float
    sensor_error_enabled: bool
    faults: FaultInjection


@dataclass(frozen=True)
class VentilatorInputs:
    tidal_volume_ml: float
    airway_pressure_cmh2o: float
    oxygen_percentage: float
    battery_backup_minutes: float
    enclosure_temp_c: float


@dataclass(frozen=True)
class VentilatorOutputs:
    performance: dict[str, float]
    safety_status: str
    compliance_status: str
    violations: list[str]
    suggestions: list[str]


def simulate_ventilator(inputs: VentilatorInputs) -> VentilatorOutputs:
    violations: list[str] = []
    suggestions: list[str] = []

    if inputs.airway_pressure_cmh2o > 40:
        violations.append("pressure_violation")
        suggestions.append("High airway pressure: adjust PEEP/pressure limits and verify alarm thresholds.")

    if inputs.oxygen_percentage < 21:
        violations.append("oxygen_violation")
        suggestions.append("Oxygen below 21%: verify oxygen blender settings and sensor calibration.")

    if inputs.battery_backup_minutes < 30:
        violations.append("battery_violation")
        suggestions.append("Battery backup below 30 min: increase backup capacity or reduce load.")

    if inputs.enclosure_temp_c > 42:
        violations.append("temperature_violation")
        suggestions.append("Enclosure temperature above 42°C: reduce dissipation or improve cooling.")

    unsafe = any(v in ("pressure_violation", "oxygen_violation") for v in violations)
    non_compliant = len(violations) > 0

    return VentilatorOutputs(
        performance={
            "tidal_volume_ml": float(inputs.tidal_volume_ml),
            "airway_pressure_cmh2o": float(inputs.airway_pressure_cmh2o),
            "oxygen_percentage": float(inputs.oxygen_percentage),
            "battery_backup_minutes": float(inputs.battery_backup_minutes),
            "enclosure_temp_c": float(inputs.enclosure_temp_c),
        },
        safety_status="Unsafe" if unsafe else "Safe",
        compliance_status="Not Compliant" if non_compliant else "Compliant",
        violations=violations,
        suggestions=suggestions,
    )


@dataclass(frozen=True)
class BpMonitorInputs:
    cuff_pressure_mmhg: float
    mean_error_mmhg: float
    battery_life_hours: float


@dataclass(frozen=True)
class BpMonitorOutputs:
    performance: dict[str, float]
    safety_status: str
    compliance_status: str
    violations: list[str]
    suggestions: list[str]


def simulate_bp_monitor(inputs: BpMonitorInputs) -> BpMonitorOutputs:
    violations: list[str] = []
    suggestions: list[str] = []

    if inputs.cuff_pressure_mmhg > 300:
        violations.append("pressure_violation")
        suggestions.append("Cuff overpressure risk: add pressure relief and enforce max inflation limit.")

    if abs(inputs.mean_error_mmhg) > 3:
        violations.append("accuracy_violation")
        suggestions.append("Accuracy out of spec: improve calibration and validate with reference device.")

    if inputs.battery_life_hours < 24:
        violations.append("battery_violation")
        suggestions.append("Battery life low: use higher capacity cell or optimize duty cycle.")

    unsafe = "pressure_violation" in violations
    non_compliant = len(violations) > 0

    return BpMonitorOutputs(
        performance={
            "cuff_pressure_mmhg": float(inputs.cuff_pressure_mmhg),
            "mean_error_mmhg": float(inputs.mean_error_mmhg),
            "battery_life_hours": float(inputs.battery_life_hours),
        },
        safety_status="Unsafe" if unsafe else "Safe",
        compliance_status="Not Compliant" if non_compliant else "Compliant",
        violations=violations,
        suggestions=suggestions,
    )


def run_simulation(inputs: SimulationInputs) -> SimulationOutputs:
    standard = load_standard(
        inputs.standard_name,
        inputs.custom_max_temp_limit_c,
        inputs.custom_min_accuracy_c,
    )

    if inputs.current_draw_ma <= 0:
        raise ValueError("current_draw (mA) must be > 0")
    if inputs.battery_capacity_mah <= 0:
        raise ValueError("battery_capacity (mAh) must be > 0")
    if inputs.required_battery_life_hours < 0:
        raise ValueError("required_battery_life (hours) must be >= 0")

    battery_life = inputs.battery_capacity_mah / inputs.current_draw_ma

    temperature_rise = inputs.power_dissipation_w * 10
    final_temperature = 25 + temperature_rise

    effective_accuracy = float(inputs.required_accuracy_c)

    unsafe = final_temperature > standard.max_temp_limit_c
    battery_not_compliant = battery_life < inputs.required_battery_life_hours
    accuracy_not_compliant = effective_accuracy > standard.min_accuracy_c

    violations = 0
    if unsafe:
        violations += 1
    if battery_not_compliant:
        violations += 1
    if accuracy_not_compliant:
        violations += 1

    compliance_percent = 100 if violations == 0 else 80
    compliance_status = "Compliant" if violations == 0 else "Not Compliant"
    safety_status = "Unsafe" if unsafe else "Safe"

    risk_score, risk_level = _risk_assessment(
        final_temperature_c=final_temperature,
        max_temp_limit_c=standard.max_temp_limit_c,
    )

    power_breakdown = _power_breakdown(current_draw_ma=inputs.current_draw_ma)
    thermal_breakdown = _thermal_breakdown(
        ambient_c=25.0,
        power_dissipation_w=inputs.power_dissipation_w,
    )
    risk_breakdown = _risk_breakdown(
        final_temperature_c=final_temperature,
        max_temp_limit_c=standard.max_temp_limit_c,
        effective_accuracy_c=effective_accuracy,
        min_accuracy_c=standard.min_accuracy_c,
        safety_triggered=unsafe,
    )

    temperature_series = _build_temperature_series(
        ambient_c=25.0,
        final_temperature_c=final_temperature,
    )
    battery_series = _build_battery_series(
        battery_life_hours=battery_life,
    )

    recommended_fixes = _recommended_fixes(
        battery_life_hours=battery_life,
        required_battery_life_hours=inputs.required_battery_life_hours,
        final_temperature_c=final_temperature,
        max_temp_limit_c=standard.max_temp_limit_c,
        risk_level=risk_level,
    )

    suggestions = _generate_suggestions(
        battery_life_hours=battery_life,
        required_battery_life_hours=inputs.required_battery_life_hours,
        final_temperature_c=final_temperature,
        max_temp_limit_c=standard.max_temp_limit_c,
        risk_level=risk_level,
    )

    traceability = _build_traceability(
        standard=standard,
        final_temperature_c=final_temperature,
        battery_life_hours=battery_life,
        required_battery_life_hours=inputs.required_battery_life_hours,
        effective_accuracy_c=effective_accuracy,
    )

    return SimulationOutputs(
        battery_life_hours=float(battery_life),
        final_temperature_c=float(final_temperature),
        effective_accuracy_c=float(effective_accuracy),
        safety_status=safety_status,
        compliance_status=compliance_status,
        compliance_percent=int(compliance_percent),
        risk_score=int(risk_score),
        risk_level=risk_level,
        estimated_cost=float(inputs.estimated_cost),
        estimated_time_saved_hours=float(_estimate_time_saved_hours(violations)),
        standard_limits=standard,
        standard_loaded_message=f"Standard Loaded Successfully: {standard.name}",
        traceability=traceability,
        suggestions=suggestions,
        system_response=[],
        power_breakdown=power_breakdown,
        thermal_breakdown=thermal_breakdown,
        risk_breakdown=risk_breakdown,
        temperature_series=temperature_series,
        battery_series=battery_series,
        recommended_fixes=recommended_fixes,
    )


def run_whatif(base: SimulationInputs, whatif: WhatIfInputs) -> SimulationOutputs:
    standard = load_standard(
        base.standard_name,
        base.custom_max_temp_limit_c,
        base.custom_min_accuracy_c,
    )

    battery_percent = float(whatif.battery_percent)
    if whatif.faults.force_battery_drop:
        battery_percent = 5.0

    battery_capacity = base.battery_capacity_mah * (battery_percent / 100.0)
    if battery_capacity <= 0:
        battery_capacity = 0.001

    battery_life = battery_capacity / base.current_draw_ma

    temperature_rise = base.power_dissipation_w * 10
    base_temp = 25 + temperature_rise
    final_temperature = base_temp + float(whatif.ambient_temperature_c)

    system_response: list[str] = []

    effective_accuracy = float(base.required_accuracy_c)
    if whatif.sensor_error_enabled:
        effective_accuracy += 0.5
        system_response.append("Sensor error enabled: accuracy degraded by +0.5°C")

    if whatif.faults.force_sensor_failure:
        effective_accuracy = 99.0
        system_response.append("Fault injected: sensor failure forced")

    if whatif.faults.force_overheating:
        final_temperature = standard.max_temp_limit_c + 10.0
        system_response.append("Fault injected: overheating forced")

    unsafe = final_temperature > standard.max_temp_limit_c
    battery_not_compliant = battery_life < base.required_battery_life_hours
    accuracy_not_compliant = effective_accuracy > standard.min_accuracy_c

    violations = 0
    if unsafe:
        violations += 1
    if battery_not_compliant:
        violations += 1
    if accuracy_not_compliant:
        violations += 1

    compliance_percent = 100 if violations == 0 else 80
    compliance_status = "Compliant" if violations == 0 else "Not Compliant"
    safety_status = "Unsafe" if unsafe else "Safe"

    risk_score, risk_level = _risk_assessment(
        final_temperature_c=final_temperature,
        max_temp_limit_c=standard.max_temp_limit_c,
    )

    suggestions = _generate_suggestions(
        battery_life_hours=battery_life,
        required_battery_life_hours=base.required_battery_life_hours,
        final_temperature_c=final_temperature,
        max_temp_limit_c=standard.max_temp_limit_c,
        risk_level=risk_level,
    )

    traceability = _build_traceability(
        standard=standard,
        final_temperature_c=final_temperature,
        battery_life_hours=battery_life,
        required_battery_life_hours=base.required_battery_life_hours,
        effective_accuracy_c=effective_accuracy,
    )

    if unsafe:
        system_response.append("Safety trigger: thermal limit exceeded")

    power_breakdown = _power_breakdown(current_draw_ma=base.current_draw_ma)
    thermal_breakdown = _thermal_breakdown(
        ambient_c=25.0 + float(whatif.ambient_temperature_c),
        power_dissipation_w=base.power_dissipation_w,
    )
    risk_breakdown = _risk_breakdown(
        final_temperature_c=final_temperature,
        max_temp_limit_c=standard.max_temp_limit_c,
        effective_accuracy_c=effective_accuracy,
        min_accuracy_c=standard.min_accuracy_c,
        safety_triggered=unsafe,
    )

    temperature_series = _build_temperature_series(
        ambient_c=25.0 + float(whatif.ambient_temperature_c),
        final_temperature_c=final_temperature,
    )
    battery_series = _build_battery_series(
        battery_life_hours=battery_life,
    )

    recommended_fixes = _recommended_fixes(
        battery_life_hours=battery_life,
        required_battery_life_hours=base.required_battery_life_hours,
        final_temperature_c=final_temperature,
        max_temp_limit_c=standard.max_temp_limit_c,
        risk_level=risk_level,
    )

    return SimulationOutputs(
        battery_life_hours=float(battery_life),
        final_temperature_c=float(final_temperature),
        effective_accuracy_c=float(effective_accuracy),
        safety_status=safety_status,
        compliance_status=compliance_status,
        compliance_percent=int(compliance_percent),
        risk_score=int(risk_score),
        risk_level=risk_level,
        estimated_cost=float(base.estimated_cost),
        estimated_time_saved_hours=float(_estimate_time_saved_hours(violations)),
        standard_limits=standard,
        standard_loaded_message=f"Standard Loaded Successfully: {standard.name}",
        traceability=traceability,
        suggestions=suggestions,
        system_response=system_response,
        power_breakdown=power_breakdown,
        thermal_breakdown=thermal_breakdown,
        risk_breakdown=risk_breakdown,
        temperature_series=temperature_series,
        battery_series=battery_series,
        recommended_fixes=recommended_fixes,
    )


def _risk_assessment(final_temperature_c: float, max_temp_limit_c: float) -> tuple[int, str]:
    if final_temperature_c <= max_temp_limit_c:
        return 1, "Low"

    exceed = final_temperature_c - max_temp_limit_c

    severity = 3
    if exceed < 3:
        probability = 1
    elif exceed < 8:
        probability = 2
    else:
        probability = 3

    risk = severity * probability
    if risk <= 3:
        level = "Low"
    elif risk <= 6:
        level = "Medium"
    else:
        level = "High"
    return int(risk), level


def _generate_suggestions(
    *,
    battery_life_hours: float,
    required_battery_life_hours: float,
    final_temperature_c: float,
    max_temp_limit_c: float,
    risk_level: str,
) -> list[str]:
    suggestions: list[str] = []
    if battery_life_hours < required_battery_life_hours:
        suggestions.append("Battery life is below requirement. Consider a larger mAh battery or lower MCU current draw.")
    if final_temperature_c > max_temp_limit_c:
        suggestions.append("Surface temperature exceeds allowed limit. Reduce power consumption or improve cooling.")
    if risk_level == "High":
        suggestions.append("Risk level is high. Redesign is recommended before hardware build.")
    return suggestions


def _build_traceability(
    *,
    standard: StandardLimits,
    final_temperature_c: float,
    battery_life_hours: float,
    required_battery_life_hours: float,
    effective_accuracy_c: float,
) -> list[dict[str, str]]:
    temp_req = f"Max surface temp < {standard.max_temp_limit_c:.0f}°C"
    temp_pass = "PASS" if final_temperature_c <= standard.max_temp_limit_c else "FAIL"

    batt_req = f"Battery life >= {required_battery_life_hours:.0f}h"
    batt_pass = "PASS" if battery_life_hours >= required_battery_life_hours else "FAIL"

    acc_req = f"Accuracy <= {standard.min_accuracy_c:.1f}°C"
    acc_pass = "PASS" if effective_accuracy_c <= standard.min_accuracy_c else "FAIL"

    return [
        {
            "requirement": temp_req,
            "standard": standard.name,
            "simulation_result": f"{final_temperature_c:.2f}°C",
            "compliance": temp_pass,
        },
        {
            "requirement": batt_req,
            "standard": standard.name,
            "simulation_result": f"{battery_life_hours:.2f}h",
            "compliance": batt_pass,
        },
        {
            "requirement": acc_req,
            "standard": standard.name,
            "simulation_result": f"±{effective_accuracy_c:.2f}°C",
            "compliance": acc_pass,
        },
    ]


def _estimate_time_saved_hours(violations: int) -> float:
    return 8.0 if violations == 0 else 4.0


def _power_breakdown(*, current_draw_ma: float, voltage_v: float = 3.7) -> dict[str, float]:
    current_a = float(current_draw_ma) / 1000.0
    power_w = float(voltage_v) * current_a
    return {
        "voltage_v": float(voltage_v),
        "current_draw_ma": float(current_draw_ma),
        "current_a": float(current_a),
        "power_w": float(power_w),
    }


def _thermal_breakdown(*, ambient_c: float, power_dissipation_w: float, thermal_resistance_c_per_w: float = 10.0) -> dict[str, float]:
    rise_c = float(power_dissipation_w) * float(thermal_resistance_c_per_w)
    return {
        "ambient_c": float(ambient_c),
        "power_w": float(power_dissipation_w),
        "thermal_resistance_c_per_w": float(thermal_resistance_c_per_w),
        "temperature_rise_c": float(rise_c),
        "final_temperature_c": float(ambient_c + rise_c),
    }


def _risk_breakdown(
    *,
    final_temperature_c: float,
    max_temp_limit_c: float,
    effective_accuracy_c: float,
    min_accuracy_c: float,
    safety_triggered: bool,
) -> dict[str, int]:
    thermal_points = 3 if final_temperature_c > max_temp_limit_c else 0
    accuracy_points = 3 if effective_accuracy_c > min_accuracy_c else 0
    safety_points = 3 if safety_triggered else 0
    total = thermal_points + accuracy_points + safety_points
    return {
        "thermal": int(thermal_points),
        "accuracy": int(accuracy_points),
        "safety_trigger": int(safety_points),
        "total": int(total),
    }


def _build_temperature_series(*, ambient_c: float, final_temperature_c: float) -> list[dict[str, float]]:
    points: list[dict[str, float]] = []
    duration_s = 60
    step_s = 5
    tau = 18.0
    for t in range(0, duration_s + 1, step_s):
        alpha = 1.0 - pow(2.718281828, -float(t) / tau)
        temp = float(ambient_c) + (float(final_temperature_c) - float(ambient_c)) * alpha
        points.append({"t_s": float(t), "temp_c": float(temp)})
    return points


def _build_battery_series(*, battery_life_hours: float) -> list[dict[str, float]]:
    points: list[dict[str, float]] = []
    duration_h = max(float(battery_life_hours), 0.1)
    steps = 12
    for i in range(0, steps + 1):
        t = duration_h * (i / steps)
        pct = max(0.0, 100.0 * (1.0 - (i / steps)))
        points.append({"t_h": float(t), "battery_percent": float(pct)})
    return points


def _recommended_fixes(
    *,
    battery_life_hours: float,
    required_battery_life_hours: float,
    final_temperature_c: float,
    max_temp_limit_c: float,
    risk_level: str,
) -> list[str]:
    fixes: list[str] = []
    if final_temperature_c > max_temp_limit_c:
        fixes.append("Reduce power dissipation (e.g., 1.0W → 0.4W) and improve enclosure ventilation / heat sinking.")
    if battery_life_hours < required_battery_life_hours:
        fixes.append("Upgrade battery (e.g., 220mAh → 500mAh/1000mAh) or select a lower-power MCU option.")
    if risk_level == "High":
        fixes.append("Perform redesign before hardware build: address highest-risk violations and re-run validation.")
    return fixes
