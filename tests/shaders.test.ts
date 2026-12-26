import { describe, expect, it } from 'vitest';

/** A piece of WGSL as Three.js holds it, with the pieces it builds on. */
interface Code { code?: string; includes?: Code[]; functionNode?: Code }

const modules = import.meta.glob<Record<string, Code>>('../src/render/**/*.wgsl.ts', { eager: true });

function codes(node: Code, into: Set<string>): void {
  const { code, includes } = node.functionNode ?? node;
  if (code) into.add(code);
  includes?.forEach((one) => codes(one, into));
}

/** WGSL's reserved words (https://www.w3.org/TR/WGSL/#reserved-words). Chrome refuses them as names; naga lets some through. */
const RESERVED = new Set(`
    NULL Self abstract active alignas alignof as asm asm_fragment async attribute auto await become cast catch class co_await
    co_return co_yield coherent column_major common compile compile_fragment concept const_cast consteval constexpr constinit crate
    debugger decltype delete demote demote_to_helper do dynamic_cast enum explicit export extends extern external fallthrough
    filter final finally friend from fxgroup get goto groupshared highp impl implements import inline instanceof interface layout
    lowp macro macro_rules match mediump meta mod module move mut mutable namespace new nil noexcept noinline nointerpolation
    non_coherent noncoherent noperspective null nullptr of operator package packoffset partition pass patch pixelfragment precise
    precision premerge priv protected pub public readonly ref regardless register reinterpret_cast require resource restrict self
    set shared sizeof smooth snorm static static_assert static_cast std subroutine super target template this thread_local throw
    trait try type typedef typeid typename typeof union unless unorm unsafe unsized use using varying virtual volatile wgsl where
    with writeonly yield
`.trim().split(/\s+/));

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

  it('read a 32-bit table only through tableSample, as many phones cannot filter one', () => {
    const all = new Set<string>();
    for (const module of Object.values(modules)) for (const exported of Object.values(module)) codes(exported, all);
    expect([...all].filter((code) => /textureSample\w*\(\s*(lut|lens)\b/.test(code))).toEqual([]);
  });

  it('never give anything a name that WGSL reserves', () => {
    const all = new Set<string>();
    for (const module of Object.values(modules)) for (const exported of Object.values(module)) codes(exported, all);
    const taken: string[] = [];
    let names = 0;
    for (const code of all) {
      const bare = code.replace(/\/\/.*$/gm, '');
      // What is declared by a keyword, and what is followed by its type: struct members and inputs.
      const declared = [
        ...bare.matchAll(/\b(?:let|var(?:<[^>]*>)?|const|override|fn|struct|alias)\s+(\w+)/g),
        ...bare.matchAll(/[({,]\s*(?:@\w+(?:\([^)]*\))?\s*)*(\w+)\s*:/g),
      ];
      names += declared.length;
      for (const [, name] of declared) if (RESERVED.has(name)) taken.push(name);
    }
    expect(names).toBeGreaterThan(500);
    expect(taken).toEqual([]);
  });
});
