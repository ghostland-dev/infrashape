import type { SourceFile } from '../types';

export interface Suggestion {
  label: string;
  /** Text (Monaco snippet syntax when `snippet` is true). */
  insertText: string;
  detail?: string;
  documentation?: string;
  kind: 'keyword' | 'property' | 'value' | 'snippet' | 'reference' | 'function' | 'module';
  snippet?: boolean;
  /** Higher sorts first. */
  priority?: number;
  /** Replace only the word under the cursor (child names after a dot) instead of the whole token. */
  wordOnly?: boolean;
}

export interface CompletionContext {
  kind: import('../types').FileKind;
  path: string;
  text: string;
  /** 1-based */
  line: number;
  /** 1-based */
  column: number;
  files: SourceFile[];
}

/** Declarative schema node used for YAML completion + hover. */
export interface SNode {
  doc?: string;
  type?: 'string' | 'bool' | 'int';
  enum?: string[];
  /** Known child keys (a mapping). */
  keys?: Record<string, SNode>;
  /** Any child key (a mapping with user-chosen names). */
  any?: SNode;
  /** A sequence whose items follow this schema. */
  list?: SNode;
  /** Name of a dynamic value source (resolved from the workspace). */
  dyn?: string;
  /** Full-entry snippets offered where this node's children are typed. */
  snippets?: { label: string; body: string; doc?: string }[];
  /** Override the generated key snippet. */
  snippet?: string;
  /** Free suggestions for scalar values (not an enum, but handy). */
  examples?: string[];
}
