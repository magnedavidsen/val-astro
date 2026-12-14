import path from "path";
import { Internal } from "@valbuild/core";
import { loadValModules } from "./loadValModules";

const fixtureRoot = path.join(__dirname, "..", "test", "astro-imports-fixture");

/*
 * `astro:content` and its siblings are virtual modules: they exist only inside
 * Astro's Vite pipeline, so `require("astro:content")` does not misbehave, it
 * throws while the module is being LOADED — and `val validate`, which loads
 * every module this way, then fails on a project whose site builds fine.
 */
describe("loadValModules with a module that imports from Astro", () => {
  test("loads the module: the imports are stubbed, not resolved", async () => {
    const valModules = loadValModules(fixtureRoot);
    const mod = await valModules.modules[0].def();
    expect(Internal.getSource(mod.default)).toEqual({ title: "Hello" });
  });

  test("using an Astro value says which specifier it came from", async () => {
    const valModules = loadValModules(fixtureRoot);
    const mod: Record<string, unknown> = await valModules.modules[0].def();
    const usesAstro = mod.usesAstro as {
      collection: () => unknown;
      config: () => unknown;
    };
    expect(() => usesAstro.collection()).toThrow(
      "Cannot use 'getCollection' from 'astro:content' in this type of file",
    );
    expect(() => usesAstro.config()).toThrow(
      "Cannot use 'defineConfig' from 'astro/config' in this type of file",
    );
  });
});
