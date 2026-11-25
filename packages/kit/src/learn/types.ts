// The shapes of kit learn: guide content, academy content, the investor deck, and what the database functions of
// sql/learn.sql.tmpl answer. Pure types and small constants; safe in the browser, the server and the build scripts.

// ------------------------------------------------------------------ guides (docs/guides/src/*.md -> content/*.json)
export type GuideKind = 'start' | 'chapter' | 'reference';
export interface GuideSection { slug: string; kind: GuideKind; title: string; blurb: string; body_md: string; html: string }
export interface GuideDoc {
  portal: string;
  title: string;
  blurb: string;
  /** Who reads it: staff roles, `staff` (every staff member) or `public` (anyone, for a customer portal). */
  audience: string[];
  sort: number;
  sections: GuideSection[];
}

// ------------------------------------------------------------------ academy (docs/academy)
export interface Scene { caption: string; say?: string; points?: string[]; image?: { src: string; alt: string } }
export interface Lesson { title: string; scenes: Scene[] }
/** joke: the index of the one funny wrong option every question carries (reference platform release 50, 4200). */
export interface Question { prompt: string; options: string[]; answer: number; joke?: number; explain?: string }
export interface AcademySection { slug: string; title: string; blurb?: string; placeholder?: boolean; lessons: Lesson[]; questions: Question[] }
export interface AcademyPath { code: string; title: string; blurb?: string; roles: string[]; sort?: number; sections: string[] }
export interface AcademyContent { paths: AcademyPath[]; sections: AcademySection[] }
/** The fewest questions a section's quiz may have. */
export const MIN_QUESTIONS = 5;
/** The default pass mark, in basis points (8000 is 80%). An Admin changes it in the portal. */
export const DEFAULT_PASS_BPS = 8000;

/** Everything a content migration loads (app.learn_seed). */
export interface LearnBundle { guides: GuideDoc[]; academy: AcademyContent }

// ------------------------------------------------------------------ investor deck (src/content/deck.ts)
/** A figure on a slide always names where it comes from: never a number without a source. */
export interface DeckFigure { label: string; value: string; source: string }
export type Slide =
  | { kind: 'title'; title: string; subtitle?: string; note?: string }
  | { kind: 'points'; title: string; points: string[]; note?: string }
  | { kind: 'text'; title: string; body: string; note?: string }
  | { kind: 'figures'; title: string; figures: DeckFigure[]; note?: string }
  | { kind: 'updates'; title: string; count?: number; note?: string };
export interface Deck { business: string; title: string; asOf?: string; slides: Slide[] }
/** One investor update, generated from a release note in docs/releases. */
export interface DeckUpdate { id: string; title: string; date: string | null; summary: string; points: string[] }

// ------------------------------------------------------------------ what the database answers
export type SectionStatus = 'passed' | 'open' | 'locked';
export interface GuideRead { portal: string; title: string; blurb: string; sections: Array<{ slug: string; kind: GuideKind; title: string; blurb: string; html: string }> }
export interface HomeSection { slug: string; title: string; blurb: string; status: SectionStatus; best_bps: number | null; lessons: number; questions: number }
export interface HomePath { code: string; title: string; blurb: string; mine: boolean; sections: HomeSection[] }
export interface AcademyHome { pass_bps: number; gate: boolean; admin: boolean; role: string; paths: HomePath[] }
export interface StudySection {
  slug: string; title: string; blurb: string; status: SectionStatus; pass_bps: number;
  lessons: Array<{ id: string; title: string; scenes: Scene[]; seen: boolean }>;
  questions: Array<{ id: string; prompt: string; options: string[] }>;
  last: { score_bps: number; passed: boolean; at: string; correct: number; total: number; results: Array<{ id: string; right: boolean; explain: string }> } | null;
}
export interface AttemptResult { correct: number; total: number; score_bps: number; pass_bps: number; passed: boolean; results: Array<{ id: string; right: boolean; explain: string }> }
export interface GateState { gate: boolean; blocked: boolean }
export interface AdminSection {
  slug: string; title: string; blurb: string; edited: boolean; edited_at: string | null;
  lessons: Array<{ id: string; sort: number; title: string; scenes: Scene[] }>;
  questions: Array<{ id: string; sort: number; prompt: string; options: string[]; answer: number; explain: string }>;
}
export interface AcademyAdminData {
  settings: { pass_bps: number; gate: boolean; updated_at: string };
  paths: Array<{ code: string; title: string; blurb: string; roles: string[]; sections: string[] }>;
  sections: AdminSection[];
  progress: Array<{ staff_id: string; name: string; role: string; total: number; passed: number; attempts: number; last_at: string | null }>;
}
export type AdminChange =
  | { op: 'settings'; pass_bps: number; gate: boolean }
  | { op: 'section'; slug: string; title: string; blurb: string }
  | { op: 'lesson'; id: string; title: string; scenes: Scene[] }
  | { op: 'question'; id: string; prompt: string; options: string[]; answer: number; explain: string }
  | { op: 'question_add'; slug: string; prompt: string; options: string[]; answer: number; explain: string }
  | { op: 'question_delete'; id: string };

/** A percentage from basis points, for people: 8000 is "80%". */
export const pct = (bps: number | null | undefined): string => (bps == null ? '' : `${Math.round(bps / 100)}%`);
