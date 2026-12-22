/**
 * Draws a price check as a medicine strip: the tablets you got, then the ones the same
 * money should have bought. Medicines that are not counted in pieces get a price bar.
 */
import { describeUnit } from "./units.js";
import { PriceBook, rupees } from "./price-book.js";

/** A strip with more pieces than this is hard to read, so the bar is drawn instead. */
const MOST_PIECES = 60;

function make(tag, className, text = "") {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  return element;
}

export class Strip {
  /** Choose the drawing for one check. */
  static draw(check) {
    const unit = describeUnit(PriceBook.entry(check.id).row.u);
    const missing = Math.max(0, (check.moneyShouldBuy || check.quantity) - check.quantity);
    if (unit.piece && check.quantity + missing <= MOST_PIECES) {
      return Strip.pieces(check, unit, missing);
    }
    return Strip.bar(check);
  }

  static pieces(check, unit, missing) {
    const figure = make("div", "strip-figure");
    const shape = unit.one === "capsule" || unit.one === "suppository" ? "capsule" : "tablet";
    const got = make("div", "pockets");
    got.setAttribute("aria-hidden", "true");
    for (let index = 0; index < check.quantity; index += 1) {
      got.append(make("span", `pocket ${shape}`));
    }
    figure.append(got);
    if (missing) {
      const lost = make("div", "pockets lost");
      lost.setAttribute("aria-hidden", "true");
      for (let index = 0; index < missing; index += 1) {
        lost.append(make("span", `pocket ${shape} empty`));
      }
      figure.append(lost, make("p", "strip-caption", `Money for ${check.moneyShouldBuy} ${unit.many}. ${check.quantity === 1 ? "You got" : "You got only"} ${check.quantity}.`));
    }
    return figure;
  }

  static bar(check) {
    const {paid, most} = check.paise;
    const longest = Math.max(paid, most);
    const figure = make("div", "bar-figure");
    for (const [name, paise, kind] of [["Highest legal price", most, "legal"], ["Price you entered", paid, paid > most ? "over" : "fine"]]) {
      const row = make("div", "bar-row");
      const track = make("div", "bar-track");
      const fill = make("div", `bar-fill ${kind}`);
      fill.style.width = `${Math.max(1, (paise / longest) * 100)}%`;
      track.append(fill);
      row.append(make("span", "bar-name", name), track, make("span", "bar-value", rupees(paise)));
      figure.append(row);
    }
    return figure;
  }
}
