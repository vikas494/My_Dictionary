"use client";

import type { QuizMode } from "@/lib/quiz-types";

interface Point {
  id: string;
  date: string;
  score_percent: number;
  mode: QuizMode;
}

export function QuizScoreChart({
  series,
  averageScore,
}: {
  series: Point[];
  averageScore: number;
}) {
  if (series.length === 0) {
    return (
      <div className="flex h-36 items-center justify-center rounded-2xl border border-dashed border-hairline bg-[var(--bg)] px-4 text-center">
        <p className="text-xs text-ink-muted">
          Complete your first quiz to see your score growth chart here.
        </p>
      </div>
    );
  }

  const width = 560;
  const height = 160;
  const padLeft = 34;
  const padRight = 14;
  const padTop = 18;
  const padBottom = 26;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const points = series.map((item, idx) => {
    const x =
      series.length === 1
        ? padLeft + plotW / 2
        : padLeft + (idx / (series.length - 1)) * plotW;
    const clamped = Math.max(0, Math.min(100, item.score_percent));
    const y = padTop + plotH - (clamped / 100) * plotH;
    return { ...item, x, y };
  });

  const linePath = points
    .map((p, idx) => `${idx === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(" ");

  const firstP = points[0]!;
  const lastP = points[points.length - 1]!;
  const areaPath =
    points.length > 1
      ? `${linePath} L ${lastP.x.toFixed(1)} ${(padTop + plotH).toFixed(1)} L ${firstP.x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`
      : "";

  const avgY = padTop + plotH - (Math.max(0, Math.min(100, averageScore)) / 100) * plotH;

  return (
    <div className="w-full overflow-hidden rounded-2xl border border-hairline bg-[var(--bg)] p-3">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-36 w-full sm:h-40"
        role="img"
        aria-label={`Quiz score trend chart showing ${series.length} sessions, average ${averageScore}%`}
      >
        <defs>
          <linearGradient id="quizAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="rgb(124, 58, 237)" stopOpacity="0.28" />
            <stop offset="100%" stopColor="rgb(124, 58, 237)" stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {/* Grid lines */}
        {[0, 50, 100].map((tick) => {
          const y = padTop + plotH - (tick / 100) * plotH;
          return (
            <g key={tick}>
              <line
                x1={padLeft}
                x2={width - padRight}
                y1={y}
                y2={y}
                stroke="currentColor"
                strokeOpacity="0.09"
                strokeWidth="1"
              />
              <text
                x={padLeft - 6}
                y={y + 3.5}
                textAnchor="end"
                fontSize="10"
                fill="currentColor"
                opacity="0.45"
              >
                {tick}%
              </text>
            </g>
          );
        })}

        {/* Average dashed reference line */}
        {series.length > 1 ? (
          <line
            x1={padLeft}
            x2={width - padRight}
            y1={avgY}
            y2={avgY}
            stroke="rgb(16, 185, 129)"
            strokeOpacity="0.55"
            strokeDasharray="4 4"
            strokeWidth="1.25"
          />
        ) : null}

        {/* Area fill */}
        {areaPath ? <path d={areaPath} fill="url(#quizAreaGrad)" /> : null}

        {/* Trend line */}
        {points.length > 1 ? (
          <path
            d={linePath}
            fill="none"
            stroke="rgb(124, 58, 237)"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ) : null}

        {/* Data dots & short date labels */}
        {points.map((p, idx) => {
          const shortDate = new Date(p.date).toLocaleDateString("en-IN", {
            day: "numeric",
            month: "short",
          });
          const showLabel =
            points.length <= 6 ||
            idx === 0 ||
            idx === points.length - 1 ||
            idx === Math.floor(points.length / 2);

          return (
            <g key={p.id}>
              <circle
                cx={p.x}
                cy={p.y}
                r={p.mode === "voice" ? 4.8 : 4.2}
                fill={p.mode === "voice" ? "rgb(16, 185, 129)" : "rgb(124, 58, 237)"}
                stroke="var(--bg-elevated)"
                strokeWidth="2"
              >
                <title>{`${shortDate}: ${p.score_percent}% (${p.mode})`}</title>
              </circle>
              {showLabel ? (
                <text
                  x={p.x}
                  y={height - 6}
                  textAnchor="middle"
                  fontSize="9.5"
                  fill="currentColor"
                  opacity="0.5"
                >
                  {shortDate}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>

      <div className="mt-1 flex items-center justify-between px-1 text-[10px] text-ink-muted">
        <span className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            Voice
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-violet-600" />
            Written
          </span>
        </span>
        <span>Avg: {averageScore}%</span>
      </div>
    </div>
  );
}
