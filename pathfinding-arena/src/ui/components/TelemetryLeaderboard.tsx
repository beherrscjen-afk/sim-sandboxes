import React from 'react';
import { ALGORITHM_IDS, ArenaState } from '../../engine';
import { Translations } from '../i18n';
import { ALGORITHM_PALETTE } from './GridCanvas';

interface TelemetryLeaderboardProps {
  readonly arenaState: ArenaState;
  readonly hasStale: boolean;
  readonly t: Translations;
}

export const TelemetryLeaderboard: React.FC<TelemetryLeaderboardProps> = ({
  arenaState,
  hasStale,
  t,
}) => {
  const { rankings, snapshots } = arenaState;

  return (
    <footer className="leaderboard-bar" data-testid="leaderboard">
      <div className="leaderboard-top">
        <div className="leaderboard-heading">
          <span>{t.leaderboard.title}</span>
          {hasStale && (
            <span className="stale-inline-note" data-testid="stale-banner">
              {t.staleBanner}
            </span>
          )}
        </div>

        <div className="legend-strip" aria-hidden="true">
          <span className="legend-item">
            <span className="legend-swatch legend-swatch-empty" />
            <span>{t.legend.empty}</span>
          </span>
          <span className="legend-item">
            <span className="legend-swatch legend-swatch-wall" />
            <span>{t.legend.wall}</span>
          </span>
          <span className="legend-item">
            <span className="legend-swatch legend-swatch-swamp" />
            <span>{t.legend.swamp}</span>
          </span>
          <span className="legend-item">
            <span className="legend-swatch legend-swatch-start" />
            <span>{t.legend.start}</span>
          </span>
          <span className="legend-item">
            <span className="legend-swatch legend-swatch-goal" />
            <span>{t.legend.goal}</span>
          </span>
          <span className="legend-item">
            <span className="legend-swatch legend-swatch-path" />
            <span>{t.legend.path}</span>
          </span>
        </div>
      </div>

      <table className="metrics-table">
        <thead>
          <tr>
            <th style={{ width: '17%' }}>{t.leaderboard.colAlgorithm}</th>
            <th style={{ width: '22%' }}>{t.leaderboard.colStrategy}</th>
            <th style={{ width: '9%' }}>{t.leaderboard.colStatus}</th>
            <th className="num-col" style={{ width: '14%' }}>
              {t.leaderboard.colVisited}
            </th>
            <th className="num-col" style={{ width: '12%' }}>
              {t.leaderboard.colSteps}
            </th>
            <th className="num-col" style={{ width: '8%' }}>
              {t.leaderboard.colCost}
            </th>
            <th className="num-col" style={{ width: '5%' }}>
              {t.leaderboard.colReplans}
            </th>
            <th style={{ width: '13%', textAlign: 'right' }}>
              {t.leaderboard.colVerdict}
            </th>
          </tr>
        </thead>
        <tbody>
          {ALGORITHM_IDS.map((alg) => {
            const snap = snapshots[alg];
            const m = snap.metrics;
            const palette = ALGORITHM_PALETTE[alg];
            const algText = t.algorithms[alg];
            const isFound = snap.status === 'FOUND';
            const isCostWinner =
              isFound && rankings.costWinners.includes(alg);
            const isVisitedWinner =
              isFound && rankings.efficiencyWinners.includes(alg);
            const isStepWinner =
              isFound && rankings.stepWinners.includes(alg);

            let verdictNode: React.ReactNode;
            if (snap.status === 'RUNNING') {
              verdictNode = (
                <span className="verdict-muted">{t.leaderboard.verdictRacing}</span>
              );
            } else if (snap.status === 'NO_PATH') {
              verdictNode = (
                <span className="verdict-delta">{t.leaderboard.verdictNoPath}</span>
              );
            } else if (rankings.optimalCost !== null && m.totalCost === rankings.optimalCost) {
              verdictNode = (
                <span className="verdict-optimal">
                  {t.leaderboard.verdictOptimal}
                </span>
              );
            } else if (rankings.optimalCost !== null) {
              const delta = m.totalCost - rankings.optimalCost;
              verdictNode = (
                <span className="verdict-delta">
                  {t.leaderboard.verdictCostDelta(delta)}
                </span>
              );
            } else {
              verdictNode = (
                <span className="verdict-optimal">
                  {t.leaderboard.verdictOptimalWait}
                </span>
              );
            }

            return (
              <tr key={alg} data-testid={`row-${alg}`}>
                <td>
                  <div className="cell-alg">
                    <span
                      className="alg-dot"
                      style={{ backgroundColor: palette.accent }}
                    />
                    <span>{algText.name}</span>
                  </div>
                </td>
                <td className="cell-strategy">{algText.description}</td>
                <td>
                  <span className={`status-badge status-${snap.status}`}>
                    {t.statuses[snap.status]}
                  </span>
                </td>
                <td className="num-col">
                  <span>{m.visitedCount}</span>
                  {isVisitedWinner && (
                    <span className="win-pill win-pill-cyan">
                      {t.leaderboard.bestVisitedBadge}
                    </span>
                  )}
                </td>
                <td className="num-col">
                  <span>{isFound ? m.pathSteps : '—'}</span>
                  {isStepWinner && (
                    <span className="win-pill">
                      {t.leaderboard.bestStepsBadge}
                    </span>
                  )}
                </td>
                <td className="num-col">
                  <strong
                    style={{
                      color: isCostWinner ? '#fde68a' : undefined,
                    }}
                  >
                    {isFound ? m.totalCost : '—'}
                  </strong>
                </td>
                <td className="num-col">{m.replanCount}</td>
                <td style={{ textAlign: 'right' }}>{verdictNode}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </footer>
  );
};
