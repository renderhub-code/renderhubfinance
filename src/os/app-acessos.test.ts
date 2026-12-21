import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import { marcasDoApp } from "./app-acessos";

describe("marcas no aplicativo de celular", () => {
  it("mostra só as marcas liberadas para a pessoa", () => {
    const marcas = marcasDoApp(false, [
      { empresa: "union", recurso: "fin.dashboard", nivel: 1 },
      { empresa: "erks", recurso: "fin.lancamentos", nivel: 2 },
      { empresa: "render", recurso: "rh.painel", nivel: 2 },
      { empresa: "noronha", recurso: "fin.dashboard", nivel: 0 },
    ]);
    assert.deepEqual(marcas.map((m) => m.id), ["union", "erks"]);
    assert.deepEqual(marcas.map((m) => [m.caixa, m.lancamentos]), [[true, false], [false, true]]);
  });
  it("quem não tem nada liberado não vê nenhuma marca", () => {
    assert.deepEqual(marcasDoApp(false, []), []);
  });
  it("o administrador vê todas as marcas ativas", () => {
    const todas = marcasDoApp(true, []);
    assert.equal(todas.length, 8);
    assert.ok(todas.every((m) => m.caixa && m.lancamentos));
    assert.deepEqual(marcasDoApp(true, [], new Set(["use-noronha"])).map((m) => m.id), ["noronha"]);
  });
});
