// The price rules, checked against amounts worked out by hand and against the tables read
// from the government orders. Run: node --test "tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { CEILINGS } from "../data/ceilings.js";
import { Bill } from "../js/bill.js";
import { PriceBook } from "../js/price-book.js";
import { describeUnit } from "../js/units.js";
import { registerActions as registerShared } from "../bridge/bridge-actions.js";

const read = async (path) => JSON.parse(await readFile(new URL(path, import.meta.url), "utf8"));
const first = (query) => PriceBook.find(query).medicines[0].prices[0];
const names = (query) => PriceBook.find(query).medicines.map((group) => group.medicine);

test("the data has every row of the three orders, and the module matches the public file", async () => {
  assert.deepEqual(CEILINGS, await read("../data/ceilings.json"));
  const count = (id) => CEILINGS.items.filter((item) => item.o === id).map((item) => item.n);
  for (const [id, rows] of [["nlem2022", 767], ["nlem2015", 138], ["nlem2011", 6]]) {
    assert.deepEqual(count(id), Array.from({length: rows}, (_, index) => index + 1), id);
  }
});

test("each price is the one in the table read from the order, or in a later order that changed it", async () => {
  const later = new Map();
  for (const change of await read("../data/source/amendments.json")) {
    for (const row of change.rows) {
      later.set(row.n, {price: row.new, order: change.so});
    }
  }
  assert.equal(later.size, 10);
  for (const id of ["nlem2022", "nlem2015", "nlem2011"]) {
    const table = new Map();
    for (const row of await read(`../data/source/${id}.json`)) {
      const serial = /^\s*(\d+)\.?\s*$/.exec(row[1] || "");
      if (serial && /^[\d,.\s]+$/.test(row[5] || "") && !/[\u0900-\u097f]/.test(row.join(" "))) {
        table.set(Number(serial[1]), Number(row[5].replace(/[,\s]/g, "")));
      }
    }
    for (const item of CEILINGS.items.filter((entry) => entry.o === id)) {
      if (id === "nlem2011" && item.n === 3) {
        assert.equal(item.p, 11.65); // Condoms: a merged cell, read by eye.
        continue;
      }
      const change = id === "nlem2022" ? later.get(item.n) : undefined;
      assert.equal(change ? item.was : item.p, table.get(item.n), `${id} ${item.n}`);
      assert.equal(item.p, change ? change.price : item.p);
    }
  }
});

test("every unit in the orders has a question a person can answer", () => {
  for (const item of CEILINGS.items) {
    const unit = describeUnit(item.u);
    assert.ok(unit.one && unit.many && unit.per > 0 && !/undefined/.test(unit.ask), item.u);
  }
  assert.equal(describeUnit("1 Capusle").many, "capsules");
  assert.equal(describeUnit("500ml Non- Glass").one, "500 ml non-glass bottle or bag");
});

test("the limit is ceiling × quantity + 5% GST, to the paisa", () => {
  // 2.05 × 15 = 30.75; × 1.05 = 32.2875, so ₹32.29 is legal and ₹32.30 is not.
  const at = (price) => PriceBook.check({id: "1575-569", quantity: 15, price});
  assert.equal(at(32.29).verdict, "within the limit");
  assert.equal(at(32.29).overBy, undefined);
  assert.equal(at(32.3).verdict, "above the limit");
  assert.equal(at(32.3).overBy, "₹0.01");
  assert.equal(at(45).ceilingForQuantity, "₹30.75");
  assert.equal(at(45).overBy, "₹12.71");
  assert.equal(at(45).overPercent, 39.4);
  assert.equal(at(45).moneyShouldBuy, 20); // 45 ÷ (32.29 ÷ 15) = 20.9
  // 2.07 × 10 × 1.05 = 21.735, so ₹21.74.
  assert.equal(PriceBook.check({id: "1575-489", quantity: 10}).highestLegalPrice, "₹21.74");
  assert.equal(PriceBook.check({id: "1575-489", quantity: 10}).verdict, undefined);
});

test("enoxaparin is priced per 0.1 ml, so a 0.4 ml syringe is four units", () => {
  // 114.68 × 4 = 458.72; × 1.05 = 481.656, so ₹481.66.
  const check = PriceBook.check({id: "1575-287", quantity: 0.4, price: 500});
  assert.equal(check.ceilingForQuantity, "₹458.72");
  assert.equal(check.highestLegalPrice, "₹481.66");
  assert.equal(check.overBy, "₹18.34");
});

test("products that may not be taxed as medicines are allowed 18%", () => {
  // Nicotine gum 2 mg: 8.80 × 10 = 88.00; × 1.18 = 103.84.
  const gum = PriceBook.check({id: "1575-535", quantity: 10, price: 103.84});
  assert.equal(gum.gstPercent, 18);
  assert.equal(gum.verdict, "within the limit");
});

test("a later order replaces the first price and is named in the source", () => {
  const carboplatin = PriceBook.check({id: "1575-141", quantity: 1, price: 95});
  assert.equal(carboplatin.ceiling, "₹90.74 per ml");
  assert.equal(carboplatin.verdict, "within the limit"); // Over the old ₹60.49.
  assert.equal(carboplatin.source.revisedBy.order, "S.O. 3004(E)");
  // Oxaliplatin's ceiling went down, so the visitor is told to check the date.
  assert.ok(PriceBook.check({id: "1575-562", quantity: 1, price: 2401}).checkFirst.some((text) => text.includes("2 November 2026")));
});

test("bad input is refused with a reason and the field", () => {
  const good = {id: "1575-569", quantity: 15, price: 45};
  for (const [change, field] of [[{id: "nope"}, "id"], [{quantity: 0}, "quantity"], [{quantity: 1.5}, "quantity"], [{quantity: NaN}, "quantity"],
    [{quantity: 100001}, "quantity"], [{price: 0}, "price"], [{price: -4}, "price"], [{price: NaN}, "price"], [{price: 10000001}, "price"]]) {
    const refused = PriceBook.check({...good, ...change});
    assert.equal(refused.ok, false, JSON.stringify(change));
    assert.equal(refused.field, field);
    assert.ok(refused.reason);
  }
  assert.equal(PriceBook.check({...good, quantity: 100000, price: 10000000}).ok, true);
});

test("search finds a medicine as people type it", () => {
  assert.equal(first("Paracetamol Tablets IP 650 mg").id, "1575-569");
  assert.equal(first("paracetmol 650").id, "1575-569");
  assert.equal(first("acetaminophen 650").id, "1575-569");
  assert.equal(first("amoxicillin clavulanic acid 625").form, "Tablet 500 mg + 125 mg");
  assert.equal(first("ceftriaxone 1 g").form, "Powder for Injection 1000 mg");
  assert.deepEqual(names("ORS"), ["Oral Rehydration Salts"]);
  assert.deepEqual(names("vitamin d3 60000"), ["Cholecalciferol"]);
});

test("search says so when the ceiling may not apply", () => {
  // A mix that is not listed must not be checked against one of its ingredients.
  const mix = PriceBook.find("telmisartan amlodipine");
  assert.equal(mix.exact, false);
  assert.match(mix.note, /No single entry has all of those names/);
  const slow = PriceBook.find("metformin sr 500");
  assert.equal(slow.exact, false);
  assert.match(slow.note, /not listed as slow-release/);
  assert.equal(PriceBook.find("metformin sr 1000").exact, true);
  const strength = PriceBook.find("paracetamol 1000 tablet");
  assert.equal(strength.exact, false);
  assert.match(strength.note, /not in that strength/);
  assert.deepEqual(PriceBook.find("dolo 650").medicines, []);
  assert.match(PriceBook.find("dolo 650").note, /not the brand/);
  assert.equal(PriceBook.find("650 mg").ok, false);
});

test("the bill adds up only what is above the limit", () => {
  const bill = new Bill(() => new Date("2026-12-22T06:00:00Z"));
  assert.equal(bill.add({id: "1575-569", quantity: 15, price: 45}).ok, true); // 12.71 above
  assert.equal(bill.add({id: "1575-489", quantity: 10, price: 5}).ok, true); // well within
  assert.equal(bill.add({id: "1575-95", quantity: 1, price: 20}).ok, true); // 13.42 × 1.05 = 14.10, so 5.90 above
  assert.equal(bill.state().totalAboveLimit, "₹18.61");
  assert.equal(bill.state().totalPaid, "₹70.00");
  assert.equal(bill.add({id: "1575-569", quantity: 15}).field, "price");
  assert.equal(bill.remove(99).ok, false);
  assert.equal(bill.remove(1).ok, true);
  assert.equal(bill.state().totalAboveLimit, "₹5.90");
});

test("the complaint needs something to report, and leaves the name and phone blank", () => {
  const bill = new Bill(() => new Date("2026-12-22T06:00:00Z"));
  assert.equal(bill.write({}).ok, false);
  bill.add({id: "1575-489", quantity: 10, price: 5});
  assert.match(bill.write({}).reason, /Nothing on the list is above/);
  bill.add({id: "1575-95", quantity: 1, price: 20});
  for (const purchaseDate of ["2026-12-23", "2026-02-30", "20/12/2026", "2026-03-31"]) {
    assert.equal(bill.write({purchaseDate}).field, "purchaseDate", purchaseDate);
  }
  assert.equal(bill.letterShown, false);
  assert.equal(bill.write({shop: "x".repeat(81)}).field, "shop");
  assert.equal(bill.write({shop: "  City   Medicals ", city: "Chennai", billNumber: "A-12", purchaseDate: "2026-12-22"}).ok, true);
  const letter = bill.letter();
  assert.match(letter, /1\. Benzathine benzylpenicillin, Powder for Injection 6 lac units/);
  assert.match(letter, /serial 95, revised by S\.O\. 2681\(E\) of 27 May 2026/);
  assert.doesNotMatch(letter, /Metformin/);
  assert.match(letter, /Shop: City Medicals, Chennai\nBought on: 22 December 2026\nBill number: A-12/);
  assert.match(letter, /Name: _+\nPhone: _+$/);
  // Removing the last medicine above the limit takes the complaint away too.
  bill.remove(2);
  assert.equal(bill.state().complaint, null);
});

test("a complaint too long for an email link is refused, with a way out", () => {
  const bill = new Bill(() => new Date("2026-12-22T06:00:00Z"));
  for (let index = 0; index < 8; index += 1) {
    bill.add({id: "1575-569", quantity: 15, price: 45 + index});
  }
  bill.write({});
  assert.match(bill.checkEmail(bill.version).reason, /Copy it instead/);
});

test("other sites get the two look-ups, with the same answers, and nothing else", async () => {
  const shared = [];
  await registerShared({register: (definition) => shared.push(definition)});
  assert.deepEqual(shared.map((definition) => definition.name), ["find_medicine", "check_price"]);
  for (const definition of shared) {
    assert.equal(definition.effect, "read");
    assert.equal(definition.availability, "bridge");
  }
  const found = await shared[0].execute({query: "paracetamol 650"});
  const check = await shared[1].execute({id: found.medicines[0].prices[0].id, quantity: 15, price: 45});
  assert.equal(check.overBy, "₹12.71");
  assert.equal(check.paise, undefined);
});

test("the bill survives a reload of its tab, and ignores anything odd in storage", () => {
  const kept = new Map();
  const store = {getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value)};
  const now = () => new Date("2026-12-22T06:00:00Z");
  const bill = new Bill(now, store);
  bill.add({id: "1575-569", quantity: 15, price: 45});
  bill.add({id: "1575-489", quantity: 10, price: 5});
  bill.write({shop: "City Medicals"});
  const again = new Bill(now, store);
  assert.deepEqual({...again.state(), version: 0}, {...bill.state(), version: 0});
  // The letter has no name or phone, so neither does storage.
  assert.deepEqual(Object.keys(JSON.parse([...kept.values()][0])), ["lines", "details"]);
  for (const odd of ["{", "null", "[]", JSON.stringify({lines: [null, {id: "x"}, {id: "1575-569", quantity: -1, price: 2}], details: 4})]) {
    kept.set([...kept.keys()][0], odd);
    assert.deepEqual(new Bill(now, store).lines, []);
  }
});

test("adding the same medicine, quantity and price again does not count it twice", () => {
  const bill = new Bill(() => new Date("2026-12-22T06:00:00Z"));
  const first = bill.add({id: "1575-83", quantity: 3, price: 150});
  const {version} = bill;
  const again = bill.add({id: "1575-83", quantity: 3, price: 150});
  assert.equal(again.alreadyOnBill, true);
  assert.equal(again.line, first.line);
  assert.equal(bill.version, version);
  assert.equal(bill.state().totalAboveLimit, "₹73.95");
  assert.equal(bill.add({id: "1575-83", quantity: 6, price: 300}).alreadyOnBill, undefined);
  assert.equal(bill.lines.length, 2);
});
