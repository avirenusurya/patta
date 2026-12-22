/**
 * The visitor's list of medicines, and the complaint written from it.
 *
 * Kept in this tab only, and gone when the tab closes: a list of medicines says a lot about
 * someone's health. It has to survive a reload, since saving an AI key reloads the page.
 * It never asks for a name or phone number. The letter leaves blanks for those.
 */
import { PriceBook, rupees, sayDate } from "./price-book.js";

export const NPPA_EMAIL = "monitoring-nppa@gov.in";
export const NPPA_HELPLINE = "1800 111 255";

const STORED = "patta-bill";

const TEXT_FIELDS = {shop: ["the shop", 80], city: ["the city or town", 60], billNumber: ["the bill number", 40]};

export class Bill {
  static MOST_LINES = 25;
  /** Windows cuts email links longer than this. */
  static LONGEST_LINK = 2000;

  /**
   * @param {() => Date} now The clock, so tests can fix the day.
   * @param {Storage | null} store This tab's storage, or null to keep nothing.
   */
  constructor(now = () => new Date(), store = null) {
    this.now = now;
    this.store = store;
    this.lines = [];
    this.nextLine = 1;
    this.version = 0;
    this.details = {shop: "", city: "", billNumber: "", purchaseDate: ""};
    this.letterShown = false;
    this.restore();
  }

  /** Bring back this tab's bill. Each line is checked again, so nothing stored is trusted. */
  restore() {
    let saved = null;
    try {
      saved = JSON.parse(this.store?.getItem(STORED) ?? "null");
    } catch {
      // Storage can be blocked, or hold something else. Start empty.
    }
    if (!Array.isArray(saved?.lines)) {
      return;
    }
    for (const input of saved.lines) {
      this.add(input ?? {});
    }
    if (saved.details) {
      this.write(saved.details);
    }
  }

  save() {
    try {
      this.store?.setItem(STORED, JSON.stringify({
        lines: this.lines.map((line) => line.input),
        details: this.letterShown ? this.details : null,
      }));
    } catch {
      // The bill still works for this visit.
    }
  }

  /** Note a change: a new version for the assistant, and a copy for this tab. */
  changed() {
    this.version += 1;
    this.save();
  }

  /** Today in India, as "2026-12-22". */
  today() {
    return new Intl.DateTimeFormat("en-CA", {timeZone: "Asia/Kolkata"}).format(this.now());
  }

  add(input) {
    const check = PriceBook.check({...input, price: input.price ?? NaN});
    if (!check.ok) {
      return check;
    }
    // An assistant that ran out of time may add the same medicine again. Counting it twice would
    // overstate the complaint.
    const same = this.lines.find(({input: old}) => old.id === input.id && old.quantity === input.quantity && old.price === input.price);
    if (same) {
      return {ok: true, line: same.line, check: same.check, alreadyOnBill: true};
    }
    if (this.lines.length >= Bill.MOST_LINES) {
      return {ok: false, reason: `The list holds ${Bill.MOST_LINES} medicines. Remove one first.`, field: "id"};
    }
    const line = {line: this.nextLine, check, input: {id: input.id, quantity: input.quantity, price: input.price}};
    this.nextLine += 1;
    this.lines.push(line);
    this.changed();
    return {ok: true, line: line.line, check};
  }

  remove(number) {
    const index = this.lines.findIndex((line) => line.line === number);
    if (index < 0) {
      return {ok: false, reason: `There is no line ${number} on the list.`, field: "line"};
    }
    const [removed] = this.lines.splice(index, 1);
    if (!this.above().length) {
      this.letterShown = false;
    }
    this.changed();
    return {ok: true, removed: removed.input};
  }

  above() {
    return this.lines.filter((line) => line.check.paise.over > 0);
  }

  totals() {
    let paid = 0;
    let over = 0;
    for (const {check} of this.lines) {
      paid += check.paise.paid;
      over += check.paise.over;
    }
    return {paid, over};
  }

  /** Read the shop, city, bill number and date. All are optional. */
  checkDetails(input) {
    const details = {};
    for (const [field, [name, most]] of Object.entries(TEXT_FIELDS)) {
      const value = String(input[field] ?? "").replace(/\s+/g, " ").trim();
      if (value.length > most) {
        return {ok: false, reason: `Keep ${name} under ${most} characters.`, field};
      }
      details[field] = value;
    }
    const date = String(input.purchaseDate ?? "").trim();
    if (date) {
      const real = /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(`${date}T00:00:00Z`))
        && new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) === date;
      if (!real) {
        return {ok: false, reason: "Give the date you bought it, such as 2026-12-20.", field: "purchaseDate"};
      }
      if (date > this.today()) {
        return {ok: false, reason: "The date you bought it cannot be in the future.", field: "purchaseDate"};
      }
      if (date < "2026-04-01") {
        return {ok: false, reason: "Patta has the ceilings in force since 1 April 2026. It cannot check a purchase before that.", field: "purchaseDate"};
      }
    }
    details.purchaseDate = date;
    return {ok: true, details};
  }

  write(input) {
    if (!this.above().length) {
      return {ok: false, reason: this.lines.length ? "Nothing on the list is above the limit, so there is nothing to report." : "The list is empty. Check a medicine and add it first.", field: "line"};
    }
    const read = this.checkDetails(input);
    if (!read.ok) {
      return read;
    }
    this.details = read.details;
    this.letterShown = true;
    this.changed();
    return {ok: true};
  }

  subject() {
    const count = this.above().length;
    return `Complaint: ${count === 1 ? "a medicine" : `${count} medicines`} priced above the notified ceiling`;
  }

  /** The complaint, from the list and the details. */
  letter() {
    const {shop, city, billNumber, purchaseDate} = this.details;
    const lines = this.above();
    const text = [
      "To: National Pharmaceutical Pricing Authority (NPPA)",
      `Date: ${sayDate(this.today())}`,
      "",
      `I want to report ${lines.length === 1 ? "a medicine" : `${lines.length} medicines`} priced above the ceiling notified under the Drugs (Prices Control) Order, 2013.`,
      "",
    ];
    lines.forEach(({check}, index) => {
      const {source} = check;
      const revised = source.revisedBy ? `, revised by ${source.revisedBy.order} of ${source.revisedBy.date}` : "";
      text.push(
        `${index + 1}. ${check.medicine}, ${check.form}`,
        `   Price: ${check.price} for ${check.quantityText}`,
        `   Ceiling: ${check.ceiling} (${source.order}, serial ${source.serial}${revised})`,
        `   Highest price with ${check.gstPercent}% GST: ${check.highestLegalPrice}. Above it by: ${check.overBy}`,
        "   Brand, maker and batch number: ____________",
        "",
      );
    });
    text.push(
      `Total above the ceiling: ${rupees(this.totals().over)}`,
      `Shop: ${[shop, city].filter(Boolean).join(", ") || "____________"}`,
      `Bought on: ${purchaseDate ? sayDate(purchaseDate) : "____________"}`,
      `Bill number: ${billNumber || "____________"}`,
      "",
      "I am attaching the bill and photos of the pack. They show the price, maker and batch number.",
      "Please check this and act on it.",
      "",
      "Name: ____________",
      "Phone: ____________",
    );
    return text.join("\n");
  }

  /** The one check before the email draft opens. It changes nothing. */
  checkEmail(expectedVersion) {
    if (!this.letterShown) {
      return {ok: false, reason: "Write the complaint first.", field: "expectedVersion"};
    }
    if (expectedVersion !== this.version) {
      return {ok: false, reason: "The list or the complaint changed since it was read. Read it again.", field: "expectedVersion"};
    }
    if (this.emailLink().length > Bill.LONGEST_LINK) {
      return {ok: false, reason: `The complaint is too long to open as an email. Copy it instead, and paste it into an email to ${NPPA_EMAIL}.`, field: "expectedVersion"};
    }
    return {
      ok: true, to: NPPA_EMAIL, subject: this.subject(),
      medicines: this.above().map(({check}) => `${check.medicine}, ${check.form}: ${check.overBy} above`),
      total: rupees(this.totals().over),
    };
  }

  emailLink() {
    return `mailto:${NPPA_EMAIL}?subject=${encodeURIComponent(this.subject())}&body=${encodeURIComponent(this.letter().replaceAll("₹", "Rs ").replaceAll("\n", "\r\n"))}`;
  }

  /** Everything on the list, as plain data for the assistant. */
  state() {
    const totals = this.totals();
    return {
      version: this.version,
      today: this.today(),
      items: this.lines.map(({line, check}) => ({
        line, medicine: check.medicine, form: check.form, quantity: check.quantityText, price: check.price,
        highestLegalPrice: check.highestLegalPrice, verdict: check.verdict, ...(check.overBy ? {overBy: check.overBy} : {}),
      })),
      totalPaid: rupees(totals.paid),
      totalAboveLimit: rupees(totals.over),
      complaint: this.letterShown ? {...this.details, subject: this.subject(), text: this.letter()} : null,
      howToComplain: {email: NPPA_EMAIL, helpline: NPPA_HELPLINE, note: "Patta cannot send the complaint. The visitor attaches the bill and pack photos and sends it."},
    };
  }
}
