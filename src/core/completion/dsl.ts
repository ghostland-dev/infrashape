import type { SNode } from './types';

export const str = (doc?: string, extra: Partial<SNode> = {}): SNode => ({ doc, type: 'string', ...extra });
export const bool = (doc?: string): SNode => ({ doc, type: 'bool' });
export const int = (doc?: string): SNode => ({ doc, type: 'int' });
export const en = (doc: string, values: string[]): SNode => ({ doc, enum: values });
export const map = (doc: string, keys: Record<string, SNode>, extra: Partial<SNode> = {}): SNode => ({ doc, keys, ...extra });
export const named = (doc: string, any: SNode, extra: Partial<SNode> = {}): SNode => ({ doc, any, ...extra });
export const list = (doc: string, item: SNode = {}, extra: Partial<SNode> = {}): SNode => ({ doc, list: item, ...extra });
export const strs = (doc: string, extra: Partial<SNode> = {}): SNode => ({ doc, list: {}, ...extra });
export const free = (doc: string): SNode => ({ doc, any: {} });
