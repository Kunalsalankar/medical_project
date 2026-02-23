from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path

import faiss
import numpy as np
from sentence_transformers import SentenceTransformer
from pypdf import PdfReader


@dataclass(frozen=True)
class Chunk:
    source: str
    text: str


def _chunk_text(text: str, chunk_size: int = 700, overlap: int = 120) -> list[str]:
    t = " ".join(text.split())
    if not t:
        return []

    out: list[str] = []
    i = 0
    while i < len(t):
        j = min(len(t), i + chunk_size)
        out.append(t[i:j])
        if j == len(t):
            break
        i = max(0, j - overlap)
    return out


def _read_pdf_text(path: Path) -> str:
    reader = PdfReader(str(path))
    parts: list[str] = []
    for page in reader.pages:
        try:
            parts.append(page.extract_text() or "")
        except Exception:
            parts.append("")
    return "\n".join(parts)


def build_index(
    *,
    standards_dir: Path,
    out_dir: Path,
    model_name: str = "sentence-transformers/all-MiniLM-L6-v2",
) -> None:
    standards_dir = standards_dir.resolve()
    out_dir = out_dir.resolve()
    out_dir.mkdir(parents=True, exist_ok=True)

    model = SentenceTransformer(model_name)

    chunks: list[Chunk] = []

    for p in sorted(standards_dir.glob("*.txt")):
        raw = p.read_text(encoding="utf-8", errors="ignore")
        for c in _chunk_text(raw):
            chunks.append(Chunk(source=p.name, text=c))

    for p in sorted(standards_dir.glob("*.pdf")):
        raw = _read_pdf_text(p)
        for c in _chunk_text(raw):
            chunks.append(Chunk(source=p.name, text=c))

    if not chunks:
        raise RuntimeError(f"No .txt or .pdf files found in {standards_dir}")

    texts = [c.text for c in chunks]
    emb = model.encode(texts, batch_size=32, show_progress_bar=False, normalize_embeddings=True)
    vecs = np.asarray(emb, dtype=np.float32)

    index = faiss.IndexFlatIP(vecs.shape[1])
    index.add(vecs)

    faiss.write_index(index, str(out_dir / "standards.index"))
    (out_dir / "chunks.json").write_text(
        json.dumps([{"source": c.source, "text": c.text} for c in chunks], indent=2),
        encoding="utf-8",
    )


if __name__ == "__main__":
    here = Path(__file__).resolve().parent
    build_index(
        standards_dir=here / "standards",
        out_dir=here,
    )
