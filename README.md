# SysDesign-AI Lite (Digital Thermometer Digital Twin)

## Backend (FastAPI)

1. Create a venv and install deps:

```bash
python -m venv .venv
.\.venv\Scripts\activate
pip install -r backend\requirements.txt
```

2. Run API:

```bash
python -m uvicorn backend.main:app --reload --host 127.0.0.1 --port 8000
```

API endpoint: `POST http://127.0.0.1:8000/simulate`

## Frontend (React)

1. Install deps:

```bash
cd frontend
npm install
```

2. Run dev server:

```bash
npm run dev
```

Frontend: `http://127.0.0.1:5173`

## Notes

- You can optionally set `VITE_API_URL` in a `.env` file under `frontend/`.
