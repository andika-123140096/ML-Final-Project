"""Export precomputed AI predictions to split JSON files:
  - public/players/index.json  → lightweight list of all featured players (no similar/stats detail)
  - public/players/data/<id>.json → full detail per player (similar players, stats, predictions)
  - public/players/metrics.json → model metrics

This avoids bundling a huge 106MB JSON into the JS bundle.
"""

from __future__ import annotations

import json
import shutil
import sys
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.metrics.pairwise import cosine_similarity

ROOT_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT_DIR))
import model  # noqa: E402

sys.modules["__main__"].PlayerScout = model.PlayerScout

PLAYERS_DIR = ROOT_DIR / "website" / "public" / "players"
DATA_DIR = PLAYERS_DIR / "data"
METRICS_SRC = ROOT_DIR / "reports" / "metrics_summary.json"


def safe_int(val, default: int = 0) -> int:
    try:
        return default if pd.isna(val) else int(val)
    except Exception:
        return default


def safe_float(val, default: float = 0.0) -> float:
    try:
        return default if pd.isna(val) else float(val)
    except Exception:
        return default


def build_manifest(players_dir: Path) -> dict[str, str]:
    manifest: dict[str, str] = {}
    for png in players_dir.glob("*.png"):
        try:
            int(png.stem)
            manifest[png.stem] = f"/players/{png.name}"
        except ValueError:
            pass
    return manifest


def main() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)

    print("Loading models...")
    scout = joblib.load(ROOT_DIR / "models" / "player_scout.joblib")
    ridge = joblib.load(ROOT_DIR / "models" / "ridge_pipeline.joblib")
    lgbm = scout.valuation_pipeline
    pool = scout.player_pool

    print(f"Building photo manifest from {PLAYERS_DIR} ...")
    manifest = build_manifest(PLAYERS_DIR)
    print(f"  {len(manifest):,} photos found.")

    print(f"Running batch inference on {len(pool):,} players...")
    X_all = pool[scout.regression_features]
    lgbm_pred = np.expm1(lgbm.predict(X_all))
    ridge_pred = np.expm1(ridge.predict(X_all))
    upside_all = (lgbm_pred - pool["value_eur"].to_numpy()) / np.maximum(pool["value_eur"].to_numpy(), 1) * 100.0

    # Featured = players with photo + top 200 by overall + top 50 undervalued gems (ovr >= 76)
    ids_with_photo = {str(int(sid)) for sid in pool["sofifa_id"] if str(int(sid)) in manifest}
    top200_mask = pool["overall"].rank(ascending=False) <= 200
    gem_mask = (pool["overall"].to_numpy() >= 76) & (upside_all > 15)
    gem_top50 = set(np.argsort(-upside_all * gem_mask.astype(float))[:50].tolist())

    selected_indices = []
    seen = set()
    for idx, row in pool.iterrows():
        sid = str(int(row["sofifa_id"]))
        if sid in ids_with_photo or top200_mask.loc[idx] or idx in gem_top50:
            if idx not in seen:
                selected_indices.append(idx)
                seen.add(idx)

    print(f"Building per-player detail JSON for {len(selected_indices):,} players...")

    # Compute similarity matrix: selected × all (chunked to avoid OOM)
    sel_array = np.array(selected_indices)
    sel_vecs = scout.normalized_vectors[sel_array]
    sim_matrix = cosine_similarity(sel_vecs, scout.normalized_vectors)  # shape: (selected, 17041)

    index_records = []
    shards: dict[str, dict[str, dict]] = {f"{i:02d}": {} for i in range(100)}

    for chunk_i, (pos_i, pool_idx) in enumerate(zip(range(len(selected_indices)), selected_indices)):
        row = pool.loc[pool_idx]
        sid = int(row["sofifa_id"])
        sid_str = str(sid)
        actual = safe_float(row["value_eur"])
        pred_l = float(lgbm_pred[pool.index.get_loc(pool_idx)])
        pred_r = float(ridge_pred[pool.index.get_loc(pool_idx)])
        gap = pred_l - actual
        upside = (gap / actual * 100.0) if actual > 0 else 0.0
        photo = manifest.get(sid_str)

        base = {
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
            "photo": photo,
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

        # Lightweight index entry (includes compact 6-stat vector for client-side simulation)
        idx_entry = {k: base[k] for k in (
            "sofifa_id", "short_name", "age", "overall", "potential",
            "primary_position", "preferred_foot", "club_name", "nationality_name",
            "photo", "value_eur", "predicted_lgbm_eur", "predicted_ridge_eur", "upside_pct",
        )}
        idx_entry["s"] = [
            base["stats"]["pace"],
            base["stats"]["shooting"],
            base["stats"]["passing"],
            base["stats"]["dribbling"],
            base["stats"]["defending"],
            base["stats"]["physic"],
        ]
        index_records.append(idx_entry)

        # Build 8 similar players from cosine sim row
        sims = sim_matrix[pos_i]
        sim_order = np.argsort(-sims)
        similar_list = []
        for cand_pool_idx in sim_order:
            if int(cand_pool_idx) == pool.index.get_loc(pool_idx):
                continue
            cand_iloc = int(cand_pool_idx)
            cand_row = pool.iloc[cand_iloc]
            cand_sid = int(cand_row["sofifa_id"])
            cand_actual = safe_float(cand_row["value_eur"])
            cand_pred_l = float(lgbm_pred[cand_iloc])
            cand_upside = ((cand_pred_l - cand_actual) / cand_actual * 100.0) if cand_actual > 0 else 0.0
            similar_list.append({
                "sofifa_id": cand_sid,
                "short_name": str(cand_row["short_name"]),
                "age": safe_int(cand_row["age"]),
                "overall": safe_int(cand_row["overall"]),
                "primary_position": str(cand_row["primary_position"]),
                "club_name": str(cand_row["club_name"]) if pd.notna(cand_row["club_name"]) else "Free Agent",
                "photo": manifest.get(str(cand_sid)),
                "value_eur": round(cand_actual, 2),
                "predicted_lgbm_eur": round(cand_pred_l, 2),
                "upside_pct": round(cand_upside, 2),
                "style_similarity": round(float(sims[cand_iloc]) * 100.0, 2),
                "stats": {
                    "pace": safe_int(cand_row.get("pace"), safe_int(cand_row.get("movement_sprint_speed"))),
                    "shooting": safe_int(cand_row.get("shooting"), safe_int(cand_row.get("attacking_finishing"))),
                    "passing": safe_int(cand_row.get("passing"), safe_int(cand_row.get("attacking_short_passing"))),
                    "dribbling": safe_int(cand_row.get("dribbling"), safe_int(cand_row.get("skill_dribbling"))),
                    "defending": safe_int(cand_row.get("defending"), safe_int(cand_row.get("defending_standing_tackle"))),
                    "physic": safe_int(cand_row.get("physic"), safe_int(cand_row.get("power_stamina"))),
                },
            })
            if len(similar_list) >= 8:
                break

        detail = {**base, "similar_players": similar_list}
        shard_key = f"{sid % 100:02d}"
        shards[shard_key][sid_str] = detail

        if (chunk_i + 1) % 2000 == 0 or (chunk_i + 1) == len(selected_indices):
            print(f"  {chunk_i + 1:>6}/{len(selected_indices)} players exported")

    # Remove old individual <id>.json files and write 100 sharded JSON files
    for old_file in DATA_DIR.glob("*.json"):
        old_file.unlink()
    for shard_key, shard_map in shards.items():
        (DATA_DIR / f"shard_{shard_key}.json").write_text(
            json.dumps(shard_map, ensure_ascii=False, separators=(",", ":")),
            encoding="utf-8",
        )

    # Write index (sorted by overall desc)
    index_records.sort(key=lambda r: (-r["overall"], -r["value_eur"]))
    (PLAYERS_DIR / "index.json").write_text(
        json.dumps({"total_pool": len(pool), "count": len(index_records), "players": index_records},
                   ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )

    # Copy metrics
    if METRICS_SRC.exists():
        shutil.copy2(METRICS_SRC, PLAYERS_DIR / "metrics.json")

    idx_size = (PLAYERS_DIR / "index.json").stat().st_size / 1024
    print(f"\nDone!")
    print(f"  index.json: {idx_size:.0f} KB ({len(index_records):,} players)")
    print(f"  Per-player detail: {DATA_DIR} ({len(selected_indices):,} files)")


if __name__ == "__main__":
    main()
