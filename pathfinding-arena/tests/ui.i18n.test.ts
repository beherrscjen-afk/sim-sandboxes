import { describe, expect, it } from 'vitest';
import { ALGORITHM_IDS, PRESET_MAP_IDS } from '../src/engine';
import { TRANSLATIONS } from '../src/ui/i18n';

describe('UI i18n completeness', () => {
  it('provides complete bilingual labels for all presets, algorithms, and statuses', () => {
    for (const locale of ['zh', 'en'] as const) {
      const t = TRANSLATIONS[locale];
      expect(t.appTitle.length).toBeGreaterThan(0);

      for (const preset of PRESET_MAP_IDS) {
        expect(t.presets[preset].length).toBeGreaterThan(0);
      }
      for (const alg of ALGORITHM_IDS) {
        expect(t.algorithms[alg].name.length).toBeGreaterThan(0);
        expect(t.algorithms[alg].shortRule.length).toBeGreaterThan(0);
        expect(t.algorithms[alg].description.length).toBeGreaterThan(0);
      }
      expect(t.statuses.RUNNING.length).toBeGreaterThan(0);
      expect(t.statuses.FOUND.length).toBeGreaterThan(0);
      expect(t.statuses.NO_PATH.length).toBeGreaterThan(0);
      expect(t.leaderboard.verdictCostDelta(12)).toContain('12');
    }
  });
});
