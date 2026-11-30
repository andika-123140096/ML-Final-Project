"""Industry-standard ML pipeline for FIFA 22 Player Valuation & Scouting.

Tasks covered:
1. Data Ingestion via kagglehub (stefanoleone992/fifa-22-complete-player-dataset)
2. Data Cleaning, Anti-Leakage Filtering & Feature Engineering
3. Anti-Imbalance Handling (Quantile Stratified Split + Log1p Target + Sample Weights)
4. Preprocessing Pipeline (ColumnTransformer, fit on train only)
5. Model Training & Benchmarking: Ridge Regression (Baseline) vs. LightGBM (Successor)
6. Visual Evaluation & Balance Reports (saved to reports/)
7. Cosine Similarity + LightGBM Undervalued Player Scouting Engine
8. Artifact Persistence (saved to models/)
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import joblib
import kagglehub
import lightgbm as lgb
import matplotlib
import numpy as np
import pandas as pd
import seaborn as sns
import shap
from sklearn.compose import ColumnTransformer
from sklearn.impute import SimpleImputer
from sklearn.linear_model import RidgeCV
from sklearn.metrics import (
    mean_absolute_error,
    mean_squared_error,
    r2_score,
    root_mean_squared_error,
)
from sklearn.metrics.pairwise import cosine_similarity
from sklearn.model_selection import train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler
from sklearn.utils.class_weight import compute_sample_weight

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

RANDOM_STATE = 42
DATASET_SLUG = "stefanoleone992/fifa-22-complete-player-dataset"
MODELS_DIR = Path("models")
REPORTS_DIR = Path("reports")

# 29-dimensional outfield technical skill space for Cosine Similarity
SIMILARITY_FEATURES: list[str] = [
    # Attacking (5)
    "attacking_crossing",
    "attacking_finishing",
    "attacking_heading_accuracy",
    "attacking_short_passing",
    "attacking_volleys",
    # Skill (5)
    "skill_dribbling",
    "skill_curve",
    "skill_fk_accuracy",
    "skill_long_passing",
    "skill_ball_control",
    # Movement (5)
    "movement_acceleration",
    "movement_sprint_speed",
    "movement_agility",
    "movement_reactions",
    "movement_balance",
    # Power (5)
    "power_shot_power",
    "power_jumping",
    "power_stamina",
    "power_strength",
    "power_long_shots",
    # Mentality (6)
    "mentality_aggression",
    "mentality_interceptions",
    "mentality_positioning",
    "mentality_vision",
    "mentality_penalties",
    "mentality_composure",
    # Defending (3)
    "defending_marking_awareness",
    "defending_standing_tackle",
    "defending_sliding_tackle",
]

PROFILE_NUMERIC_FEATURES: list[str] = [
    "age",
    "overall",
    "potential",
    "height_cm",
    "weight_kg",
    "weak_foot",
    "skill_moves",
    "international_reputation",
]

REGRESSION_NUMERIC_FEATURES: list[str] = PROFILE_NUMERIC_FEATURES + SIMILARITY_FEATURES
REGRESSION_CATEGORICAL_FEATURES: list[str] = [
    "preferred_foot",
    "primary_position",
    "work_rate",
]

METADATA_COLUMNS: list[str] = [
    "sofifa_id",
    "short_name",
    "long_name",
    "age",
    "overall",
    "potential",
    "club_name",
    "league_name",
    "player_positions",
    "primary_position",
    "value_eur",
]


@dataclass
class DatasetSplits:
    """Container for stratified train, validation, and test splits."""

    X_train: pd.DataFrame
    X_val: pd.DataFrame
    X_test: pd.DataFrame
    y_train_log: np.ndarray
    y_val_log: np.ndarray
    y_test_log: np.ndarray
    y_train_raw: np.ndarray
    y_val_raw: np.ndarray
    y_test_raw: np.ndarray
    train_bins: np.ndarray
    val_bins: np.ndarray
    test_bins: np.ndarray
    train_sample_weights: np.ndarray


class PlayerScout:
    """Scouting engine combining Cosine Similarity (style) and LightGBM (fair value)."""

    def __init__(
        self,
        player_pool: pd.DataFrame,
        similarity_features: list[str],
        valuation_pipeline: Pipeline,
        regression_features: list[str],
    ) -> None:
        self.player_pool = player_pool.reset_index(drop=True).copy()
        self.similarity_features = similarity_features
        self.valuation_pipeline = valuation_pipeline
        self.regression_features = regression_features

        # Standardize 29 technical attributes so each dimension contributes fairly
        # to the directional angle (Cosine Similarity).
        self.sim_imputer = SimpleImputer(strategy="median")
        self.sim_scaler = StandardScaler()
        sim_matrix = self.sim_imputer.fit_transform(self.player_pool[self.similarity_features])
        self.normalized_vectors = self.sim_scaler.fit_transform(sim_matrix)

    def find_similar_undervalued(
        self,
        player_query: str,
        top_n: int = 10,
        max_actual_value_eur: float | None = None,
    ) -> pd.DataFrame:
        """Find players with the closest play style and estimate if they are undervalued."""
        matches = self.player_pool[
            self.player_pool["short_name"].str.contains(player_query, case=False, na=False)
            | self.player_pool["long_name"].str.contains(player_query, case=False, na=False)
        ]
        if matches.empty:
            raise ValueError(f"Player matching '{player_query}' not found in outfield pool.")

        target_idx = int(matches.index[0])
        target_vec = self.normalized_vectors[target_idx].reshape(1, -1)
        similarities = cosine_similarity(target_vec, self.normalized_vectors).flatten()

        candidates = self.player_pool.copy()
        candidates["style_similarity"] = similarities
        candidates = candidates.drop(index=target_idx)

        if max_actual_value_eur is not None:
            candidates = candidates[candidates["value_eur"] <= max_actual_value_eur]

        top_candidates = candidates.sort_values("style_similarity", ascending=False).head(top_n).copy()

        # Predict fair market value with LightGBM (trained on log1p scale)
        pred_log = self.valuation_pipeline.predict(top_candidates[self.regression_features])
        top_candidates["predicted_fair_value_eur"] = np.expm1(pred_log)
        top_candidates["undervalued_gap_eur"] = (
            top_candidates["predicted_fair_value_eur"] - top_candidates["value_eur"]
        )
        top_candidates["value_upside_pct"] = (
            top_candidates["undervalued_gap_eur"] / top_candidates["value_eur"]
        ) * 100.0

        display_cols = [
            "short_name",
            "age",
            "overall",
            "potential",
            "primary_position",
            "club_name",
            "style_similarity",
            "value_eur",
            "predicted_fair_value_eur",
            "undervalued_gap_eur",
            "value_upside_pct",
        ]
        return top_candidates[display_cols].reset_index(drop=True)


# ---------------------------------------------------------------------------
# Task 1: Data Ingestion
# ---------------------------------------------------------------------------
def load_fifa_dataset(dataset_slug: str = DATASET_SLUG) -> pd.DataFrame:
    """Download FIFA 22 dataset via kagglehub and load players_22.csv."""
    print(f"[Task 1] Downloading dataset '{dataset_slug}' via kagglehub...")
    dataset_path = Path(kagglehub.dataset_download(dataset_slug))
    csv_path = dataset_path / "players_22.csv"
    if not csv_path.exists():
        matches = list(dataset_path.rglob("players_22.csv"))
        if not matches:
            raise FileNotFoundError(f"players_22.csv not found inside {dataset_path}")
        csv_path = matches[0]

    print(f"[Task 1] Loading {csv_path}...")
    return pd.read_csv(csv_path, low_memory=False)


# ---------------------------------------------------------------------------
# Task 2: Data Cleaning & Feature Engineering
# ---------------------------------------------------------------------------
def prepare_dataset(raw_df: pd.DataFrame) -> pd.DataFrame:
    """Clean records, remove target leakage, and keep outfield players with valid market value."""
    df = raw_df.copy()

    # Keep only players with a valid positive market valuation
    df = df[df["value_eur"].notna() & (df["value_eur"] > 0)].copy()

    # Extract primary position; exclude Goalkeepers (GK) so the 29 outfield attributes
    # remain consistent and comparable for Cosine Similarity & valuation.
    df["primary_position"] = df["player_positions"].astype(str).str.split(",").str[0].str.strip()
    df = df[df["primary_position"] != "GK"].copy()

    # Ensure all required columns exist and drop rows missing core profile metadata
    required_cols = REGRESSION_NUMERIC_FEATURES + REGRESSION_CATEGORICAL_FEATURES + ["value_eur"]
    missing = [col for col in required_cols if col not in df.columns]
    if missing:
        raise KeyError(f"Missing expected columns in dataset: {missing}")

    df = df.reset_index(drop=True)
    print(f"[Task 2] Cleaned outfield dataset shape: {df.shape[0]:,} players x {df.shape[1]} columns")
    return df


# ---------------------------------------------------------------------------
# Task 3: Anti-Imbalance Handling & Stratified Data Splitting
# ---------------------------------------------------------------------------
def split_data_stratified(
    df: pd.DataFrame,
    n_bins: int = 10,
    test_size: float = 0.15,
    val_size: float = 0.15,
) -> DatasetSplits:
    """Split into 70% Train / 15% Val / 15% Test using value-quantile stratification.

    Also computes balanced sample weights on Train to prevent majority low-value tiers
    from dominating model training.
    """
    feature_cols = REGRESSION_NUMERIC_FEATURES + REGRESSION_CATEGORICAL_FEATURES
    X = df[feature_cols].copy()
    y_raw = df["value_eur"].to_numpy(dtype=np.float64)
    y_log = np.log1p(y_raw)

    # Create quantile-based price tiers for stratified splitting
    price_bins = pd.qcut(y_raw, q=n_bins, labels=False, duplicates="drop")

    # First split: Train+Val (85%) vs Test (15%)
    X_temp, X_test, y_temp_log, y_test_log, y_temp_raw, y_test_raw, bins_temp, test_bins = (
        train_test_split(
            X,
            y_log,
            y_raw,
            price_bins,
            test_size=test_size,
            random_state=RANDOM_STATE,
            stratify=price_bins,
        )
    )

    # Second split: Train (70% total) vs Val (15% total)
    relative_val_size = val_size / (1.0 - test_size)
    X_train, X_val, y_train_log, y_val_log, y_train_raw, y_val_raw, train_bins, val_bins = (
        train_test_split(
            X_temp,
            y_temp_log,
            y_temp_raw,
            bins_temp,
            test_size=relative_val_size,
            random_state=RANDOM_STATE,
            stratify=bins_temp,
        )
    )

    # Balanced sample weights across price tiers for training
    train_weights = compute_sample_weight(class_weight="balanced", y=train_bins)

    print(
        f"[Task 3] Stratified splits -> Train: {len(X_train):,}, "
        f"Val: {len(X_val):,}, Test: {len(X_test):,} (across {len(np.unique(price_bins))} price tiers)"
    )
    return DatasetSplits(
        X_train=X_train,
        X_val=X_val,
        X_test=X_test,
        y_train_log=y_train_log,
        y_val_log=y_val_log,
        y_test_log=y_test_log,
        y_train_raw=y_train_raw,
        y_val_raw=y_val_raw,
        y_test_raw=y_test_raw,
        train_bins=np.asarray(train_bins),
        val_bins=np.asarray(val_bins),
        test_bins=np.asarray(test_bins),
        train_sample_weights=train_weights,
    )


# ---------------------------------------------------------------------------
# Task 4: Preprocessing Pipeline
# ---------------------------------------------------------------------------
def build_preprocessor() -> ColumnTransformer:
    """Create scikit-learn ColumnTransformer (fit only on Train to prevent leakage)."""
    numeric_transformer = Pipeline(
        steps=[
            ("imputer", SimpleImputer(strategy="median")),
            ("scaler", StandardScaler()),
        ]
    )
    categorical_transformer = Pipeline(
        steps=[
            ("imputer", SimpleImputer(strategy="most_frequent")),
            ("onehot", OneHotEncoder(handle_unknown="ignore", sparse_output=False)),
        ]
    )
    return ColumnTransformer(
        transformers=[
            ("num", numeric_transformer, REGRESSION_NUMERIC_FEATURES),
            ("cat", categorical_transformer, REGRESSION_CATEGORICAL_FEATURES),
        ],
        remainder="drop",
    )


# ---------------------------------------------------------------------------
# Task 5: Model Training & Scientific Benchmarking
# ---------------------------------------------------------------------------
def train_ridge_baseline(splits: DatasetSplits) -> Pipeline:
    """Train Ridge Regression baseline with 5-fold CV alpha tuning and sample weights."""
    print("[Task 5a] Training Ridge Regression (Baseline)...")
    pipeline = Pipeline(
        steps=[
            ("preprocessor", build_preprocessor()),
            ("regressor", RidgeCV(alphas=np.logspace(-2, 4, 25), cv=5)),
        ]
    )
    pipeline.fit(
        splits.X_train,
        splits.y_train_log,
        regressor__sample_weight=splits.train_sample_weights,
    )
    best_alpha = pipeline.named_steps["regressor"].alpha_
    print(f"[Task 5a] Ridge best alpha (5-fold CV): {best_alpha:.4f}")
    return pipeline


def train_lightgbm_successor(splits: DatasetSplits) -> Pipeline:
    """Train LightGBM successor with early stopping on the validation set."""
    print("[Task 5b] Training LightGBM (Successor)...")
    preprocessor = build_preprocessor()
    X_train_proc = preprocessor.fit_transform(splits.X_train)
    X_val_proc = preprocessor.transform(splits.X_val)

    regressor = lgb.LGBMRegressor(
        n_estimators=2000,
        learning_rate=0.03,
        num_leaves=63,
        subsample_for_bin=50000,
        colsample_bytree=0.8,
        subsample=0.8,
        reg_alpha=0.1,
        reg_lambda=1.0,
        random_state=RANDOM_STATE,
        n_jobs=-1,
        verbose=-1,
    )
    regressor.fit(
        X_train_proc,
        splits.y_train_log,
        sample_weight=splits.train_sample_weights,
        eval_set=[(X_val_proc, splits.y_val_log)],
        callbacks=[lgb.early_stopping(stopping_rounds=50, verbose=False)],
    )
    print(f"[Task 5b] LightGBM best iteration: {regressor.best_iteration_}")

    return Pipeline(
        steps=[
            ("preprocessor", preprocessor),
            ("regressor", regressor),
        ]
    )


def evaluate_model(
    name: str,
    model: Pipeline,
    X_test: pd.DataFrame,
    y_test_log: np.ndarray,
    y_test_raw: np.ndarray,
) -> tuple[dict[str, float], np.ndarray]:
    """Evaluate a trained pipeline on the unseen test set in both log and Euro scales."""
    preds_log = model.predict(X_test)
    preds_eur = np.clip(np.expm1(preds_log), a_min=0.0, a_max=None)

    metrics = {
        "rmse_eur": float(root_mean_squared_error(y_test_raw, preds_eur)),
        "mae_eur": float(mean_absolute_error(y_test_raw, preds_eur)),
        "r2_eur": float(r2_score(y_test_raw, preds_eur)),
        "rmsle": float(np.sqrt(mean_squared_error(y_test_log, preds_log))),
        "r2_log": float(r2_score(y_test_log, preds_log)),
    }
    print(
        f"[Eval] {name:18s} | RMSE: €{metrics['rmse_eur']:>11,.0f} | "
        f"MAE: €{metrics['mae_eur']:>9,.0f} | R² (€): {metrics['r2_eur']:.4f} | "
        f"RMSLE: {metrics['rmsle']:.4f} | R² (log): {metrics['r2_log']:.4f}"
    )
    return metrics, preds_eur


# ---------------------------------------------------------------------------
# Task 6: Visual Metrics, Balance Verification & SHAP Explainable AI
# ---------------------------------------------------------------------------
def _save_single_figure(fig: plt.Figure, output_path: Path) -> None:
    """Apply tight layout, save figure to disk, and close to free memory."""
    fig.tight_layout()
    fig.savefig(output_path, dpi=150, bbox_inches="tight")
    plt.close(fig)


def generate_visual_reports(
    splits: DatasetSplits,
    ridge_metrics: dict[str, float],
    lgbm_metrics: dict[str, float],
    ridge_preds_eur: np.ndarray,
    lgbm_preds_eur: np.ndarray,
    lgbm_pipeline: Pipeline,
    reports_dir: Path = REPORTS_DIR,
) -> None:
    """Generate individual visual charts for data balance, model comparison, and importance."""
    reports_dir.mkdir(parents=True, exist_ok=True)
    # Remove legacy combined chart files if present
    for legacy in (
        "01_data_balance_check.png",
        "02_model_comparison.png",
        "03_lgbm_feature_importance.png",
    ):
        (reports_dir / legacy).unlink(missing_ok=True)

    sns.set_theme(style="whitegrid", palette="deep")

    # 1. Raw Target Distribution (Skewed)
    fig, ax = plt.subplots(figsize=(8, 5))
    sns.histplot(splits.y_train_raw / 1e6, bins=50, ax=ax, color="#d95f02")
    ax.set_title("Raw Target Distribution (Skewed)", fontsize=13, fontweight="bold")
    ax.set_xlabel("Market Value (€ Millions)")
    ax.set_ylabel("Player Count")
    _save_single_figure(fig, reports_dir / "01_raw_target_distribution.png")

    # 2. Log1p Transformed Target Distribution
    fig, ax = plt.subplots(figsize=(8, 5))
    sns.histplot(splits.y_train_log, bins=40, kde=True, ax=ax, color="#1b9e77")
    ax.set_title("Log1p Transformed Target Distribution (Balanced Scale)", fontsize=13, fontweight="bold")
    ax.set_xlabel("log1p(value_eur)")
    ax.set_ylabel("Player Count")
    _save_single_figure(fig, reports_dir / "02_log_target_distribution.png")

    # 3. Stratified Split Balance Across Price Tiers
    tier_df = pd.DataFrame(
        {
            "Price Tier (Decile)": np.concatenate(
                [splits.train_bins, splits.val_bins, splits.test_bins]
            ),
            "Split": (
                ["Train (70%)"] * len(splits.train_bins)
                + ["Validation (15%)"] * len(splits.val_bins)
                + ["Test (15%)"] * len(splits.test_bins)
            ),
        }
    )
    tier_props = (
        tier_df.groupby(["Split", "Price Tier (Decile)"])
        .size()
        .groupby(level=0)
        .apply(lambda s: s / s.sum() * 100)
    )
    tier_props.index = tier_props.index.droplevel(0)
    tier_props_df = tier_props.reset_index(name="Percentage (%)")

    fig, ax = plt.subplots(figsize=(9, 5))
    sns.barplot(
        data=tier_props_df,
        x="Price Tier (Decile)",
        y="Percentage (%)",
        hue="Split",
        ax=ax,
    )
    ax.set_title("Stratified Split Balance Across 10 Price Tiers", fontsize=13, fontweight="bold")
    ax.set_ylim(0, 15)
    ax.axhline(10, color="gray", linestyle="--", linewidth=1, label="Ideal 10%")
    ax.legend(loc="upper right", fontsize=9)
    _save_single_figure(fig, reports_dir / "03_stratified_split_balance.png")

    # 4. Euro Error Comparison (MAE & RMSE)
    err_df = pd.DataFrame(
        {
            "Model": ["Ridge (Baseline)", "Ridge (Baseline)", "LightGBM (Successor)", "LightGBM (Successor)"],
            "Metric": ["MAE (€M)", "RMSE (€M)", "MAE (€M)", "RMSE (€M)"],
            "Value": [
                ridge_metrics["mae_eur"] / 1e6,
                ridge_metrics["rmse_eur"] / 1e6,
                lgbm_metrics["mae_eur"] / 1e6,
                lgbm_metrics["rmse_eur"] / 1e6,
            ],
        }
    )
    fig, ax = plt.subplots(figsize=(8, 5))
    sns.barplot(data=err_df, x="Metric", y="Value", hue="Model", ax=ax)
    ax.set_title("Prediction Error in Euro (€ Millions — Lower is Better)", fontsize=13, fontweight="bold")
    ax.set_ylabel("Error (€ Millions)")
    for container in ax.containers:
        ax.bar_label(container, fmt="%.2f", padding=3, fontsize=9)
    _save_single_figure(fig, reports_dir / "04_model_error_comparison.png")

    # 5. R² Comparison (Euro & Log Scale)
    score_df = pd.DataFrame(
        {
            "Model": ["Ridge (Baseline)", "Ridge (Baseline)", "LightGBM (Successor)", "LightGBM (Successor)"],
            "Metric": ["R² (Euro)", "R² (Log)", "R² (Euro)", "R² (Log)"],
            "Score": [
                ridge_metrics["r2_eur"],
                ridge_metrics["r2_log"],
                lgbm_metrics["r2_eur"],
                lgbm_metrics["r2_log"],
            ],
        }
    )
    fig, ax = plt.subplots(figsize=(8, 5))
    sns.barplot(data=score_df, x="Metric", y="Score", hue="Model", ax=ax)
    ax.set_title("Explained Variance R² (Higher is Better)", fontsize=13, fontweight="bold")
    ax.set_ylim(0, 1.1)
    for container in ax.containers:
        ax.bar_label(container, fmt="%.3f", padding=3, fontsize=9)
    _save_single_figure(fig, reports_dir / "05_model_r2_comparison.png")

    # 6. Actual vs Predicted (Log1p scale)
    fig, ax = plt.subplots(figsize=(8, 6))
    ax.scatter(
        splits.y_test_log,
        np.log1p(ridge_preds_eur),
        alpha=0.25,
        s=14,
        label=f"Ridge (RMSLE={ridge_metrics['rmsle']:.3f})",
        color="#d95f02",
    )
    ax.scatter(
        splits.y_test_log,
        np.log1p(lgbm_preds_eur),
        alpha=0.25,
        s=14,
        label=f"LightGBM (RMSLE={lgbm_metrics['rmsle']:.3f})",
        color="#1b9e77",
    )
    min_v = float(splits.y_test_log.min())
    max_v = float(splits.y_test_log.max())
    ax.plot([min_v, max_v], [min_v, max_v], "k--", linewidth=1.5, label="Ideal Prediction")
    ax.set_title("Actual vs. Predicted Market Value (log1p scale)", fontsize=13, fontweight="bold")
    ax.set_xlabel("Actual log1p(value_eur)")
    ax.set_ylabel("Predicted log1p(value_eur)")
    ax.legend(loc="upper left", fontsize=9)
    _save_single_figure(fig, reports_dir / "06_actual_vs_predicted.png")

    # 7. Residual Distribution (Log scale)
    ridge_res = splits.y_test_log - np.log1p(ridge_preds_eur)
    lgbm_res = splits.y_test_log - np.log1p(lgbm_preds_eur)
    fig, ax = plt.subplots(figsize=(8, 5))
    sns.kdeplot(ridge_res, ax=ax, label="Ridge Residuals", color="#d95f02", fill=True, alpha=0.25)
    sns.kdeplot(lgbm_res, ax=ax, label="LightGBM Residuals", color="#1b9e77", fill=True, alpha=0.25)
    ax.axvline(0, color="black", linestyle="--", linewidth=1)
    ax.set_title("Residual Error Distribution (Tighter Around 0 is Better)", fontsize=13, fontweight="bold")
    ax.set_xlabel("Residual (Actual log1p - Predicted log1p)")
    ax.legend(loc="upper right", fontsize=9)
    _save_single_figure(fig, reports_dir / "07_residual_distribution.png")

    # 8. LightGBM Top 15 Feature Importance
    preprocessor: ColumnTransformer = lgbm_pipeline.named_steps["preprocessor"]
    regressor: lgb.LGBMRegressor = lgbm_pipeline.named_steps["regressor"]
    feature_names = preprocessor.get_feature_names_out()
    importances = regressor.feature_importances_

    fi_df = (
        pd.DataFrame({"Feature": feature_names, "Importance": importances})
        .sort_values("Importance", ascending=False)
        .head(15)
    )
    fi_df["Feature"] = fi_df["Feature"].str.replace("^(num|cat)__", "", regex=True)

    fig, ax = plt.subplots(figsize=(10, 6))
    sns.barplot(data=fi_df, x="Importance", y="Feature", hue="Feature", legend=False, ax=ax, palette="viridis")
    ax.set_title("LightGBM Top 15 Most Influential Features for Market Valuation", fontsize=13, fontweight="bold")
    ax.set_xlabel("Split Importance Count")
    ax.set_ylabel("")
    _save_single_figure(fig, reports_dir / "08_lgbm_feature_importance.png")

    print(f"[Task 6a] 8 individual visual charts saved to '{reports_dir.resolve()}'")


def generate_shap_explanations(
    lgbm_pipeline: Pipeline,
    splits: DatasetSplits,
    reports_dir: Path = REPORTS_DIR,
) -> None:
    """Compute SHAP values on Test set and save individual Explainable AI charts."""
    print("[Task 6b] Computing SHAP Explainable AI values for LightGBM...")
    reports_dir.mkdir(parents=True, exist_ok=True)

    preprocessor: ColumnTransformer = lgbm_pipeline.named_steps["preprocessor"]
    regressor: lgb.LGBMRegressor = lgbm_pipeline.named_steps["regressor"]

    X_test_proc = preprocessor.transform(splits.X_test)
    clean_names = [re.sub(r"^(num|cat)__", "", name) for name in preprocessor.get_feature_names_out()]
    X_test_df = pd.DataFrame(X_test_proc, columns=clean_names)

    explainer = shap.TreeExplainer(regressor)
    shap_explanation = explainer(X_test_df)

    # 9. SHAP Summary Beeswarm Plot (direction & magnitude of impact)
    plt.figure(figsize=(10, 7))
    shap.summary_plot(shap_explanation, X_test_df, max_display=15, show=False)
    plt.title("SHAP Summary (Beeswarm) — Feature Impact on Market Value", fontsize=13, fontweight="bold")
    _save_single_figure(plt.gcf(), reports_dir / "09_shap_summary_beeswarm.png")

    # 10. SHAP Global Importance Bar Plot
    plt.figure(figsize=(10, 6))
    shap.summary_plot(shap_explanation, X_test_df, plot_type="bar", max_display=15, show=False)
    plt.title("SHAP Global Feature Importance (Mean |SHAP Value|)", fontsize=13, fontweight="bold")
    _save_single_figure(plt.gcf(), reports_dir / "10_shap_importance_bar.png")

    # 11. SHAP Waterfall Plot for the highest-valued player in Test set
    top_player_idx = int(np.argmax(splits.y_test_raw))
    top_val_m = splits.y_test_raw[top_player_idx] / 1e6
    plt.figure(figsize=(10, 6))
    shap.plots.waterfall(shap_explanation[top_player_idx], max_display=12, show=False)
    plt.title(
        f"SHAP Local Explanation (Top Test Player, Actual Value: €{top_val_m:.1f}M)",
        fontsize=12,
        fontweight="bold",
    )
    _save_single_figure(plt.gcf(), reports_dir / "11_shap_waterfall_sample.png")

    print(f"[Task 6b] 3 SHAP XAI charts saved to '{reports_dir.resolve()}'")


# ---------------------------------------------------------------------------
# Task 8: Artifact Persistence
# ---------------------------------------------------------------------------
def save_artifacts(
    ridge_pipeline: Pipeline,
    lgbm_pipeline: Pipeline,
    scout: PlayerScout,
    metrics_summary: dict[str, Any],
    models_dir: Path = MODELS_DIR,
    reports_dir: Path = REPORTS_DIR,
) -> None:
    """Persist trained models, scouting engine, and JSON metrics summary."""
    models_dir.mkdir(parents=True, exist_ok=True)
    reports_dir.mkdir(parents=True, exist_ok=True)

    joblib.dump(ridge_pipeline, models_dir / "ridge_pipeline.joblib")
    joblib.dump(lgbm_pipeline, models_dir / "lgbm_pipeline.joblib")
    joblib.dump(scout, models_dir / "player_scout.joblib")

    with (reports_dir / "metrics_summary.json").open("w", encoding="utf-8") as f:
        json.dump(metrics_summary, f, indent=2)

    print(f"[Task 8] Saved model artifacts to '{models_dir.resolve()}'")


# ---------------------------------------------------------------------------
# Main Orchestration
# ---------------------------------------------------------------------------
def main() -> None:
    """Run the end-to-end FIFA 22 ML valuation & scouting pipeline."""
    raw_df = load_fifa_dataset()
    clean_df = prepare_dataset(raw_df)
    splits = split_data_stratified(clean_df)

    ridge_pipeline = train_ridge_baseline(splits)
    lgbm_pipeline = train_lightgbm_successor(splits)

    print("\n--- Test Set Evaluation (Unseen Data) ---")
    ridge_metrics, ridge_preds_eur = evaluate_model(
        "Ridge (Baseline)", ridge_pipeline, splits.X_test, splits.y_test_log, splits.y_test_raw
    )
    lgbm_metrics, lgbm_preds_eur = evaluate_model(
        "LightGBM (Successor)", lgbm_pipeline, splits.X_test, splits.y_test_log, splits.y_test_raw
    )

    generate_visual_reports(
        splits=splits,
        ridge_metrics=ridge_metrics,
        lgbm_metrics=lgbm_metrics,
        ridge_preds_eur=ridge_preds_eur,
        lgbm_preds_eur=lgbm_preds_eur,
        lgbm_pipeline=lgbm_pipeline,
    )
    generate_shap_explanations(lgbm_pipeline=lgbm_pipeline, splits=splits)

    scout = PlayerScout(
        player_pool=clean_df,
        similarity_features=SIMILARITY_FEATURES,
        valuation_pipeline=lgbm_pipeline,
        regression_features=REGRESSION_NUMERIC_FEATURES + REGRESSION_CATEGORICAL_FEATURES,
    )

    save_artifacts(
        ridge_pipeline=ridge_pipeline,
        lgbm_pipeline=lgbm_pipeline,
        scout=scout,
        metrics_summary={"ridge_baseline": ridge_metrics, "lightgbm_successor": lgbm_metrics},
    )

    print("\n--- Sample Scouting Demo: Economical Alternatives to Kevin De Bruyne ---")
    demo_results = scout.find_similar_undervalued("De Bruyne", top_n=5, max_actual_value_eur=30_000_000)
    print(demo_results.to_string(index=False))


if __name__ == "__main__":
    main()
