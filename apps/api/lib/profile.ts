// Re-export the shared profile package by relative path so Vercel's Node builder compiles it
// (it does not transpile TypeScript that lives in node_modules / workspace symlinks).
export * from '../../../packages/profile/src/index.js';
