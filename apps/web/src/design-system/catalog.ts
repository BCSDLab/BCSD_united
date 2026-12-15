import { examples } from './examples';
import type { Category } from './examples';
import { newExamples } from './newExamples';
import { sharedExamples } from './sharedExamples';

export const catalogEntries = [...examples, ...sharedExamples, ...newExamples];
export const catalogCategories = ['입력', '탐색', '피드백', '오버레이', '표시'] as const satisfies readonly Category[];
