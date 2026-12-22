// The page's operations, as actions the assistant can call.
// Each one wraps a method the page's own buttons use, or the price rules in js/price-book.js,
// so the assistant can never work out a price or a limit in its own way.
import { App } from "./js/page.js";
import { ID, LOOKUPS, PRICE, QUANTITY } from "./js/lookups.js";

const OPTIONAL_TEXT = (words, maxLength) => ({type: "string", maxLength, description: `${words}, if the visitor gave it.`});

const ACTIONS = [
  LOOKUPS.find_medicine,
  LOOKUPS.check_price,
  {
    name: "get_bill",
    description: "Read what the visitor has on the page: the price check they made there, their bill with line numbers and totals, the complaint if written, its version, today's date, and how to complain to NPPA. Call it before answering about their bill, and again in each turn that needs it: the visitor can also use the page.",
    effect: "read",
    inputSchema: {type: "object", additionalProperties: false, properties: {}},
    execute: () => App.page.getState(),
  },
  {
    name: "add_to_bill",
    description: "Call it only when the visitor asks to add, save or report a medicine. Checks the price and adds the medicine to the bill on the page. Find its id first. Returns the full check, so do not also call website_check_price, and the bill.",
    effect: "write",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["id", "quantity", "price"],
      properties: {id: ID, quantity: QUANTITY, price: PRICE},
    },
    execute: ({id, quantity, price}) => App.page.addToBill({id, quantity, price}),
  },
  {
    name: "remove_from_bill",
    description: "Call it only when the visitor asks to take a medicine off the bill. Read website_get_bill first in the same turn for its line number.",
    effect: "write",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["line"],
      properties: {line: {type: "integer", minimum: 1, maximum: 100000, description: "line from website_get_bill."}},
    },
    execute: ({line}) => App.page.removeFromBill(line),
  },
  {
    name: "write_complaint",
    description: "Call it only when the visitor asks for a complaint. Writes it on the page from the medicines on the bill that are above the limit, so add those first. Every field is optional: do not hold it up to ask. Replaces an earlier one. The letter leaves blanks for the visitor's name and phone: never ask for those. Sends nothing.",
    effect: "write",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        shop: OPTIONAL_TEXT("Name of the shop or hospital", 80),
        city: OPTIONAL_TEXT("City or town", 60),
        billNumber: OPTIONAL_TEXT("Number on the bill", 40),
        purchaseDate: {type: "string", maxLength: 10, description: "Day it was bought, as YYYY-MM-DD, if the visitor gave it. today is in website_get_bill."},
      },
    },
    execute: (input) => App.page.writeComplaint(input),
  },
  {
    name: "open_complaint_email",
    description: "Open the written complaint as a draft to NPPA in the visitor's own email app. Call it only when they ask to email or send it. In the same turn, first call website_get_bill, or use the bill a write just returned, for the current version. The browser asks the visitor to confirm. It sends nothing: they add the bill and pack photos and press send.",
    effect: "irreversible",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["expectedVersion"],
      properties: {expectedVersion: {type: "integer", minimum: 0, description: "The latest bill version in this turn."}},
    },
    execute: ({expectedVersion}) => App.page.openEmail(expectedVersion),
  },
];

// The runtime calls the module's registerActions export.
export function registerActions(actions) {
  for (const action of ACTIONS) {
    actions.register(action);
  }
}
