export const commodityIds = Object.freeze([
  'field_medkit',
  'weapon_parts',
  'circuit_board',
  'ap_ammo_box',
  'ballistic_vest',
  'thermal_optic',
  'secret_dossier',
] as const)

export type CommodityId = typeof commodityIds[number]

export type Commodity = Readonly<{
  id: CommodityId
  name: string
  referencePrice: number
  width: 1 | 2
  height: 1 | 2
  tier: 1 | 2 | 3
}>

const definitions: readonly Commodity[] = [
  { id: 'field_medkit', name: 'Field Medkit', referencePrice: 500, width: 1, height: 1, tier: 1 },
  { id: 'weapon_parts', name: 'Weapon Parts', referencePrice: 750, width: 1, height: 2, tier: 1 },
  { id: 'circuit_board', name: 'Circuit Board', referencePrice: 1_000, width: 1, height: 1, tier: 1 },
  { id: 'ap_ammo_box', name: 'Armor-Piercing Ammo Box', referencePrice: 2_800, width: 1, height: 2, tier: 2 },
  { id: 'ballistic_vest', name: 'Ballistic Vest', referencePrice: 3_400, width: 2, height: 2, tier: 2 },
  { id: 'thermal_optic', name: 'Thermal Optic', referencePrice: 6_800, width: 1, height: 2, tier: 2 },
  { id: 'secret_dossier', name: 'Secret Dossier', referencePrice: 17_500, width: 1, height: 2, tier: 3 },
]

export const catalog = Object.freeze(definitions.map((item) => Object.freeze(item)))
export const assetIndex = (id: unknown): number => commodityIds.indexOf(id as CommodityId)
