import assert from "node:assert/strict";
import { createContext, SourceTextModule, SyntheticModule } from "node:vm";

// 単一モジュール用。各ケースに独立した環境を作り、指定した依存だけを渡す。
export async function loadWithMocks(source, dependencies, globals) {
  const context = createContext({ ...globals });
  const module = new SourceTextModule(source, { context });
  await module.link((specifier) => {
    assert.ok(
      Object.hasOwn(dependencies, specifier),
      `Unexpected dependency: ${specifier}`
    );
    const values = dependencies[specifier];
    return new SyntheticModule(
      Object.keys(values),
      function () {
        for (const [name, value] of Object.entries(values)) {
          this.setExport(name, value);
        }
      },
      { context }
    );
  });
  await module.evaluate();
  return module.namespace;
}
