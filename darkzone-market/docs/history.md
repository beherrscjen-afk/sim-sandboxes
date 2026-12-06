# Darkzone Market history

The three generations live in this repository. The first two retain their original project trees in the archive.

| Generation | What it explored |
| --- | --- |
| [Early market prototype](../../archive/darkzone-market-antigravity-v1/) | A browser terminal backed by its own matching engine and simulation controller. |
| [Three-asset market](../../archive/darkzone-market-codex-v1/) | A shared integer ledger, two-way macro controls, and a paired sizing experiment. |
| [M2 trading game](../) | A headless seven-commodity market with grid storage, 240 local traders, and a bilingual CLI. |
| M3 economy playtest | Equipment consumption, timed resale restrictions, public interventions, moving reference prices and a local browser workbench. |

The headless engine began as a verbatim copy of the three-asset market at [sim-sandboxes commit b91a343](https://github.com/beherrscjen-afk/sim-sandboxes/tree/b91a343988186af781852fab9b2008d6790f1149/darkzone-market). An intermediate milestone introduced a versioned command protocol, sequenced events, and deterministic replay. M2 kept those pieces and replaced the economic simulation.

The import uses M2 source commit `111d567`. The [pre-migration tag](https://github.com/beherrscjen-afk/sim-sandboxes/tree/archive/pre-darkzone-m2) preserves the original collection layout.
