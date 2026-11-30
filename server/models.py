from datetime import UTC, datetime

from sqlalchemy import DateTime, Float, Index, Integer, String
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

NAME_MAX_CHARS = 24


def utc_now():
    return datetime.now(UTC)


class Base(DeclarativeBase):
    pass


class Score(Base):
    __tablename__ = "scores"
    __table_args__ = (Index("ix_scores_seed_engine_version", "seed", "engine_version"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    seed: Mapped[int] = mapped_column(Integer, nullable=False)
    name: Mapped[str] = mapped_column(String(NAME_MAX_CHARS), nullable=False)
    score: Mapped[float] = mapped_column(Float, nullable=False)
    pnl_true: Mapped[float] = mapped_column(Float, nullable=False)
    penalty: Mapped[float] = mapped_column(Float, nullable=False)
    engine_version: Mapped[int] = mapped_column(Integer, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
