/**
 * How each price in the orders is counted.
 *
 * The orders price medicines per tablet, per ml, per 0.1 ml, per pack and so on. This file
 * turns that wording into the question a person can answer from the pack in their hand.
 */

/** Things you can count out of a strip. The page draws these as a blister strip. */
const PIECES = {
  tablet: ["tablet", "tablets"],
  capsule: ["capsule", "capsules"],
  capusle: ["capsule", "capsules"], // spelled this way in the order
  "soft gelatin capsule": ["capsule", "capsules"],
  suppository: ["suppository", "suppositories"],
  pessary: ["pessary", "pessaries"],
  lozenges: ["lozenge", "lozenges"],
  gum: ["piece of gum", "pieces of gum"],
  pastille: ["pastille", "pastilles"],
  condom: ["condom", "condoms"],
};

/** Prices per amount of liquid or cream: [measure, amount one price covers]. */
const MEASURES = {
  "1 ml": ["ml", 1],
  "1 gm": ["g", 1],
  "1 gm or 1 ml": ["ml or g", 1],
  "1 ml or 1 gm": ["ml or g", 1],
  "per 0.1 ml": ["ml", 0.1],
  "per 0.10 ml": ["ml", 0.1],
  "per 0.5 ml": ["ml", 0.5],
  "1 cubic meter": ["cubic metres", 1],
  "per mg of phospholipids in the pack": ["mg of phospholipids", 1],
};

const DOSES = ["1 dose", "1 metered dose", "each dose (0.10 ml)"];
const PACK_SIZE = /(\d[\d.]*)\s*ml/i;

/**
 * Describe the unit of one price.
 *
 * @param {string} unit The unit column, as the order prints it.
 * @returns {{one: string, many: string, ask: string, hint: string, per: number, piece: boolean, whole: boolean}}
 *   `per` is how much one price covers, `piece` is true for things in a strip, and `whole`
 *   is true when only whole numbers make sense.
 */
export function describeUnit(unit) {
  const text = unit.toLowerCase().replace(/\s+/g, " ").replace("- glass", "-glass").trim();
  const piece = PIECES[text.replace(/^1 /, "")];
  if (piece) {
    const pack = piece[0] === "tablet" || piece[0] === "capsule" ? "strip" : "pack";
    return {
      one: piece[0], many: piece[1], per: 1, piece: true, whole: true,
      ask: `How many ${piece[1]} for that price?`,
      hint: `Count the whole amount you paid for. Two ${pack}s of 10 is 20.`,
    };
  }
  if (Object.hasOwn(MEASURES, text)) {
    const [measure, per] = MEASURES[text];
    return {
      one: per === 1 ? measure.replace("cubic metres", "cubic metre") : `${per} ${measure}`,
      many: measure, per, piece: false, whole: false,
      ask: `How many ${measure} for that price?`,
      hint: measure === "ml" || measure === "g" || measure === "ml or g"
        ? "It is printed on the label. Two bottles of 100 is 200."
        : "It is printed on the label.",
    };
  }
  if (DOSES.includes(text)) {
    return {
      one: "dose", many: "doses", per: 1, piece: false, whole: true,
      ask: "How many doses for that price?",
      hint: "An inhaler or spray prints it, such as “200 metered doses”.",
    };
  }
  const size = PACK_SIZE.exec(text);
  const ml = size ? `${Number(size[1])} ml ` : "";
  let word = "pack";
  if (text.includes("combi")) {
    word = "combi pack";
  } else if (text.includes("vial")) {
    word = "vial";
  } else if (text.includes("iud")) {
    word = "IUD";
  } else if (text.includes("non-glass")) {
    word = "non-glass bottle or bag";
  } else if (text.includes("glass")) {
    word = "glass bottle";
  }
  const many = word === "non-glass bottle or bag" ? "non-glass bottles or bags" : `${word}s`;
  return {
    one: `${ml}${word}`, many: `${ml}${many}`, per: 1, piece: false, whole: true,
    ask: `How many ${ml}${many} for that price?`,
    hint: ml ? "The limit is for this pack size only." : "Usually 1.",
  };
}

/** Say a quantity with its unit, such as "15 tablets" or "1 vial". */
export function sayQuantity(quantity, unit) {
  return `${quantity.toLocaleString("en-IN", {maximumFractionDigits: 3})} ${quantity === 1 && unit.per === 1 ? unit.one : unit.many}`;
}
