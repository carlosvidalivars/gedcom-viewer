export type Mode = 'relatives' | 'ancestors' | 'descendants';
export type Direction = 'up' | 'down';
export type Branches = Record<string, Partial<Record<Direction, string[]>>>;
export type PersonLabel = { id: string; name: string; nicknames?: string[]; alternateNames?: string[] };
export type TreeNode = PersonLabel & {
  key: string;
  sex: string; birth: string; birthPlace: string; death: string; deathPlace: string; occupation: string;
  portraits?: string[];
  x: number; y: number; generation: number;
  canUp: boolean; canDown: boolean; upFamilies: string[]; downFamilies: string[]; distance: number;
  uncertain?: boolean;
};
export type Union = {
  id: string; adults: number[]; children: number[]; married: boolean;
  uncertain?: boolean;
  uncertainChildren?: number[];
  marriageDate?: string; marriagePlace?: string;
};
export type Layout = { nodes: TreeNode[]; unions: Union[]; truncated: boolean };
export type Stats = { people: number; families: number; root: string; warnings: string[]; warningCount: number };
export type Event = { kind: string; date: string; place: string; value: string };
export type Media = { path: string; title: string };
export type Evidence = {
  notes: string[];
  media: Media[];
  sources: { id: string; title: string; media: Media[]; links: string[] }[];
}
export type Details = PersonLabel & Evidence & {
  sex: string;
  events: Event[];
  families: (Evidence & { id: string; role: 'child' | 'adult'; adults: PersonLabel[]; children: PersonLabel[]; events: Event[] })[];
};
export type Kinship = (PersonLabel & { relation: string })[];

export interface Operations {
  load: { input: { bytes: ArrayBuffer }; output: Stats };
  layout: { input: { id: string; mode: Mode; depth: number; collapsed: Branches; showSiblings: boolean }; output: Layout };
  search: { input: { query: string }; output: PersonLabel[] };
  details: { input: { id: string }; output: Details };
  kinship: { input: { from: string; to: string }; output: Kinship };
}
export type Request = { [K in keyof Operations]: { seq: number; type: K } & Operations[K]['input'] }[keyof Operations];
export type Reply = { seq: number; value: unknown } | { seq: number; error: string };
