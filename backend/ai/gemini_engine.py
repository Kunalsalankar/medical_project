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


def generate_design(*, device: str, requirements: str, retrieved_context: str, model: str = "gemini-1.5-flash") -> AiDesign:
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not api_key:
        raise RuntimeError("GEMINI_API_KEY environment variable is not set")

    genai.configure(api_key=api_key)
    client = genai.GenerativeModel(model)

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

    resp = client.generate_content(prompt)
    raw = getattr(resp, "text", "") or ""
    data = _extract_json(raw)
    return AiDesign(raw_text=raw, data=data)
