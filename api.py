"""Lightweight HTTP API server for live FIFA 22 LightGBM Valuation & Cosine Similarity Scouting.

Uses only Python stdlib + project ML dependencies (no extra web framework required).
Run: .\\.venv\\Scripts\\python.exe api.py
"""

from __future__ import annotations

import json
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import joblib
import numpy as np
import pandas as pd
from sklearn.metrics.pairwise import cosine_similarity

ROOT_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT_DIR))
import model  # noqa: E402

sys.modules["__main__"].PlayerScout = model.PlayerScout

PORT = 8000
MANIFEST_PATH = ROOT_DIR / "website" / "public" / "players" / "manifest.json"
METRICS_PATH = ROOT_DIR / "reports" / "metrics_summary.json"

print("[API] Loading ML artifacts (player_scout.joblib, ridge_pipeline.joblib)...")
SCOUT: model.PlayerScout = joblib.load(ROOT_DIR / "models" / "player_scout.joblib")
RIDGE = joblib.load(ROOT_DIR / "models" / "ridge_pipeline.joblib")
LGBM = SCOUT.valuation_pipeline
POOL: pd.DataFrame = SCOUT.player_pool

PLAYERS_DIR = ROOT_DIR / "website" / "public" / "players"
MANIFEST: dict[str, str] = {}
for _png in PLAYERS_DIR.glob("*.png"):
    try:
        int(_png.stem)
        MANIFEST[_png.stem] = f"/players/{_png.name}"
    except ValueError:
        pass
METRICS: dict = (
    json.loads(METRICS_PATH.read_text(encoding="utf-8")) if METRICS_PATH.exists() else {}
)

# Precompute vectorized predictions once at startup for instant search/filtering
X_ALL = POOL[SCOUT.regression_features]
LGBM_PREDS = np.expm1(LGBM.predict(X_ALL))
RIDGE_PREDS = np.expm1(RIDGE.predict(X_ALL))
ID_TO_IDX = {int(sid): idx for idx, sid in enumerate(POOL["sofifa_id"])}

# Baseline median profile for custom prediction sliders
MEDIAN_PROFILE = POOL[SCOUT.regression_features].median(numeric_only=True).to_dict()
print(f"[API] Ready! {len(POOL):,} players indexed, {len(MANIFEST)} local photos available.")


def safe_int(val, default: int = 0) -> int:
    try:
        return default if pd.isna(val) else int(val)
    except Exception:
        return default


def serialize_player(idx: int) -> dict:
    row = POOL.iloc[idx]
    sid = int(row["sofifa_id"])
    actual = float(row["value_eur"])
    pred_l = float(LGBM_PREDS[idx])
    pred_r = float(RIDGE_PREDS[idx])
    gap = pred_l - actual
    upside = (gap / actual) * 100.0 if actual > 0 else 0.0
    return {
        "sofifa_id": sid,
        "short_name": str(row["short_name"]),
        "long_name": str(row["long_name"]),
        "age": safe_int(row["age"]),
        "overall": safe_int(row["overall"]),
        "potential": safe_int(row["potential"]),
        "primary_position": str(row["primary_position"]),
        "player_positions": str(row["player_positions"]),
        "club_name": str(row["club_name"]) if pd.notna(row["club_name"]) else "Free Agent",
        "league_name": str(row["league_name"]) if pd.notna(row["league_name"]) else "-",
        "nationality_name": str(row["nationality_name"]) if pd.notna(row["nationality_name"]) else "-",
        "preferred_foot": str(row["preferred_foot"]),
        "work_rate": str(row["work_rate"]),
        "height_cm": safe_int(row["height_cm"]),
        "weight_kg": safe_int(row["weight_kg"]),
        "weak_foot": safe_int(row["weak_foot"]),
        "skill_moves": safe_int(row["skill_moves"]),
        "international_reputation": safe_int(row["international_reputation"]),
        "photo": MANIFEST.get(str(sid)),
        "value_eur": round(actual, 2),
        "predicted_lgbm_eur": round(pred_l, 2),
        "predicted_ridge_eur": round(pred_r, 2),
        "gap_eur": round(gap, 2),
        "upside_pct": round(upside, 2),
        "stats": {
            "pace": safe_int(row.get("pace"), safe_int(row.get("movement_sprint_speed"))),
            "shooting": safe_int(row.get("shooting"), safe_int(row.get("attacking_finishing"))),
            "passing": safe_int(row.get("passing"), safe_int(row.get("attacking_short_passing"))),
            "dribbling": safe_int(row.get("dribbling"), safe_int(row.get("skill_dribbling"))),
            "defending": safe_int(row.get("defending"), safe_int(row.get("defending_standing_tackle"))),
            "physic": safe_int(row.get("physic"), safe_int(row.get("power_stamina"))),
        },
    }


def find_similar_by_vector(target_vec: np.ndarray, exclude_idx: int | None = None, top_n: int = 8) -> list[dict]:
    sims = cosine_similarity(target_vec.reshape(1, -1), SCOUT.normalized_vectors).flatten()
    order = np.argsort(-sims)
    results = []
    for cand_idx in order:
        if exclude_idx is not None and int(cand_idx) == exclude_idx:
            continue
        item = serialize_player(int(cand_idx))
        item["style_similarity"] = round(float(sims[cand_idx]) * 100.0, 2)
        results.append(item)
        if len(results) >= top_n:
            break
    return results


def predict_custom(payload: dict) -> dict:
    """Build a full feature row from 6 macro stats + profile inputs and run LightGBM + Ridge."""
    row = dict(MEDIAN_PROFILE)
    row["preferred_foot"] = payload.get("preferred_foot", "Right")
    row["primary_position"] = payload.get("primary_position", "CM")
    row["work_rate"] = payload.get("work_rate", "Medium/Medium")

    for field in (
        "age",
        "overall",
        "potential",
        "height_cm",
        "weight_kg",
        "weak_foot",
        "skill_moves",
        "international_reputation",
    ):
        if field in payload:
            row[field] = float(payload[field])

    # Map 6 macro radar attributes onto the 29 technical features
    macro_map = {
        "pace": ["movement_acceleration", "movement_sprint_speed", "movement_agility"],
        "shooting": [
            "attacking_finishing",
            "power_shot_power",
            "power_long_shots",
            "attacking_volleys",
            "mentality_penalties",
            "mentality_positioning",
        ],
        "passing": [
            "attacking_crossing",
            "attacking_short_passing",
            "skill_long_passing",
            "mentality_vision",
            "skill_curve",
            "skill_fk_accuracy",
        ],
        "dribbling": [
            "skill_dribbling",
            "skill_ball_control",
            "movement_balance",
            "movement_reactions",
            "mentality_composure",
        ],
        "defending": [
            "defending_marking_awareness",
            "defending_standing_tackle",
            "defending_sliding_tackle",
            "mentality_interceptions",
            "attacking_heading_accuracy",
        ],
        "physic": [
            "power_strength",
            "power_stamina",
            "power_jumping",
            "mentality_aggression",
        ],
    }
    for macro_key, sub_cols in macro_map.items():
        if macro_key in payload:
            val = float(payload[macro_key])
            for col in sub_cols:
                row[col] = val

    df_in = pd.DataFrame([row])[SCOUT.regression_features]
    pred_lgbm = float(np.expm1(LGBM.predict(df_in)[0]))
    pred_ridge = float(np.expm1(RIDGE.predict(df_in)[0]))

    # Project 29 similarity features into Scout's standardized space and combine with profile proximity
    sim_df = pd.DataFrame([row])[SCOUT.similarity_features]
    sim_vec = SCOUT.sim_scaler.transform(SCOUT.sim_imputer.transform(sim_df))[0]
    cos_sims = cosine_similarity(sim_vec.reshape(1, -1), SCOUT.normalized_vectors).flatten()

    age_diff = np.abs(POOL["age"].to_numpy(dtype=float) - float(row["age"])) / 3.0
    ovr_diff = np.abs(POOL["overall"].to_numpy(dtype=float) - float(row["overall"])) / 3.5
    pot_diff = np.abs(POOL["potential"].to_numpy(dtype=float) - float(row["potential"])) / 4.5
    pos_penalty = np.where(POOL["primary_position"].to_numpy() == row["primary_position"], 0.0, 0.8)
    foot_penalty = np.where(POOL["preferred_foot"].to_numpy() == row["preferred_foot"], 0.0, 0.25)

    # Cosine similarity in [0, 1] penalized by profile distance
    profile_dist = np.sqrt(
        age_diff**2 * 1.5 + ovr_diff**2 * 1.4 + pot_diff**2 * 0.7 + pos_penalty**2 + foot_penalty**2
    )
    combined_scores = np.clip((cos_sims + 1.0) / 2.0, 0.0, 1.0) * np.exp(-profile_dist * 0.18)
    order = np.argsort(-combined_scores)

    similar = []
    for cand_idx in order[:6]:
        item = serialize_player(int(cand_idx))
        item["style_similarity"] = round(float(np.clip(combined_scores[cand_idx] * 100.0, 15.0, 99.5)), 2)
        similar.append(item)

    return {
        "predicted_lgbm_eur": round(pred_lgbm, 2),
        "predicted_ridge_eur": round(pred_ridge, 2),
        "similar_players": similar,
    }


class ScoutHandler(BaseHTTPRequestHandler):
    def _send_json(self, status: int, data: dict) -> None:
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self) -> None:
        self._send_json(204, {})

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path.rstrip("/")
        qs = parse_qs(parsed.query)

        if path == "/api/health":
            self._send_json(200, {"status": "ok", "total_pool": len(POOL), "photos": len(MANIFEST)})
            return

        if path == "/api/metrics":
            self._send_json(200, METRICS)
            return

        if path == "/api/players":
            q = qs.get("q", [""])[0].strip()
            pos = qs.get("position", [""])[0].strip().upper()
            gems_only = qs.get("gems", ["0"])[0] == "1"
            limit = min(int(qs.get("limit", ["36"])[0]), 100)

            mask = pd.Series(True, index=POOL.index)
            if q:
                mask &= POOL["short_name"].str.contains(q, case=False, na=False) | POOL[
                    "long_name"
                ].str.contains(q, case=False, na=False)
            if pos and pos != "ALL":
                if pos == "FWD":
                    mask &= POOL["primary_position"].isin(["ST", "CF", "LW", "RW", "LF", "RF"])
                elif pos == "MID":
                    mask &= POOL["primary_position"].isin(["CAM", "CM", "CDM", "LM", "RM"])
                elif pos == "DEF":
                    mask &= POOL["primary_position"].isin(["CB", "LB", "RB", "LWB", "RWB"])
                else:
                    mask &= POOL["primary_position"] == pos

            if gems_only:
                upside = ((LGBM_PREDS - POOL["value_eur"].to_numpy()) / POOL["value_eur"].to_numpy()) * 100.0
                mask &= (POOL["overall"] >= 74) & (upside >= 15.0)

            sub = POOL[mask].sort_values(["overall", "value_eur"], ascending=[False, False]).head(limit)
            players = [serialize_player(int(idx)) for idx in sub.index]
            self._send_json(200, {"total_pool": len(POOL), "count": len(players), "players": players})
            return

        if path.startswith("/api/players/"):
            try:
                sid = int(path.split("/")[-1])
            except ValueError:
                self._send_json(400, {"error": "Invalid sofifa_id"})
                return
            idx = ID_TO_IDX.get(sid)
            if idx is None:
                self._send_json(404, {"error": f"Player {sid} not found"})
                return
            player = serialize_player(idx)
            player["similar_players"] = find_similar_by_vector(
                SCOUT.normalized_vectors[idx], exclude_idx=idx, top_n=8
            )
            self._send_json(200, player)
            return

        self._send_json(404, {"error": "Not found"})

    def do_POST(self) -> None:
        parsed = urlparse(self.path)
        if parsed.path.rstrip("/") == "/api/predict":
            length = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(length) if length > 0 else b"{}"
            try:
                payload = json.loads(raw.decode("utf-8"))
                result = predict_custom(payload)
                self._send_json(200, result)
            except Exception as exc:
                self._send_json(400, {"error": str(exc)})
            return
        self._send_json(404, {"error": "Not found"})

    def log_message(self, format: str, *args) -> None:
        return


if __name__ == "__main__":
    server = ThreadingHTTPServer(("127.0.0.1", PORT), ScoutHandler)
    print(f"[API] Listening on http://127.0.0.1:{PORT}")
    server.serve_forever()
