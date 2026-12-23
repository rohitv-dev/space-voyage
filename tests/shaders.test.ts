import { describe, expect, it } from 'vitest';

/** A piece of WGSL as Three.js holds it, with the pieces it builds on. */
interface Code { code?: string; includes?: Code[]; functionNode?: Code }

const modules = import.meta.glob<Record<string, Code>>('../src/render/**/*.wgsl.ts', { eager: true });

function codes(node: Code, into: Set<string>): void {
  const { code, includes } = node.functionNode ?? node;
  if (code) into.add(code);
  includes?.forEach((one) => codes(one, into));
}

describe('the shaders', () => {
  it('never declare a variable with the name of an input of its function, which does not compile', () => {
    const all = new Set<string>();
    for (const module of Object.values(modules)) for (const exported of Object.values(module)) codes(exported, all);
    let functions = 0;
    const clashes: string[] = [];
    for (const code of all) {
      // Each function runs to the next one.
      for (const source of code.replace(/\/\/.*$/gm, '').split(/\bfn\s+/).slice(1)) {
        const [, name, inputs, body] = source.match(/^(\w+)\s*\(([^)]*)\)([\s\S]*)$/) ?? [];
        if (!name) continue;
        functions++;
        for (const [, input] of inputs.matchAll(/(\w+)\s*:/g)) {
          if (new RegExp(`\\b(let|var)(<[^>]*>)?\\s+${input}\\b`).test(body)) clashes.push(`${name}: ${input}`);
        }
      }
    }
    expect(functions).toBeGreaterThan(30);
    expect(clashes).toEqual([]);
  });
});
