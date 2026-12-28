"""Short-lived store of each analysis's facts, read by the AI briefing and trip questions."""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from typing import Final

from django.conf import settings
from django.core.cache import cache

from routing.api.exceptions import AnalysisExpiredError
from routing.services.briefing_facts import Facts, build_trip_facts
from routing.services.trip_question_facts import build_route_weather
from routing.types import AnalyzeTripCommand, AnalyzeTripResult

FACTS_CACHE_PREFIX: Final[str] = "analysis-facts:"


@dataclass(frozen=True, slots=True)
class AnalysisFacts:
    """Everything the AI may be told about one analysis."""

    trip: Facts
    route_weather: list[Facts]


def save_analysis_facts(result: AnalyzeTripResult, command: AnalyzeTripCommand) -> str:
    """Store the facts of one analysis and return its new analysis_id."""
    analysis_id = str(uuid.uuid4())
    facts = AnalysisFacts(build_trip_facts(result, command), build_route_weather(result))
    cache.set(f"{FACTS_CACHE_PREFIX}{analysis_id}", facts, settings.BRIEFING_CACHE_TTL_SEC)
    return analysis_id


def load_analysis_facts(analysis_id: str) -> AnalysisFacts:
    """Return the stored facts, or raise when the id is unknown or has expired."""
    facts = cache.get(f"{FACTS_CACHE_PREFIX}{analysis_id}")
    if not isinstance(facts, AnalysisFacts):
        msg = "This analysis has expired. Run the analysis again."
        raise AnalysisExpiredError(msg)
    return facts
