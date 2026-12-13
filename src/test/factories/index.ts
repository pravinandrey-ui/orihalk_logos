/** Единственный вход в фабрики: и Playwright, и Vitest импортируют только отсюда. */
export { nextId, resetFactoryIds } from './ids';
export { TEST_NOW, emptyEntities, makeBook, makeChapter, makeVersion } from './book';
export { makeStage, makePipeline } from './pipeline';
export { makeAgentConfig } from './agents';
