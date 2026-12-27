export type Mode = 'relatives' | 'ancestors' | 'descendants';
export type Direction = 'up' | 'down';
export type Branches = Record<string, Partial<Record<Direction, string[]>>>;
export type SearchScope = 'all' | 'nickname' | 'place' | 'occupation' | 'date' | 'source' | 'notes';
export type SearchMatchField = 'nickname' | 'alias' | 'place' | 'occupation' | 'date' | 'source' | 'note';
export type PersonLabel = { id: string; name: string; nicknames?: string[]; alternateNames?: string[] };
export type SearchResult = PersonLabel & {
  birth?: string;
  death?: string;
  birthPlace?: string;
  occupation?: string;
  matchField?: SearchMatchField;
  matchText?: string;
};
export type SearchResponse = { total: number; results: SearchResult[] };
export type PortraitCrop = { x: number; y: number; width: number; height: number; normalized?: boolean };
export type TreeNode = PersonLabel & {
  key: string;
  sex: string; birth: string; birthPlace: string; death: string; deathPlace: string; occupation: string;
  childCount: number; sourceCount: number; noteCount: number; milestone?: Event;
  portraits?: string[];
  portraitCrops?: Record<string, PortraitCrop>;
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
export type Event = { kind: string; date: string; place: string; value: string; lat?: number; lng?: number };
export type LifeEvent = {
  kind: string;
  scope: 'personal' | 'family';
  date?: string;
  place?: string;
  value?: string;
  year?: number;
  ageYears?: number;
  ageApprox?: boolean;
  related?: PersonLabel[];
};
export type Media = { path: string; title: string; crop?: PortraitCrop };
export type Evidence = {
  notes: string[];
  media: Media[];
  sources: { id: string; title: string; media: Media[]; links: string[] }[];
}
export type Details = PersonLabel & Evidence & {
  sex: string;
  events: Event[];
  timeline?: LifeEvent[];
  families: (Evidence & { id: string; role: 'child' | 'adult'; adults: PersonLabel[]; children: PersonLabel[]; events: Event[] })[];
};
export type Kinship = (PersonLabel & { sex?: string; relation: string })[];
export type AncestorEventPlace = { kind: string; date: string; place: string; lat?: number; lng?: number };
export type AncestorLocation = PersonLabel & {
  sex: string;
  generation: number;
  birth: string;
  death: string;
  places: AncestorEventPlace[];
};
export type AncestorLocations = {
  root: PersonLabel;
  totalAncestors: number;
  people: AncestorLocation[];
  links?: [string, string][];
};

export type InsightsSummary = {
  people: number;
  families: number;
  male: number;
  female: number;
  unknownSex: number;
  withBirthDate: number;
  withDeathDate: number;
  withPlaces: number;
  withSources: number;
  withNotes: number;
  withPortraits: number;
  earliestYear: number | null;
  latestYear: number | null;
  averageLifespan: number | null;
  lifespanSample: number;
  maxAncestorGeneration: number;
  uniqueAncestors: number;
  ancestorSlotsFilled: number;
  pedigreeCollapsePct: number;
  descendantCount: number;
  connectedComponentSize: number;
  disconnectedCount: number;
};

export type PersonHighlight = { person: PersonLabel; detail: string; year?: number };
export type FamilyHighlight = { id: string; adults: PersonLabel[]; childrenCount: number };
export type InsightsRecords = {
  earliestPerson?: PersonHighlight;
  longestLived?: PersonHighlight;
  largestFamily?: FamilyHighlight;
  mostDocumented?: PersonHighlight;
};
export type CenturyBucket = { label: string; startYear: number; count: number };
export type RankedGroup = { label: string; count: number; people: PersonLabel[] };
export type GenerationCoverage = { generation: number; known: number; possible: number; unique: number };
export type BrickWall = {
  person: PersonLabel;
  sex: string;
  generation: number;
  birth: string;
  birthPlace: string;
  missingParents: number;
};
export type TimelineItem = {
  year: number;
  month: number;
  day: number;
  kind: string;
  date: string;
  place: string;
  person: PersonLabel;
  inLineage: boolean;
};
export type QualityIssue = {
  severity: 'error' | 'warning' | 'info';
  code: string;
  message: string;
  people: PersonLabel[];
};
export type TreeInsights = {
  root: PersonLabel;
  summary: InsightsSummary;
  records: InsightsRecords;
  centuries: CenturyBucket[];
  surnames: RankedGroup[];
  places: RankedGroup[];
  completeness: GenerationCoverage[];
  brickWalls: BrickWall[];
  timeline: TimelineItem[];
  issues: QualityIssue[];
};

export type DirectoryPerson = PersonLabel & {
  birth?: string;
  death?: string;
};
export type DirectoryEntry = {
  label: string;
  normalized: string;
  count: number;
  earliestYear?: number;
  latestYear?: number;
  people: DirectoryPerson[];
};
export type TreeDirectory = {
  totalPeople: number;
  surnames: DirectoryEntry[];
  places: DirectoryEntry[];
};

export interface Operations {
  load: { input: { bytes: ArrayBuffer }; output: Stats };
  layout: { input: { id: string; mode: Mode; depth: number; collapsed: Branches; showSiblings: boolean }; output: Layout };
  search: { input: { query: string; scope?: SearchScope; limit?: number }; output: SearchResponse };
  details: { input: { id: string }; output: Details };
  kinship: { input: { from: string; to: string }; output: Kinship };
  ancestorLocations: { input: { id: string }; output: AncestorLocations };
  insights: { input: { id: string }; output: TreeInsights };
  directory: { input: Record<string, never>; output: TreeDirectory };
}
export type Request = { [K in keyof Operations]: { seq: number; type: K } & Operations[K]['input'] }[keyof Operations];
export type Reply = { seq: number; value: unknown } | { seq: number; error: string };
