"""Unit tests for weather risk thresholds, load-weight overrides, ranking, and explanations."""

from __future__ import annotations

import pytest

from routing.types import RiskTier


@pytest.mark.parametrize(
    ("tier", "expected_label"),
    [
        (RiskTier.LOW, "Low"),
        (RiskTier.MODERATE, "Moderate"),
        (RiskTier.HIGH, "High"),
        (RiskTier.SEVERE, "Severe"),
        (RiskTier.NO_TRAVEL, "No Travel"),
    ],
)
def test_risk_tier_labels_match_assessment_spec(tier: RiskTier, expected_label: str) -> None:
    """RiskTier enum values and human-readable labels align with the assessment rubric."""
    assert tier.label == expected_label
