from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path

import faiss
import numpy as np
from sentence_transformers import SentenceTransformer


@dataclass(frozen=True)
class RetrievedChunk:
    source: str
    text: str
    score: float


class RagRetriever:
    def __init__(
        self,
        *,
        index_path: Path,
        chunks_path: Path,
        model_name: str = "sentence-transformers/all-MiniLM-L6-v2",
    ) -> None:
        self._index_path = index_path
        self._chunks_path = chunks_path
        self._model_name = model_name
        self._model: SentenceTransformer | None = None
        self._index = None
        self._chunks: list[dict] | None = None

    def _load(self) -> None:
        if self._model is None:
            self._model = SentenceTransformer(self._model_name)

        if self._index is None:
            if not self._index_path.exists() or not self._chunks_path.exists():
                raise RuntimeError(
                    "RAG index not built. Run: python -m backend.rag.ingest"
                )
            self._index = faiss.read_index(str(self._index_path))

        if self._chunks is None:
            self._chunks = json.loads(self._chunks_path.read_text(encoding="utf-8"))

    def retrieve_context(self, query: str, top_k: int = 3) -> list[RetrievedChunk]:
        self._load()
        assert self._model is not None
        assert self._index is not None
        assert self._chunks is not None

        q = (query or "").strip()
        if not q:
            return []

        emb = self._model.encode([q], normalize_embeddings=True)
        qv = np.asarray(emb, dtype=np.float32)

        scores, idx = self._index.search(qv, top_k)
        out: list[RetrievedChunk] = []
        for rank in range(min(top_k, idx.shape[1])):
            i = int(idx[0][rank])
            if i < 0 or i >= len(self._chunks):
                continue
            c = self._chunks[i]
            out.append(
                RetrievedChunk(
                    source=str(c.get("source", "")),
                    text=str(c.get("text", "")),
                    score=float(scores[0][rank]),
                )
            )
        return out


_default_retriever: RagRetriever | None = None


def retrieve_context(query: str, top_k: int = 3) -> list[RetrievedChunk]:
    global _default_retriever
    if _default_retriever is None:
        here = Path(__file__).resolve().parent
        _default_retriever = RagRetriever(
            index_path=here / "standards.index",
            chunks_path=here / "chunks.json",
        )
    return _default_retriever.retrieve_context(query, top_k=top_k)
