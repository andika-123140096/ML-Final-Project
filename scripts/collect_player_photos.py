"""Download player face photos for ALL players in the FIFA 22 pool
using the player_face_url column from the dataset (cdn.sofifa.net).

Requires Referer: https://sofifa.com/ header to avoid 403.

Usage:
    .\.venv\Scripts\python.exe scripts\collect_player_photos.py [--top N]

Saves:
    website/public/players/<sofifa_id>.png
    website/public/players/manifest.json
"""
from __future__ import annotations

import argparse
import json
import sys
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

import joblib

ROOT_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT_DIR))
import model  # noqa: E402

sys.modules["__main__"].PlayerScout = model.PlayerScout

OUT_DIR = ROOT_DIR / "website" / "public" / "players"
MANIFEST_PATH = OUT_DIR / "manifest.json"

HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/120.0.0.0 Safari/537.36"
    ),
    "Referer": "https://sofifa.com/",
    "Accept": "image/webp,image/apng,image/*,*/*;q=0.8",
}


def download_one(sofifa_id: int, photo_url: str) -> tuple[int, str | None]:
    """Download one player face; return (sofifa_id, local_path | None)."""
    dest = OUT_DIR / f"{sofifa_id}.png"
    if dest.exists() and dest.stat().st_size > 200:
        return sofifa_id, f"/players/{sofifa_id}.png"
    try:
        req = urllib.request.Request(photo_url, headers=HEADERS)
        with urllib.request.urlopen(req, timeout=15) as resp:
            data = resp.read()
        if len(data) < 200:
            return sofifa_id, None
        dest.write_bytes(data)
        return sofifa_id, f"/players/{sofifa_id}.png"
    except Exception:
        return sofifa_id, None


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--top", type=int, default=0, help="Download only top-N players by overall (0 = all)")
    args = parser.parse_args()

    OUT_DIR.mkdir(parents=True, exist_ok=True)

    print("Loading player_scout.joblib …")
    scout = joblib.load(ROOT_DIR / "models" / "player_scout.joblib")
    pool = scout.player_pool[["sofifa_id", "short_name", "overall", "player_face_url"]].copy()
    pool = pool.dropna(subset=["player_face_url"])

    if args.top > 0:
        pool = pool.sort_values("overall", ascending=False).head(args.top)

    total = len(pool)
    print(f"Downloading {total:,} player face images from cdn.sofifa.net …")

    manifest: dict[str, str] = {}
    if MANIFEST_PATH.exists():
        manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))

    tasks = [
        (int(r["sofifa_id"]), str(r["player_face_url"]))
        for _, r in pool.iterrows()
    ]

    success = 0
    fail = 0

    with ThreadPoolExecutor(max_workers=16) as executor:
        futures = {executor.submit(download_one, sid, url): sid for sid, url in tasks}
        for done_i, fut in enumerate(as_completed(futures), 1):
            sid, local_path = fut.result()
            if local_path:
                manifest[str(sid)] = local_path
                success += 1
            else:
                fail += 1
            if done_i % 500 == 0 or done_i == total:
                pct = done_i / total * 100
                print(f"  {done_i:>5}/{total}  ({pct:4.1f}%)  ✓ {success}  ✗ {fail}")
            # Light throttle — 16 workers × ~1 req each = burst fine for a CDN
            time.sleep(0.004)

    MANIFEST_PATH.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(f"\nDone. Saved {success}/{total} photos to {OUT_DIR}")
    if fail:
        print(f"Failed: {fail} players (default avatar will be used in UI)")


if __name__ == "__main__":
    main()
