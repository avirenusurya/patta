/**
 * The page: the price form, the bill and the complaint.
 *
 * The buttons and the assistant call the same methods here, so both follow one set of rules.
 * Methods that change something return {ok: false, reason, field} when they refuse, and never
 * move focus: only the page's own handlers do.
 */
import { Bill, NPPA_EMAIL } from "./bill.js";
import { PriceBook, rupees } from "./price-book.js";
import { Strip } from "./strip.js";

const $ = (id) => document.getElementById(id);

function make(tag, className = "", text = "") {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  return element;
}

/** The strip shown before anyone types: a made-up price against a real ceiling. */
const EXAMPLE = {id: "1575-569", quantity: 15, price: 45};

export class App {
  /** The one page object, shared by the forms and the assistant. */
  static page = null;
  /** Tests replace this, so no mail app opens. */
  static openLink = (url) => {
    window.location.href = url;
  };

  constructor(now) {
    this.bill = new Bill(now, App.tabStorage());
    this.chosen = null;
    this.checked = null;
  }

  static ALREADY_ON_BILL = "This is already on the bill, so it was not added again. For two purchases, enter the total quantity and price.";

  /** This tab's storage, or null where the browser blocks it. */
  static tabStorage() {
    try {
      return globalThis.sessionStorage ?? null;
    } catch {
      return null;
    }
  }

  static start(now) {
    App.page = new App(now);
    App.page.listen();
    App.page.showExample();
    App.page.showDetails();
    App.page.showBill();
    $("price-count").textContent = PriceBook.size.toLocaleString("en-IN");
    $("network-url").textContent = new URL("patta_assistant", document.baseURI).href;
    return App.page;
  }

  // ---- What the assistant and the buttons share ----

  /** Everything the visitor has on the page, as plain data. */
  getState() {
    return {
      checkOnPage: this.checked ? App.forAgent(this.checked) : null,
      bill: this.bill.state(),
    };
  }

  /** A check without the paise the page draws with. */
  static forAgent(check) {
    const {paise, ...facts} = check;
    return facts;
  }

  addToBill(input) {
    const added = this.bill.add(input);
    if (!added.ok) {
      return added;
    }
    this.showBill();
    return {
      ok: true,
      line: added.line,
      ...(added.alreadyOnBill ? {note: App.ALREADY_ON_BILL} : {}),
      check: App.forAgent(added.check),
      bill: this.bill.state(),
    };
  }

  removeFromBill(line) {
    const removed = this.bill.remove(line);
    if (!removed.ok) {
      return removed;
    }
    this.showBill();
    // What was removed, so it can be added again.
    return {ok: true, removed: removed.removed, bill: this.bill.state()};
  }

  writeComplaint(input) {
    const written = this.bill.write(input);
    if (!written.ok) {
      return written;
    }
    this.showDetails();
    this.showBill();
    return {ok: true, bill: this.bill.state()};
  }

  /** Put the complaint's details in its form. */
  showDetails() {
    const {shop, city, billNumber, purchaseDate} = this.bill.details;
    $("shop").value = shop;
    $("city").value = city;
    $("bill-number").value = billNumber;
    $("purchase-date").value = purchaseDate;
  }

  checkEmail(expectedVersion) {
    return this.bill.checkEmail(expectedVersion);
  }

  openEmail(expectedVersion) {
    const check = this.bill.checkEmail(expectedVersion);
    if (!check.ok) {
      return check;
    }
    App.openLink(this.bill.emailLink());
    $("letter-status").textContent = `Your email app should now show a draft to ${NPPA_EMAIL}. Nothing is sent until you send it.`;
    return {ok: true, to: check.to, subject: check.subject, note: "A draft opened in the visitor's email app, if they have one set up. Nothing was sent. They add the bill, pack photos, name and phone, then send it."};
  }

  // ---- The price form ----

  listen() {
    $("medicine").addEventListener("input", () => this.search());
    $("change-medicine").addEventListener("click", () => {
      this.choose(null);
      $("medicine").focus();
    });
    $("try-example").addEventListener("click", () => this.fillExample());
    $("quantity").addEventListener("input", () => this.preview());
    $("price").addEventListener("input", () => this.preview());
    $("price-form").addEventListener("submit", (event) => {
      event.preventDefault();
      this.submitCheck();
    });
    $("add-to-bill").addEventListener("click", () => {
      const {id, quantity} = this.checked;
      const added = this.addToBill({id, quantity, price: this.checked.paise.paid / 100});
      $("add-status").textContent = added.ok ? added.note ?? "Added to your bill below." : added.reason;
    });
    $("complaint-form").addEventListener("submit", (event) => {
      event.preventDefault();
      this.submitComplaint();
    });
    $("copy-letter").addEventListener("click", () => this.copyLetter());
    $("email-letter").addEventListener("click", () => {
      const opened = this.openEmail(this.bill.version);
      if (!opened.ok) {
        $("letter-status").textContent = opened.reason;
      }
    });
  }

  /** Show the medicines that match what is typed so far. */
  search() {
    const list = $("matches");
    const note = $("match-note");
    const text = $("medicine").value.trim();
    list.replaceChildren();
    note.textContent = "";
    this.setError("medicine", "");
    if (text.length < 3) {
      list.hidden = true;
      return;
    }
    const found = PriceBook.find(text);
    if (!found.ok) {
      note.textContent = found.reason;
      list.hidden = true;
      return;
    }
    note.textContent = found.note || "";
    for (const {medicine, prices} of found.medicines) {
      const group = make("li", "match-group");
      const inner = make("ul", "match-prices");
      for (const price of prices) {
        const item = make("li");
        const button = make("button", "match");
        button.type = "button";
        button.append(make("span", "match-form", price.form), make("span", "match-price", price.ceiling));
        button.setAttribute("aria-label", `${medicine}, ${price.form}, ceiling ${price.ceiling}`);
        button.addEventListener("click", () => {
          this.choose(price.id);
          $("quantity").focus();
        });
        item.append(button);
        inner.append(item);
      }
      group.append(make("p", "match-name", medicine), inner);
      list.append(group);
    }
    if (found.more) {
      list.append(make("li", "match-more", `${found.more} more. Add the strength to narrow it down, such as “${text} 500”.`));
    }
    list.hidden = found.medicines.length === 0;
  }

  /** Pick one official entry, or none to search again. */
  choose(id) {
    this.chosen = id ? PriceBook.entry(id) : null;
    const entry = this.chosen;
    $("search-box").hidden = Boolean(entry);
    $("chosen-box").hidden = !entry;
    this.setError("medicine", "");
    if (entry) {
      $("chosen-name").textContent = entry.medicine;
      $("chosen-form").textContent = entry.form;
      $("chosen-ceiling").textContent = `Ceiling ${entry.ceiling}`;
      $("quantity-label").textContent = entry.unit.ask;
      $("quantity-hint").textContent = entry.unit.hint;
    } else {
      $("medicine").value = "";
      this.search();
      $("quantity-label").textContent = "How many tablets for that price?";
      $("quantity-hint").textContent = "Count the whole amount you paid for.";
    }
    this.preview();
  }

  fillExample() {
    this.choose(EXAMPLE.id);
    $("quantity").value = String(EXAMPLE.quantity);
    $("price").value = String(EXAMPLE.price);
    this.preview();
  }

  readForm() {
    const number = (id) => {
      const text = $(id).value.replace(/[₹,\s]/g, "");
      return text === "" ? NaN : Number(text);
    };
    return {id: this.chosen ? this.chosen.id : "", quantity: number("quantity"), price: number("price")};
  }

  /** Show the verdict as soon as the form is complete. Say nothing about mistakes yet. */
  preview() {
    this.setError("quantity", "");
    this.setError("price", "");
    $("add-status").textContent = "";
    const check = PriceBook.check(this.readForm());
    if (check.ok) {
      this.showCheck(check);
    } else if (this.checked) {
      this.showExample();
    }
  }

  submitCheck() {
    const check = PriceBook.check(this.readForm());
    for (const field of ["medicine", "quantity", "price"]) {
      this.setError(field, "");
    }
    if (!check.ok) {
      const field = check.field === "id" ? "medicine" : check.field;
      this.setError(field, check.reason);
      $(field).focus();
      return;
    }
    this.showCheck(check);
    $("verdict").focus();
  }

  setError(field, message) {
    $(`${field}-error`).textContent = message;
    if (message) {
      $(field).setAttribute("aria-invalid", "true");
    } else {
      $(field).removeAttribute("aria-invalid");
    }
  }

  // ---- The strip ----

  showExample() {
    this.checked = null;
    this.drawCheck(PriceBook.check(EXAMPLE), true);
  }

  showCheck(check) {
    this.checked = check;
    this.drawCheck(check, false);
  }

  drawCheck(check, example) {
    const above = check.paise.over > 0;
    $("result").className = `foil ${above ? "is-above" : "is-within"}`;
    $("example-tag").hidden = !example;
    $("add-to-bill").hidden = example;
    $("foil-print").textContent = `${check.medicine} ${check.form}  ·  `.toUpperCase().repeat(12);
    $("figure").replaceChildren(Strip.draw(check));
    $("verdict").textContent = above ? `${check.overBy} above the legal limit` : "Within the legal limit";
    $("limit-line").textContent = `The most a shop may charge for ${check.quantityText} is ${check.highestLegalPrice}, tax included. ${example ? "Here it cost" : "You entered"} ${check.price}.`;
    $("overprint").textContent = `Max. legal price ${check.highestLegalPrice} for ${check.quantityText}, incl. ${check.gstPercent}% GST`;
    $("check-first").hidden = !above;
    $("check-first-list").replaceChildren(...check.checkFirst.map((text) => make("li", "", text)));
    const {source} = check;
    $("source-text").textContent = `Ceiling ${check.ceiling} before tax. ${source.order}, serial ${source.serial}, page ${source.page}, dated ${source.orderDate}.`
      + (source.revisedBy ? ` Revised from ${source.revisedBy.oldCeiling} by ${source.revisedBy.order} on ${source.revisedBy.date}.` : "");
    const link = $("source-link");
    link.href = source.revisedBy ? source.revisedBy.url : `${source.url}#page=${source.page}`;
    link.textContent = `Open ${source.revisedBy ? source.revisedBy.order : source.order} (PDF)`;
  }

  // ---- The bill and the complaint ----

  showBill() {
    const {lines} = this.bill;
    const body = $("bill-rows");
    body.replaceChildren();
    for (const {line, check} of lines) {
      const row = make("tr", check.overBy ? "is-above" : "is-within");
      const name = make("th", "", `${check.medicine}, ${check.form}`);
      name.setAttribute("scope", "row");
      const remove = make("button", "plain", "Remove");
      remove.type = "button";
      remove.setAttribute("aria-label", `Remove ${check.medicine}, ${check.form}`);
      remove.addEventListener("click", () => {
        this.removeFromBill(line);
        $("bill-title").focus();
      });
      const last = make("td", "bill-remove");
      last.append(remove);
      const cells = [["Quantity", check.quantityText], ["Price", check.price], ["Highest legal", check.highestLegalPrice], ["Above limit", check.overBy || "None"]]
        .map(([label, text]) => {
          const cell = make("td", "", text);
          cell.dataset.label = label;
          return cell;
        });
      row.append(name, ...cells, last);
      body.append(row);
    }
    const totals = this.bill.totals();
    const above = this.bill.above().length;
    $("bill-empty").hidden = lines.length > 0;
    $("bill-table").hidden = lines.length === 0;
    $("bill-total").textContent = above
      ? `${rupees(totals.over)} above the legal limit, on ${above} of ${lines.length} ${lines.length === 1 ? "medicine" : "medicines"}.`
      : "Nothing on this bill is above the limit.";
    $("bill-total").className = above ? "bill-total is-above" : "bill-total";
    $("bill-total").hidden = lines.length === 0;
    $("complaint-form").hidden = above === 0;
    $("letter-box").hidden = !this.bill.letterShown;
    $("letter").textContent = this.bill.letterShown ? this.bill.letter() : "";
    $("letter-status").textContent = "";
  }

  submitComplaint() {
    const fields = {shop: "shop", city: "city", billNumber: "bill-number", purchaseDate: "purchase-date"};
    const input = {};
    for (const [name, id] of Object.entries(fields)) {
      input[name] = $(id).value;
    }
    const written = this.writeComplaint(input);
    $("complaint-error").textContent = written.ok ? "" : written.reason;
    if (written.ok) {
      $("letter").focus();
    } else if (fields[written.field]) {
      $(fields[written.field]).focus();
    }
  }

  async copyLetter() {
    try {
      await navigator.clipboard.writeText(this.bill.letter());
      $("letter-status").textContent = "Copied.";
    } catch {
      $("letter-status").textContent = "Your browser did not allow copying. Select the text above and copy it.";
    }
  }
}

App.start();
