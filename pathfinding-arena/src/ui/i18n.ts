import { AlgorithmId, PresetMapId, SolverStatus, TerrainType } from '../engine';

export type Locale = 'zh' | 'en';
export type BrushTool = TerrainType;
export type ViewMode = 'race' | 'editor';

export interface Translations {
  readonly appTitle: string;
  readonly appSubtitle: string;
  readonly presetLabel: string;
  readonly presets: Readonly<Record<PresetMapId, string>>;
  readonly newSeedTitle: string;
  readonly brushLabel: string;
  readonly brushes: Readonly<Record<BrushTool, string>>;
  readonly controls: {
    readonly play: string;
    readonly pause: string;
    readonly step: string;
    readonly replan: string;
    readonly reset: string;
    readonly speed: string;
  };
  readonly views: {
    readonly race: string;
    readonly editor: string;
  };
  readonly langToggleLabel: string;
  readonly langToggleTitle: string;
  readonly algorithms: Readonly<
    Record<
      AlgorithmId,
      {
        readonly name: string;
        readonly shortRule: string;
        readonly description: string;
      }
    >
  >;
  readonly statuses: Readonly<Record<SolverStatus, string>>;
  readonly staleTag: string;
  readonly optimalTag: string;
  readonly leaderboard: {
    readonly title: string;
    readonly colAlgorithm: string;
    readonly colStrategy: string;
    readonly colStatus: string;
    readonly colVisited: string;
    readonly colSteps: string;
    readonly colCost: string;
    readonly colReplans: string;
    readonly colVerdict: string;
    readonly verdictOptimal: string;
    readonly verdictOptimalWait: string;
    readonly verdictCostDelta: (delta: number) => string;
    readonly verdictRacing: string;
    readonly verdictNoPath: string;
    readonly bestVisitedBadge: string;
    readonly bestStepsBadge: string;
  };
  readonly legend: {
    readonly empty: string;
    readonly wall: string;
    readonly swamp: string;
    readonly start: string;
    readonly goal: string;
    readonly frontier: string;
    readonly path: string;
  };
  readonly editor: {
    readonly title: string;
    readonly hint: string;
    readonly coord: string;
    readonly weightLabel: string;
    readonly weightEmpty: string;
    readonly weightSwamp: string;
    readonly weightWall: string;
    readonly clearSwamp: string;
    readonly clearAllWalls: string;
    readonly backToRace: string;
  };
  readonly miniLabels: {
    readonly visited: string;
    readonly steps: string;
    readonly cost: string;
  };
  readonly staleBanner: string;
}

export const TRANSLATIONS: Readonly<Record<Locale, Translations>> = {
  zh: {
    appTitle: '寻路竞技场',
    appSubtitle: '多算法与动态地形',
    presetLabel: '地图',
    presets: {
      'classic-maze': '经典迷宫 (回溯)',
      'swamp-trap': '沼泽陷阱 (权重对比)',
      'dual-bottleneck': '双通道瓶颈图',
      'random-battlefield': '随机障碍战场',
    },
    newSeedTitle: '使用新随机种子重新生成当前预设地图',
    brushLabel: '画笔',
    brushes: {
      wall: '墙体',
      swamp: '沼泽×5',
      empty: '橡皮擦',
    },
    controls: {
      play: '开始',
      pause: '暂停',
      step: '单步',
      replan: '重算',
      reset: '重置',
      speed: '倍速',
    },
    views: {
      race: '四屏竞速',
      editor: '单图编辑',
    },
    langToggleLabel: 'EN',
    langToggleTitle: '切换为英文界面 (保留当前地图与进度)',
    algorithms: {
      astar: {
        name: 'A* 启发式搜索',
        shortRule: 'f = g + h',
        description: '曼哈顿启发式，权重图全局最优',
      },
      dijkstra: {
        name: 'Dijkstra 算法',
        shortRule: 'g 最小代价',
        description: '无启发等高线扩展，权重全局最优',
      },
      bfs: {
        name: 'BFS 广度优先',
        shortRule: '无权队列',
        description: '按步数逐层推进，忽略沼泽高代价',
      },
      greedy: {
        name: '贪心最佳优先',
        shortRule: 'h 目标距离',
        description: '只看终点启发值，易被陷阱或沼泽误导',
      },
    },
    statuses: {
      RUNNING: '探索中',
      FOUND: '已找到',
      NO_PATH: '无通路',
    },
    staleTag: '待重算',
    optimalTag: '最优代价',
    leaderboard: {
      title: '四算法实时对战榜单',
      colAlgorithm: '算法引擎',
      colStrategy: '代价策略',
      colStatus: '状态',
      colVisited: '访问格数',
      colSteps: '路径步数',
      colCost: '总通行代价',
      colReplans: '重算次数',
      colVerdict: '竞速结论',
      verdictOptimal: '全局最小代价',
      verdictOptimalWait: '已完成',
      verdictCostDelta: (delta: number) => `多耗 +${delta}`,
      verdictRacing: '正在推演',
      verdictNoPath: '目标不可达',
      bestVisitedBadge: '最少扫描',
      bestStepsBadge: '最短步数',
    },
    legend: {
      empty: '空地 (1)',
      wall: '墙体 (阻挡)',
      swamp: '沼泽 (5)',
      start: '起点',
      goal: '终点',
      frontier: '开放前沿',
      path: '黄金路径',
    },
    editor: {
      title: '单图精绘工作台',
      hint: '左键拖拽连续绘制墙体 / 沼泽 / 擦除 · 直接拖动起点 (S) 与终点 (G) 节点',
      coord: '坐标',
      weightLabel: '格代价',
      weightEmpty: '1 (空地)',
      weightSwamp: '5 (沼泽)',
      weightWall: '不可通行',
      clearSwamp: '清除沼泽',
      clearAllWalls: '清空墙体',
      backToRace: '切回四屏竞速',
    },
    miniLabels: {
      visited: '访问',
      steps: '步数',
      cost: '代价',
    },
    staleBanner: '地图已更改 — 点击“重算”立即同步更新四算法路径',
  },
  en: {
    appTitle: 'Pathfinding Arena',
    appSubtitle: 'Dynamic Terrain Lab',
    presetLabel: 'Map',
    presets: {
      'classic-maze': 'Classic Maze',
      'swamp-trap': 'Swamp Trap',
      'dual-bottleneck': 'Dual Bottleneck',
      'random-battlefield': 'Random Field',
    },
    newSeedTitle: 'Generate a new seeded layout for the active preset',
    brushLabel: 'Brush',
    brushes: {
      wall: 'Wall',
      swamp: 'Swamp×5',
      empty: 'Erase',
    },
    controls: {
      play: 'Run',
      pause: 'Pause',
      step: 'Step',
      replan: 'Replan',
      reset: 'Reset',
      speed: 'Speed',
    },
    views: {
      race: '2×2 Race',
      editor: 'Editor',
    },
    langToggleLabel: '中文',
    langToggleTitle: 'Switch UI to Chinese without resetting map or race',
    algorithms: {
      astar: {
        name: 'A* Search',
        shortRule: 'f = g + h',
        description: 'Manhattan heuristic, weighted optimal',
      },
      dijkstra: {
        name: 'Dijkstra',
        shortRule: 'min g-cost',
        description: 'Uniform-cost wave, weighted optimal',
      },
      bfs: {
        name: 'Breadth-First',
        shortRule: 'FIFO hops',
        description: 'Minimizes steps, ignores swamp weight',
      },
      greedy: {
        name: 'Greedy Best-First',
        shortRule: 'min h-dist',
        description: 'Chases goal directly, prone to traps',
      },
    },
    statuses: {
      RUNNING: 'Running',
      FOUND: 'Found',
      NO_PATH: 'No Path',
    },
    staleTag: 'Modified',
    optimalTag: 'Optimal',
    leaderboard: {
      title: 'Live Algorithm Comparison Matrix',
      colAlgorithm: 'Algorithm',
      colStrategy: 'Rule',
      colStatus: 'Status',
      colVisited: 'Visited',
      colSteps: 'Steps',
      colCost: 'Total Cost',
      colReplans: 'Replans',
      colVerdict: 'Verdict',
      verdictOptimal: 'Optimal Cost',
      verdictOptimalWait: 'Completed',
      verdictCostDelta: (delta: number) => `+${delta} Cost`,
      verdictRacing: 'Searching',
      verdictNoPath: 'Unreachable',
      bestVisitedBadge: 'Least Scanned',
      bestStepsBadge: 'Fewest Steps',
    },
    legend: {
      empty: 'Open (1)',
      wall: 'Wall',
      swamp: 'Swamp (5)',
      start: 'Start',
      goal: 'Goal',
      frontier: 'Frontier',
      path: 'Optimal Path',
    },
    editor: {
      title: 'Precision Map Editor',
      hint: 'Drag to paint walls, swamp, or erase · Drag Start (S) and Goal (G) markers directly',
      coord: 'Cell',
      weightLabel: 'Weight',
      weightEmpty: '1 (Open)',
      weightSwamp: '5 (Swamp)',
      weightWall: 'Blocked',
      clearSwamp: 'Clear Swamp',
      clearAllWalls: 'Clear Walls',
      backToRace: 'Return to 2×2 Race',
    },
    miniLabels: {
      visited: 'Visited',
      steps: 'Steps',
      cost: 'Cost',
    },
    staleBanner: 'Terrain edited — click Replan to recompute all four algorithms',
  },
};

export function detectInitialLocale(): Locale {
  if (typeof navigator !== 'undefined' && typeof navigator.language === 'string') {
    return navigator.language.toLowerCase().startsWith('zh') ? 'zh' : 'en';
  }
  return 'en';
}
