// La v4 puede aprobar un pago y no entregarlo: si la dirección del desarrollador
// rechaza el ETH, el monto queda en `owed` y sale `PaymentCredited`, no un envío.
// `BountySettled` se emite igual, con el mismo `paidToDeveloper` que si hubiera
// llegado. Sin esto, ese pago se lee como cobrado cuando todavía espera un
// `withdrawTo`.
//
// Vive en media/, no dentro de p.html, porque no toca el DOM ni la red: se puede
// probar con datos de ejemplo, sin levantar un navegador.

/**
 * `PaymentCredited` de un escrow, agrupados por bounty.
 * @param {Array<{kind:string, bountyId:string|number, to?:string, amount?:string|number|bigint}>} events
 * @returns {Map<string, Array<{to:string, amount:string}>>}
 */
export function creditedMap(events) {
  const out = new Map();
  for (const e of events ?? []) {
    if (e.kind !== "PaymentCredited") continue;
    const key = String(e.bountyId);
    const list = out.get(key) ?? [];
    list.push({ to: String(e.to ?? "").toLowerCase(), amount: String(e.amount ?? "0") });
    out.set(key, list);
  }
  return out;
}

/**
 * El estado de un `BountySettled`: "credited" si la entrega de ese mismo
 * desarrollador, por el mismo monto, en ese mismo bounty, quedó acreditada en
 * vez de entregada; si no, "self" o "paid" según quién puso el dinero.
 * @param {{bountyId:string|number, developer?:string, paidToDeveloper?:string|number|bigint}} settled
 * @param {{self:boolean, credited:Map<string, Array<{to:string, amount:string}>>}} ctx
 */
export function classifySettlement(settled, { self, credited }) {
  const developer = String(settled.developer ?? "").toLowerCase();
  const amount = String(settled.paidToDeveloper ?? "0");
  const matches = credited.get(String(settled.bountyId)) ?? [];
  const wasCredited = matches.some((c) => c.to === developer && c.amount === amount);
  if (wasCredited) return "credited";
  return self ? "self" : "paid";
}
