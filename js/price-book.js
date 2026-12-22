/**
 * The price rules: search the official ceilings, and work out the highest legal price.
 *
 * Nothing here touches the page or an AI model, so the form, the assistant, other sites'
 * assistants (through the bridge) and the tests all get the same answer.
 */
import { CEILINGS } from "../data/ceilings.js";
import { describeUnit, sayQuantity } from "./units.js";

/** Tax the seller may add on top of the ceiling. */
export const GST = 5;
/**
 * Some listed products may be taxed as something other than a medicine, at 18%. Patta uses the
 * higher rate for these, so it never calls a legal price illegal because of tax.
 */
export const GST_HIGH = 18;
const HIGH_TAX = /^(nicotine|nitrous oxide|oxygen|ethyl alcohol|glutaraldehyde|hydrogen peroxide|potassium permanganate|chlorhexidine|methylrosanilinium|water for injection|haemodialysis|peritoneal|glycerin)/i;

/** Other names people and packs use for a medicine in the orders. */
const ALSO_CALLED = [
  ["acetaminophen", "paracetamol"], ["frusemide", "furosemide"], ["norepinephrine", "noradrenaline"],
  ["epinephrine", "adrenaline"], ["albuterol", "salbutamol"], ["lidocaine", "lignocaine"],
  ["thyroxine", "levothyroxine"], ["amoxycillin", "amoxicillin"], ["aciclovir", "acyclovir"],
  ["ciclosporin", "cyclosporine"], ["valproic acid", "valproate"], ["divalproex", "valproate"],
  ["cotrimoxazole", "co-trimoxazole"], ["glycerol trinitrate", "glyceryl trinitrate"],
  ["nitroglycerin", "glyceryl trinitrate"], ["vitamin d3", "cholecalciferol"], ["vitamin d", "cholecalciferol"],
  ["vitamin b1", "thiamine"], ["vitamin b2", "riboflavin"], ["vitamin b6", "pyridoxine"], ["ors", "oral rehydration salts"],
  ["normal saline", "sodium chloride"], ["saline", "sodium chloride"], ["dextrose", "glucose"], ["isabgol", "ispaghula"], ["psyllium", "ispaghula"],
  ["phenobarbital", "phenobarbitone"], ["thiopental", "thiopentone"], ["rifampin", "rifampicin"],
  ["cyclosporin a", "cyclosporine"], ["sulfamethoxazole", "sulphamethoxazole"], ["benzhexol", "trihexyphenidyl"],
  ["cytarabine", "cytosine arabinoside"], ["tretinoin", "all-trans retinoic acid"], ["dactinomycin", "actinomycin d"],
  ["hydroxycarbamide", "hydroxyurea"], ["leucovorin", "calcium folinate"], ["meperidine", "pethidine"],
];
/** Words in a search that describe the pack, not the medicine. */
const FORM_WORDS = {
  tablet: "tablet", tablets: "tablet", tab: "tablet", tabs: "tablet",
  capsule: "capsule", capsules: "capsule", cap: "capsule", caps: "capsule",
  injection: "injection", inj: "injection", vial: "injection", ampoule: "injection",
  syrup: "liquid", suspension: "liquid", liquid: "liquid", oral: "oral",
  cream: "cream", ointment: "ointment", gel: "gel", lotion: "lotion", drops: "drops", drop: "drops",
  inhaler: "inhalation", inhalation: "inhalation", respules: "respirator", nebulizer: "nebulizer",
  suppository: "suppository", spray: "spray", sr: "release", xr: "release", er: "release", cr: "release",
  mr: "release", modified: "release", release: "release", powder: "powder", eye: "eye",
};
const IGNORED = new Set(["ip", "bp", "usp", "mg", "mcg", "ml", "gm", "g", "iu", "of", "the", "and", "with", "strip", "price", "for",
  "in", "mrp", "rs", "a", "is", "medicine", "bottle", "pack", "what", "ka", "ki", "per", "percent"]);
/** A pack size in the unit column, such as "500ml", but not the 1 in "1 Vial". */
const PACK_AMOUNT = /\d{2,}\s*ml/i;
const NUMBER = /^\d+(\.\d+)?$/;
const SLOW_RELEASE = /release|extended|sustained|enteric/i;

const ORDERS = new Map(CEILINGS.orders.map((order) => [order.id, order]));
const DATES = new Intl.DateTimeFormat("en-IN", {day: "numeric", month: "long", year: "numeric", timeZone: "UTC"});

/** Say a date such as "2026-03-25" as "25 March 2026". */
export function sayDate(iso) {
  return DATES.format(new Date(`${iso}T00:00:00Z`));
}

/** Say an amount in paise as rupees, such as "₹1,912.02". */
export function rupees(paise) {
  return `₹${(paise / 100).toLocaleString("en-IN", {minimumFractionDigits: 2, maximumFractionDigits: 2})}`;
}

/** "Paracetamol" becomes "paracetamol", but "BCG vaccine" stays as it is. */
function midSentence(name) {
  return /^[A-Z][a-z]/.test(name) ? name[0].toLowerCase() + name.slice(1) : name;
}

function wordsOf(text) {
  return text.toLowerCase().replace(/(\d),(?=\d)/g, "$1").replace(/(\d)([a-z])/g, "$1 $2").replace(/([a-z])(\d)/g, "$1 $2")
    .split(/[^a-z0-9.]+/).map((word) => word.replace(/^\.+|\.+$/g, "")).filter(Boolean);
}

/** True when two words differ by at most `limit` typing slips. */
function isNear(a, b, limit) {
  if (Math.abs(a.length - b.length) > limit) {
    return false;
  }
  let row = Array.from({length: b.length + 1}, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= b.length; j += 1) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    row = next;
  }
  return row[b.length] <= limit;
}

/** How well a searched word fits a medicine's name: 3 the same, 2 its start, 1 a likely slip. */
function fit(word, nameWords) {
  let best = 0;
  for (const name of nameWords) {
    if (name === word) {
      return 3;
    }
    if (word.length >= 3 && name.startsWith(word)) {
      best = Math.max(best, 2);
    } else if (word.length >= 5 && isNear(word, name.slice(0, Math.max(word.length, name.length)), word.length >= 8 ? 2 : 1)) {
      best = Math.max(best, 1);
    }
  }
  return best;
}

/** One official price, ready to search and to show. */
class Entry {
  constructor(row) {
    this.row = row;
    const order = ORDERS.get(row.o);
    this.id = `${/\d+/.exec(order.so)[0]}-${row.n}`;
    this.medicine = row.m;
    this.form = row.f || "As sold";
    this.unit = describeUnit(row.u);
    this.paise = Math.round(row.p * 100);
    this.gst = HIGH_TAX.test(row.m) ? GST_HIGH : GST;
    this.order = order;
    this.change = row.a ? ORDERS.get(row.a) : null;
    this.nameWords = wordsOf(row.m);
    this.formText = row.f.toLowerCase().replace(/(\d),(?=\d)/g, "$1");
    this.ingredients = row.m.split(" + ").length;
    this.numbers = Entry.numbersIn(`${this.formText} ${PACK_AMOUNT.exec(row.u)?.[0] || ""}`, this.ingredients);
  }

  /**
   * The numbers a pack may print for this strength. A 500 mg + 125 mg tablet is often sold as
   * "625", and 1000 mg as "1 g".
   */
  static numbersIn(text, ingredients) {
    const numbers = new Set((text.match(/\d+(\.\d+)?/g) || []).map((number) => String(Number(number))));
    const strengths = [];
    for (const [, amount, measure] of text.matchAll(/(\d+(?:\.\d+)?)\s*(mg|g|gm)\b/g)) {
      const mg = Number(amount) * (measure === "mg" ? 1 : 1000);
      strengths.push(mg);
      numbers.add(String(mg));
      if (mg >= 1000) {
        numbers.add(String(mg / 1000));
      }
    }
    if (ingredients > 1 && strengths.length === ingredients) {
      numbers.add(String(strengths.reduce((sum, mg) => sum + mg, 0)));
    }
    return numbers;
  }

  /** The ceiling in words, such as "₹2.05 per tablet". */
  get ceiling() {
    return `${rupees(this.paise)} per ${this.unit.one}`;
  }

  /** Where the price comes from, for people and for the assistant. */
  get source() {
    const place = {
      order: this.order.so, orderDate: sayDate(this.order.date), serial: this.row.n,
      page: this.row.pg, url: this.order.url, inForceSince: sayDate(this.order.effective),
    };
    if (this.change) {
      place.revisedBy = {
        order: this.change.so, date: sayDate(this.change.date), url: this.change.url,
        oldCeiling: rupees(Math.round(this.row.was * 100)),
      };
    }
    return place;
  }

  /** The facts a list of matches shows. */
  summary() {
    return {id: this.id, form: this.form, ceiling: this.ceiling, countIn: this.unit.many};
  }
}

const ENTRIES = CEILINGS.items.map((row) => new Entry(row));
const BY_ID = new Map(ENTRIES.map((entry) => [entry.id, entry]));

export class PriceBook {
  static LARGEST_QUANTITY = 100000;
  static LARGEST_PRICE = 10000000;

  static get size() {
    return ENTRIES.length;
  }

  static get orders() {
    return CEILINGS.orders;
  }

  static entry(id) {
    return BY_ID.get(String(id)) || null;
  }

  /**
   * Find medicines by the generic name on the strip, with or without a strength or form.
   *
   * @param {string} query Such as "paracetamol 650" or "amoxicillin clavulanic acid tablet".
   * @param {number} limit The most prices to return.
   * @returns {{ok: boolean, medicines?: object[], more?: number, exact?: boolean, note?: string, reason?: string}}
   */
  static find(query, limit = 40) {
    let text = ` ${String(query).toLowerCase().replace(/\s+/g, " ").trim()} `;
    for (const [other, listed] of ALSO_CALLED) {
      if (!text.includes(` ${listed} `)) {
        text = text.replaceAll(` ${other} `, ` ${listed} `);
      }
    }
    const names = [];
    const forms = [];
    const numbers = [];
    for (const word of wordsOf(text)) {
      if (NUMBER.test(word)) {
        numbers.push(String(Number(word)));
      } else if (Object.hasOwn(FORM_WORDS, word)) {
        forms.push(FORM_WORDS[word]);
      } else if (!IGNORED.has(word)) {
        names.push(word);
      }
    }
    if (!names.length) {
      return {ok: false, reason: "Type the generic name printed on the pack, such as paracetamol. It is often in smaller letters near the brand name.", field: "query"};
    }
    let found = [];
    for (const entry of ENTRIES) {
      let matched = 0;
      let score = 0;
      for (const word of names) {
        const points = fit(word, entry.nameWords);
        matched += points > 0 ? 1 : 0;
        score += points;
      }
      if (matched) {
        found.push({entry, matched, score});
      }
    }
    if (!found.length) {
      return {ok: true, medicines: [], more: 0, exact: false, note: PriceBook.NOT_LISTED};
    }
    const most = Math.max(...found.map((hit) => hit.matched));
    const whole = most === names.length;
    found = found.filter((hit) => hit.matched === most);
    // A likely slip counts only when no name fits as typed.
    const best = Math.max(...found.map((hit) => hit.score));
    if (best >= 2 * most) {
      found = found.filter((hit) => hit.score >= 2 * most);
    }
    let strengthMissing = false;
    if (numbers.length) {
      const fits = found.filter((hit) => numbers.every((number) => hit.entry.numbers.has(number)));
      if (fits.length) {
        found = fits;
      } else {
        strengthMissing = true;
      }
    }
    // Each kind on its own: "tablet sr" keeps the tablets even when none is slow-release.
    let releaseMissing = false;
    for (const form of new Set(forms)) {
      const fits = found.filter((hit) => hit.entry.formText.includes(form));
      if (fits.length) {
        found = fits;
      } else if (form === "release") {
        releaseMissing = true;
      }
    }
    found.sort((a, b) => b.score - a.score
      || a.entry.ingredients - b.entry.ingredients
      || a.entry.medicine.localeCompare(b.entry.medicine)
      || PriceBook.formRank(a.entry) - PriceBook.formRank(b.entry)
      || a.entry.form.localeCompare(b.entry.form, "en", {numeric: true}));
    const shown = found.slice(0, limit);
    const groups = new Map();
    for (const {entry} of shown) {
      if (!groups.has(entry.medicine)) {
        groups.set(entry.medicine, {medicine: entry.medicine, prices: []});
      }
      groups.get(entry.medicine).prices.push(entry.summary());
    }
    const result = {ok: true, medicines: [...groups.values()], more: found.length - shown.length, exact: whole && !strengthMissing && !releaseMissing};
    if (!whole) {
      result.note = "No single entry has all of those names. A pack that mixes ingredients in a way that is not listed has no ceiling in these orders, so do not check it against a single ingredient.";
    } else if (releaseMissing) {
      result.note = "This medicine is not listed as slow-release (SR, XR, ER, CR or MR) in that strength. The ordinary tablet's ceiling does not apply to a slow-release one.";
    } else if (strengthMissing) {
      result.note = "This medicine is listed, but not in that strength. A strength that is not listed has no ceiling in these orders.";
    }
    return result;
  }

  static NOT_LISTED = "No ceiling in these orders matches that name. Check the generic name, not the brand. Many medicines have no ceiling: that does not mean the price is fair or unfair.";

  /** Tablets and capsules first, since most people hold a strip. */
  static formRank(entry) {
    if (entry.unit.one === "tablet") {
      return SLOW_RELEASE.test(entry.form) ? 1 : 0;
    }
    return entry.unit.piece ? 2 : 3;
  }

  /**
   * Compare a price with the highest legal one.
   *
   * @param {{id: string, quantity: number, price: number}} input The official entry, how much
   *   was bought, and what it cost in rupees. Without a price, only the limit is worked out.
   * @returns {object} The verdict with its working and source, or {ok: false, reason, field}.
   */
  static check({id, quantity, price}) {
    const entry = PriceBook.entry(id);
    if (!entry) {
      return {ok: false, reason: "Choose a medicine and strength from the list first.", field: "id"};
    }
    const {unit} = entry;
    if (!Number.isFinite(quantity) || quantity <= 0 || quantity > PriceBook.LARGEST_QUANTITY) {
      return {ok: false, reason: `Enter how many ${unit.many} the price covers, such as ${unit.piece ? 10 : 1}.`, field: "quantity"};
    }
    if (unit.whole && !Number.isInteger(quantity)) {
      return {ok: false, reason: `Enter a whole number of ${unit.many}.`, field: "quantity"};
    }
    const asked = price !== undefined;
    if (asked && (!Number.isFinite(price) || price <= 0 || price > PriceBook.LARGEST_PRICE)) {
      return {ok: false, reason: "Enter the price in rupees, such as 45.50.", field: "price"};
    }
    // Whole paise and thousandths, so no rounding slips in before the comparison.
    const thousandths = Math.round(quantity * 1000);
    const per = Math.round(unit.per * 1000);
    const beforeTax = PriceBook.roundUp(entry.paise * thousandths, per);
    const most = PriceBook.roundUp(entry.paise * thousandths * (100 + entry.gst), per * 100);
    const paid = asked ? Math.round(price * 100) : 0;
    const over = Math.max(0, paid - most);
    const above = over > 0;
    const result = {
      ok: true,
      ...(asked ? {verdict: above ? "above the limit" : "within the limit"} : {}),
      id: entry.id,
      medicine: entry.medicine,
      form: entry.form,
      quantity,
      quantityText: sayQuantity(quantity, unit),
      ...(asked ? {price: rupees(paid)} : {}),
      ceiling: entry.ceiling,
      ceilingForQuantity: rupees(beforeTax),
      gstPercent: entry.gst,
      highestLegalPrice: rupees(most),
      source: entry.source,
      checkFirst: PriceBook.cautions(entry, paid, most),
      paise: {paid, most, over},
    };
    if (above) {
      result.overBy = rupees(over);
      result.overPercent = Math.round((over / most) * 1000) / 10;
      if (unit.piece) {
        // How many the same money buys at the highest legal price.
        result.moneyShouldBuy = Math.floor((paid * quantity) / most);
      }
    }
    return result;
  }

  /** Divide and round up to the next whole number. Both inputs are whole. */
  static roundUp(top, bottom) {
    return Math.floor((top + bottom - 1) / bottom);
  }

  /** What to look at on the pack before trusting the verdict. */
  static cautions(entry, paid, most) {
    const list = [];
    if (paid > most * 4) {
      list.push("This is more than four times the limit. Count again: the price may be for a bigger pack.");
    }
    list.push(entry.ingredients > 1
      ? "The pack lists exactly these ingredients and strengths, and no others."
      : `The pack lists ${midSentence(entry.medicine)} as its only active ingredient, in this strength.`);
    if (entry.unit.piece && /tablet|capsule/i.test(entry.form)) {
      list.push(SLOW_RELEASE.test(entry.form)
        ? "The pack says the same kind of release, such as SR, XR or enteric coated."
        : "The pack does not say SR, XR, ER, CR or MR. Slow-release medicines are priced separately.");
    }
    if (entry.change && entry.row.was > entry.row.p) {
      list.push(`You bought it on or after ${sayDate(entry.change.date)}. Before that the ceiling was ${rupees(Math.round(entry.row.was * 100))}.`);
    }
    if (/glass|pack|bag/i.test(entry.unit.one)) {
      list.push("The pack is this size and this kind. NPPA sets separate prices for some special packs.");
    }
    return list;
  }
}
