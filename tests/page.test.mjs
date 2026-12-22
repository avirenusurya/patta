// The page's own form and buttons, on a stand-in DOM.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { StubDocument } from "./stub_document.mjs";

globalThis.document = StubDocument.fromHtml(await readFile(new URL("../index.html", import.meta.url), "utf8"), "http://localhost:8080/");
const { PriceBook } = await import("../js/price-book.js");
const { App } = await import("../js/page.js");
App.page.bill.now = () => new Date("2026-12-22T06:00:00Z");
const $ = (id) => document.getElementById(id);
const type = (id, value) => {
  $(id).value = value;
  $(id).dispatch("input");
};

test("the page opens on an example that is marked as one", () => {
  assert.equal($("example-tag").hidden, false);
  assert.equal($("verdict").textContent, "₹12.71 above the legal limit");
  assert.equal(App.page.getState().checkOnPage, null);
  assert.equal($("add-to-bill").hidden, true);
});

test("typing, choosing and pricing shows the verdict and the missing tablets", () => {
  type("medicine", "amoxicillin clavulanic acid 625");
  const button = $("matches").querySelector("button");
  button.dispatch("click");
  assert.equal($("chosen-name").textContent, "Amoxicillin + Clavulanic acid");
  type("quantity", "10");
  type("price", "₹ 260");
  // 18.74 × 10 × 1.05 = 196.77, so 63.23 above. The money buys 13 tablets.
  assert.equal($("verdict").textContent, "₹63.23 above the legal limit");
  assert.equal($("example-tag").hidden, true);
  const [got, lost, caption] = $("figure").children[0].children;
  assert.equal(got.children.length, 10);
  assert.equal(lost.children.length, 3);
  assert.equal(caption.textContent, "Money for 13 tablets. You got only 10.");
});

test("submitting with a mistake names the field and keeps the bill as it was", () => {
  type("price", "");
  $("price-form").dispatch("submit");
  assert.equal($("price-error").textContent, "Enter the price in rupees, such as 45.50.");
  assert.equal($("price").getAttribute("aria-invalid"), "true");
  assert.equal(App.page.bill.lines.length, 0);
  type("price", "260");
  assert.equal($("price-error").textContent, "");
});

test("the button and the assistant's action store the same line", () => {
  $("add-to-bill").dispatch("click");
  const byHand = App.page.getState().bill.items[0];
  // The same medicine again is one purchase, not two, whoever adds it.
  const again = App.page.addToBill({id: "1575-50", quantity: 10, price: 260});
  assert.equal(again.note, App.ALREADY_ON_BILL);
  $("add-to-bill").dispatch("click");
  assert.equal($("add-status").textContent, App.ALREADY_ON_BILL);
  assert.equal($("bill-rows").children.length, 1);
  App.page.removeFromBill(byHand.line);
  const added = App.page.addToBill({id: "1575-50", quantity: 10, price: 260});
  assert.equal(added.note, undefined);
  assert.deepEqual({...added.bill.items[0], line: 0}, {...byHand, line: 0});
  // The assistant gets the whole check back, so it need not ask again.
  assert.deepEqual(added.check, App.forAgent(PriceBook.check({id: "1575-50", quantity: 10, price: 260})));
  assert.equal($("bill-rows").children.length, 1);
  assert.equal($("complaint-form").hidden, false);
});

test("the complaint form and the assistant's action write the same letter", () => {
  $("shop").value = "City Medicals";
  $("city").value = "Chennai";
  $("bill-number").value = "77";
  $("purchase-date").value = "2026-12-20";
  $("complaint-form").dispatch("submit");
  const byHand = $("letter").textContent;
  assert.match(byHand, /Shop: City Medicals, Chennai/);
  App.page.writeComplaint({});
  assert.match($("letter").textContent, /Shop: _+/);
  assert.equal($("shop").value, "");
  App.page.writeComplaint({shop: "City Medicals", city: "Chennai", billNumber: "77", purchaseDate: "2026-12-20"});
  assert.equal($("letter").textContent, byHand);
});

test("a refused complaint leaves the last one on the page", () => {
  const before = document.snapshot();
  assert.equal(App.page.writeComplaint({purchaseDate: "2027-01-01"}).ok, false);
  assert.deepEqual(document.snapshot(), before);
});

test("removing every line empties the bill and hides the complaint", () => {
  for (const button of $("bill-rows").querySelectorAll("button")) {
    button.dispatch("click");
  }
  assert.equal($("bill-table").hidden, true);
  assert.equal($("bill-empty").hidden, false);
  assert.equal($("complaint-form").hidden, true);
  assert.equal($("letter-box").hidden, true);
});
