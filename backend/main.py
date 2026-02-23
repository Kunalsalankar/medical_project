from __future__ import annotations

import json
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from dotenv import load_dotenv

from .ai.gemini_engine import generate_design
from .rag.retriever import RetrievedChunk, retrieve_context
from .risk_engine import RiskResult, assess_risk
from .simulation_engine import (
    BpMonitorInputs,
    VentilatorInputs,
    FaultInjection,
    SimulationInputs,
    WhatIfInputs,
    simulate_bp_monitor,
    simulate_ventilator,
    run_simulation,
    run_whatif,
)

_HERE = Path(__file__).resolve().parent
load_dotenv(_HERE.parent / ".env")
load_dotenv(_HERE / ".env")

app = FastAPI(title="SysDesign-AI Lite API")


_COMPONENT_DB_PATH = _HERE / "component_database.json"


def _load_component_db() -> dict:
    with _COMPONENT_DB_PATH.open("r", encoding="utf-8") as f:
        return json.load(f)


def _find_component(db: dict, category: str, component_id: str) -> dict:
    items = db.get(category, [])
    for item in items:
        if item.get("id") == component_id:
            return item
    raise ValueError(f"Unknown {category} component id: {component_id}")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class SimulateRequest(BaseModel):
    standard_name: str = Field(
        default="Custom", description="Standard selection: ISO 60601 or Custom"
    )
    required_battery_life: float = Field(..., description="Required battery life in hours", ge=0)
    max_temp_limit: float = Field(..., description="Custom maximum allowed temperature in °C")
    required_accuracy: float = Field(..., description="Custom required accuracy in °C", ge=0)

    battery_component_id: str = Field(..., description="Selected battery option id")
    sensor_component_id: str = Field(..., description="Selected sensor option id")
    mcu_component_id: str = Field(..., description="Selected MCU option id")

    power_dissipation: float = Field(..., description="Power dissipation in W", ge=0)


class FaultInjectionModel(BaseModel):
    force_sensor_failure: bool = False
    force_overheating: bool = False
    force_battery_drop: bool = False


class WhatIfRequest(BaseModel):
    base: SimulateRequest
    battery_percent: float = Field(..., description="Battery level (%)", ge=0, le=100)
    ambient_temperature: float = Field(..., description="Ambient temperature delta (°C)")
    sensor_error_enabled: bool = False
    faults: FaultInjectionModel = FaultInjectionModel()


class StandardLimitsResponse(BaseModel):
    name: str
    max_temp_limit_c: float
    min_accuracy_c: float


class SimulateResponse(BaseModel):
    battery_life: float
    final_temperature: float
    effective_accuracy: float

    safety_status: str
    compliance_status: str
    compliance_percent: int

    risk_level: str
    risk_score: int

    estimated_cost: float
    estimated_time_saved_hours: float

    standard_limits: StandardLimitsResponse
    standard_loaded_message: str
    retrieved_standard_limits: dict[str, float]

    traceability: list[dict[str, str]]
    suggestions: list[str]
    system_response: list[str]

    power_breakdown: dict[str, float]
    thermal_breakdown: dict[str, float]
    risk_breakdown: dict[str, int]

    temperature_series: list[dict[str, float]]
    battery_series: list[dict[str, float]]

    recommended_fixes: list[str]


class VentilatorInputsModel(BaseModel):
    tidal_volume_ml: float = Field(500, ge=0)
    airway_pressure_cmh2o: float = Field(25, ge=0)
    oxygen_percentage: float = Field(30, ge=0, le=100)
    battery_backup_minutes: float = Field(45, ge=0)
    enclosure_temp_c: float = Field(35, ge=0)


class BpMonitorInputsModel(BaseModel):
    cuff_pressure_mmhg: float = Field(120, ge=0)
    mean_error_mmhg: float = Field(1.0)
    battery_life_hours: float = Field(48, ge=0)


class DesignRequest(BaseModel):
    device_type: str = Field(
        ..., description="Mechanical Ventilator (Class III) or Blood Pressure Monitor (Class II)"
    )
    requirements: str = Field(..., description="Free-form functional + non-functional requirements")
    ventilator_inputs: VentilatorInputsModel | None = None
    bp_inputs: BpMonitorInputsModel | None = None


class RetrievedChunkModel(BaseModel):
    source: str
    text: str
    score: float


class RiskResultModel(BaseModel):
    risk_score: int
    risk_level: str
    severity: int
    probability: int
    reason: str


class DesignResponse(BaseModel):
    device_type: str
    retrieved_chunks: list[RetrievedChunkModel]
    retrieved_context: str
    ai_design: dict
    ai_error: str | None = None
    simulation: dict
    violations: list[str]
    risks: list[RiskResultModel]
    risk_level: str
    risk_score: int
    compliance_status: str
    safety_status: str
    suggestions: list[str]


@app.get("/components")
def get_components() -> dict:
    return _load_component_db()


@app.post("/design", response_model=DesignResponse)
def design(payload: DesignRequest) -> DesignResponse:
    chunks: list[RetrievedChunk] = retrieve_context(payload.requirements, top_k=3)
    ctx = "\n\n".join([f"[{c.source}] {c.text}" for c in chunks])
    ai_error: str | None = None
    ai_data: dict = {}
    try:
        ai = generate_design(
            device=payload.device_type,
            requirements=payload.requirements,
            retrieved_context=ctx,
        )
        ai_data = ai.data
    except Exception as e:
        ai_error = str(e)

    device = payload.device_type.strip().lower()
    violations: list[str] = []
    suggestions: list[str] = []
    simulation: dict
    safety_status = "Safe"
    compliance_status = "Compliant"

    if "ventilator" in device:
        v = payload.ventilator_inputs or VentilatorInputsModel()
        sim = simulate_ventilator(
            VentilatorInputs(
                tidal_volume_ml=float(v.tidal_volume_ml),
                airway_pressure_cmh2o=float(v.airway_pressure_cmh2o),
                oxygen_percentage=float(v.oxygen_percentage),
                battery_backup_minutes=float(v.battery_backup_minutes),
                enclosure_temp_c=float(v.enclosure_temp_c),
            )
        )
        simulation = sim.performance
        violations = sim.violations
        suggestions = sim.suggestions
        safety_status = sim.safety_status
        compliance_status = sim.compliance_status
    elif "blood" in device or "bp" in device:
        b = payload.bp_inputs or BpMonitorInputsModel()
        sim = simulate_bp_monitor(
            BpMonitorInputs(
                cuff_pressure_mmhg=float(b.cuff_pressure_mmhg),
                mean_error_mmhg=float(b.mean_error_mmhg),
                battery_life_hours=float(b.battery_life_hours),
            )
        )
        simulation = sim.performance
        violations = sim.violations
        suggestions = sim.suggestions
        safety_status = sim.safety_status
        compliance_status = sim.compliance_status
    else:
        raise ValueError("Unknown device_type")

    risks: list[RiskResult] = [assess_risk(violation=v) for v in violations]
    total_risk = max([r.risk_score for r in risks], default=1)
    total_level = "Low"
    if any(r.risk_level == "High" for r in risks):
        total_level = "High"
    elif any(r.risk_level == "Medium" for r in risks):
        total_level = "Medium"

    return DesignResponse(
        device_type=payload.device_type,
        retrieved_chunks=[
            RetrievedChunkModel(source=c.source, text=c.text, score=c.score) for c in chunks
        ],
        retrieved_context=ctx,
        ai_design=ai_data,
        ai_error=ai_error,
        simulation=simulation,
        violations=violations,
        risks=[
            RiskResultModel(
                risk_score=r.risk_score,
                risk_level=r.risk_level,
                severity=r.severity,
                probability=r.probability,
                reason=r.reason,
            )
            for r in risks
        ],
        risk_level=total_level,
        risk_score=int(total_risk),
        compliance_status=compliance_status,
        safety_status=safety_status,
        suggestions=suggestions,
    )


def _build_inputs(payload: SimulateRequest) -> SimulationInputs:
    db = _load_component_db()
    battery = _find_component(db, "batteries", payload.battery_component_id)
    sensor = _find_component(db, "sensors", payload.sensor_component_id)
    mcu = _find_component(db, "mcus", payload.mcu_component_id)

    estimated_cost = float(battery.get("cost", 0)) + float(sensor.get("cost", 0)) + float(
        mcu.get("cost", 0)
    )

    return SimulationInputs(
        battery_capacity_mah=float(battery["capacity_mah"]),
        current_draw_ma=float(mcu["current_draw_ma"]),
        power_dissipation_w=float(payload.power_dissipation),
        required_battery_life_hours=float(payload.required_battery_life),
        required_accuracy_c=float(sensor["accuracy_c"]),
        standard_name=payload.standard_name,
        custom_max_temp_limit_c=float(payload.max_temp_limit),
        custom_min_accuracy_c=float(payload.required_accuracy),
        battery_component_id=payload.battery_component_id,
        sensor_component_id=payload.sensor_component_id,
        mcu_component_id=payload.mcu_component_id,
        estimated_cost=estimated_cost,
    )


@app.post("/simulate", response_model=SimulateResponse)
def simulate(payload: SimulateRequest) -> SimulateResponse:
    base_inputs = _build_inputs(payload)
    outputs = run_simulation(base_inputs)

    return SimulateResponse(
        battery_life=outputs.battery_life_hours,
        final_temperature=outputs.final_temperature_c,
        effective_accuracy=outputs.effective_accuracy_c,
        safety_status=outputs.safety_status,
        compliance_status=outputs.compliance_status,
        compliance_percent=outputs.compliance_percent,
        risk_level=outputs.risk_level,
        risk_score=outputs.risk_score,
        estimated_cost=outputs.estimated_cost,
        estimated_time_saved_hours=outputs.estimated_time_saved_hours,
        standard_limits=StandardLimitsResponse(
            name=outputs.standard_limits.name,
            max_temp_limit_c=outputs.standard_limits.max_temp_limit_c,
            min_accuracy_c=outputs.standard_limits.min_accuracy_c,
        ),
        standard_loaded_message=outputs.standard_loaded_message,
        retrieved_standard_limits={
            "max_temp_limit": outputs.standard_limits.max_temp_limit_c,
            "min_accuracy": outputs.standard_limits.min_accuracy_c,
        },
        traceability=outputs.traceability,
        suggestions=outputs.suggestions,
        system_response=outputs.system_response,
        power_breakdown=outputs.power_breakdown,
        thermal_breakdown=outputs.thermal_breakdown,
        risk_breakdown=outputs.risk_breakdown,
        temperature_series=outputs.temperature_series,
        battery_series=outputs.battery_series,
        recommended_fixes=outputs.recommended_fixes,
    )


@app.post("/whatif", response_model=SimulateResponse)
def whatif(payload: WhatIfRequest) -> SimulateResponse:
    base_inputs = _build_inputs(payload.base)
    whatif_inputs = WhatIfInputs(
        battery_percent=float(payload.battery_percent),
        ambient_temperature_c=float(payload.ambient_temperature),
        sensor_error_enabled=bool(payload.sensor_error_enabled),
        faults=FaultInjection(
            force_sensor_failure=bool(payload.faults.force_sensor_failure),
            force_overheating=bool(payload.faults.force_overheating),
            force_battery_drop=bool(payload.faults.force_battery_drop),
        ),
    )
    outputs = run_whatif(base_inputs, whatif_inputs)

    return SimulateResponse(
        battery_life=outputs.battery_life_hours,
        final_temperature=outputs.final_temperature_c,
        effective_accuracy=outputs.effective_accuracy_c,
        safety_status=outputs.safety_status,
        compliance_status=outputs.compliance_status,
        compliance_percent=outputs.compliance_percent,
        risk_level=outputs.risk_level,
        risk_score=outputs.risk_score,
        estimated_cost=outputs.estimated_cost,
        estimated_time_saved_hours=outputs.estimated_time_saved_hours,
        standard_limits=StandardLimitsResponse(
            name=outputs.standard_limits.name,
            max_temp_limit_c=outputs.standard_limits.max_temp_limit_c,
            min_accuracy_c=outputs.standard_limits.min_accuracy_c,
        ),
        standard_loaded_message=outputs.standard_loaded_message,
        retrieved_standard_limits={
            "max_temp_limit": outputs.standard_limits.max_temp_limit_c,
            "min_accuracy": outputs.standard_limits.min_accuracy_c,
        },
        traceability=outputs.traceability,
        suggestions=outputs.suggestions,
        system_response=outputs.system_response,
        power_breakdown=outputs.power_breakdown,
        thermal_breakdown=outputs.thermal_breakdown,
        risk_breakdown=outputs.risk_breakdown,
        temperature_series=outputs.temperature_series,
        battery_series=outputs.battery_series,
        recommended_fixes=outputs.recommended_fixes,
    )
