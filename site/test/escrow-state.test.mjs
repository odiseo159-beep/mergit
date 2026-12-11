// La parte de p.html (issue #29) que decide si un `BountySettled` de la v4
// cobró de verdad o quedó acreditado esperando un `withdrawTo`. Sin DOM ni red,
// así que se prueba sola.
import { test } from "node:test";
import assert from "node:assert/strict";
import { creditedMap, classifySettlement } from "../media/escrow-state.mjs";

const DEV = "0x23e8541da96158d342477d694274e27639807686";
const OTHER = "0x9999999999999999999999999999999999999999";

test("creditedMap solo mira PaymentCredited, agrupado por bounty", () => {
  const events = [
    { kind: "BountySettled", bountyId: "1" },
    { kind: "PaymentCredited", bountyId: "1", to: DEV.toUpperCase(), amount: "492500000000000" },
    { kind: "PaymentCredited", bountyId: "1", to: OTHER, amount: "7500000000000" },
    { kind: "PaymentCredited", bountyId: "2", to: DEV, amount: "1000" },
  ];
  const m = creditedMap(events);
  assert.equal(m.get("1").length, 2);
  // Se compara en minúsculas: la dirección del evento llega tal cual del explorador.
  assert.equal(m.get("1")[0].to, DEV);
  assert.equal(m.get("2")[0].amount, "1000");
  assert.equal(m.get("3"), undefined);
});

test("creditedMap no revienta sin eventos", () => {
  assert.equal(creditedMap([]).size, 0);
  assert.equal(creditedMap(undefined).size, 0);
});

test("un BountySettled normal, pagado por otro, es paid", () => {
  const credited = creditedMap([]);
  const state = classifySettlement(
    { bountyId: "1", developer: DEV, paidToDeveloper: "492500000000000" },
    { self: false, credited },
  );
  assert.equal(state, "paid");
});

test("un BountySettled que el propio desarrollador financió es self", () => {
  const credited = creditedMap([]);
  const state = classifySettlement(
    { bountyId: "1", developer: DEV, paidToDeveloper: "492500000000000" },
    { self: true, credited },
  );
  assert.equal(state, "self");
});

// El caso del issue: v4 aprueba el pago (`BountySettled`) pero la entrega al
// desarrollador falla y queda en `owed` (`PaymentCredited` por el mismo monto).
test("un pago acreditado al desarrollador, por el mismo monto, es credited aunque no sea self", () => {
  const credited = creditedMap([
    { kind: "PaymentCredited", bountyId: "1", to: DEV, amount: "492500000000000" },
  ]);
  const state = classifySettlement(
    { bountyId: "1", developer: DEV, paidToDeveloper: "492500000000000" },
    { self: false, credited },
  );
  assert.equal(state, "credited");
});

test("credited gana incluso si también era self-funded", () => {
  const credited = creditedMap([
    { kind: "PaymentCredited", bountyId: "1", to: DEV, amount: "492500000000000" },
  ]);
  const state = classifySettlement(
    { bountyId: "1", developer: DEV, paidToDeveloper: "492500000000000" },
    { self: true, credited },
  );
  assert.equal(state, "credited");
});

// Que haya un PaymentCredited en el mismo bounty no basta: tiene que ser a esa
// dirección y por ese monto. Si no, es la comisión la que se acreditó (al
// feeRecipient), no el pago del desarrollador, y este sigue siendo "paid".
test("un PaymentCredited a otra dirección (p.ej. la comisión) no cambia el estado", () => {
  const credited = creditedMap([
    { kind: "PaymentCredited", bountyId: "1", to: OTHER, amount: "7500000000000" },
  ]);
  const state = classifySettlement(
    { bountyId: "1", developer: DEV, paidToDeveloper: "492500000000000" },
    { self: false, credited },
  );
  assert.equal(state, "paid");
});

test("un PaymentCredited de otro bounty no cambia el estado de este", () => {
  const credited = creditedMap([
    { kind: "PaymentCredited", bountyId: "2", to: DEV, amount: "492500000000000" },
  ]);
  const state = classifySettlement(
    { bountyId: "1", developer: DEV, paidToDeveloper: "492500000000000" },
    { self: false, credited },
  );
  assert.equal(state, "paid");
});
