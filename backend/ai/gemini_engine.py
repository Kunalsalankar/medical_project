from __future__ import annotations

import json
import os
import re
from dataclasses import dataclass

import google.generativeai as genai


@dataclass(frozen=True)
class AiDesign:
    raw_text: str
    data: dict


def _extract_json(text: str) -> dict:
    t = (text or "").strip()
    if not t:
        return {}

    fence = re.search(r"```(?:json)?\s*(\{[\s\S]*?\})\s*```", t, re.IGNORECASE)
    if fence:
        t = fence.group(1)

    start = t.find("{")
    end = t.rfind("}")
    if start >= 0 and end > start:
        t = t[start : end + 1]

    return json.loads(t)


def _pick_model_name(preferred: str | None = None) -> str:
    if preferred:
        return preferred

    try:
        models = list(genai.list_models())
    except Exception:
        models = []

    supported: list[str] = []
    for m in models:
        name = getattr(m, "name", "") or ""
        methods = getattr(m, "supported_generation_methods", []) or []
        if "generateContent" in methods and name:
            supported.append(str(name))

    if supported:
        flash = [n for n in supported if "flash" in n.lower()]
        if flash:
            return flash[0]
        return supported[0]

    return "gemini-1.0-pro"


def _split_csv(value: str) -> list[str]:
    parts = [v.strip() for v in (value or "").split(",")]
    return [p for p in parts if p]


def _is_quota_error(msg: str) -> bool:
    m = (msg or "").lower()
    return (
        "resource_exhausted" in m
        or "quota" in m
        or "rate limit" in m
        or "grpc_status:8" in m
        or "429" in m
    )


def _is_model_not_found(msg: str) -> bool:
    m = (msg or "").lower()
    return "not found" in m or "statuscode.not_found" in m or "grpc_status:5" in m


def generate_design(*, device: str, requirements: str, retrieved_context: str, model: str = "") -> AiDesign:
    keys = _split_csv(os.getenv("GEMINI_API_KEYS", ""))
    single_key = os.getenv("GEMINI_API_KEY", "").strip()
    if single_key:
        keys = keys or [single_key]

    if not keys:
        raise RuntimeError("GEMINI_API_KEY (or GEMINI_API_KEYS) environment variable is not set")

    models = _split_csv(os.getenv("GEMINI_MODELS", ""))
    single_model = os.getenv("GEMINI_MODEL", "").strip() or (model.strip() if model else "")
    if single_model:
        models = models or [single_model]

    if not models:
        models = [_pick_model_name(None)]

    prompt = (
        "You are a medical device system design expert.\n\n"
        f"Device Type: {device}\n"
        f"Requirements: {requirements}\n\n"
        f"Relevant Standards: {retrieved_context}\n\n"
        "Return ONLY valid JSON with keys:\n"
        "architecture (list of subsystems with interfaces),\n"
        "suggested_components (list),\n"
        "safety_considerations (list),\n"
        "compliance_mapping (list of {requirement, standard_clause}),\n"
        "risk_factors (list).\n"
    )

    last_err: Exception | None = None
    for api_key in keys:
        genai.configure(api_key=api_key)
        for model_name in models:
            client = genai.GenerativeModel(model_name)
            try:
                resp = client.generate_content(prompt)
                raw = getattr(resp, "text", "") or ""
                data = _extract_json(raw)
                return AiDesign(raw_text=raw, data=data)
            except Exception as e:
                last_err = e
                msg = str(e)

                if _is_quota_error(msg):
                    break
                if _is_model_not_found(msg):
                    continue

                raise RuntimeError(
                    f"Gemini generate_content failed using model '{model_name}': {e}"
                ) from e

    available = []
    try:
        for m in genai.list_models():
            name = getattr(m, "name", "") or ""
            methods = getattr(m, "supported_generation_methods", []) or []
            if "generateContent" in (methods or []) and name:
                available.append(str(name))
    except Exception:
        available = []

    hint = ""
    if available:
        hint = " Available models for generateContent: " + ", ".join(available[:10])

    raise RuntimeError(
        f"Gemini generate_content failed for all configured keys/models. Last error: {last_err}.{hint}"
    )
