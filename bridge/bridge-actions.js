// What Patta shares with other agent websites: the two look-ups, and nothing else.
// They return only published government prices, so any site may call them. They run in a
// hidden frame that has no page, so they cannot see a visitor's bill.
import { LOOKUPS } from "../js/lookups.js";

const EVERY_SITE = ["*"];

function share(definition) {
  return {...definition, effect: "read", availability: "bridge", callerOrigins: EVERY_SITE};
}

export function registerActions(actions) {
  actions.register(share(LOOKUPS.find_medicine));
  actions.register(share(LOOKUPS.check_price));
}
