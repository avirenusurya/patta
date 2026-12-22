/**
 * The two look-ups, defined once. The page offers them to its own assistant and the bridge
 * offers them to other sites, so both always give the same answer.
 */
import { PriceBook } from "./price-book.js";

export const ID = {type: "string", minLength: 3, maxLength: 12, description: "id from website_find_medicine, such as 1575-569."};
export const QUANTITY = {type: "number", minimum: 0, maximum: PriceBook.LARGEST_QUANTITY, description: "How much the price covers, counted in countIn from website_find_medicine: 2 strips of 10 tablets is 20."};
export const PRICE = {type: "number", minimum: 0, maximum: PriceBook.LARGEST_PRICE, description: "Rupees for that whole quantity, from the visitor."};

export const LOOKUPS = {
  find_medicine: {
    name: "find_medicine",
    description: "Search India's official price ceilings by generic name, in Latin letters, with the strength and form if known, such as 'azithromycin 500 tablet'. Returns ids, forms, ceilings before tax and what each is counted in. Call it first for every medicine. If exact is false, read note and tell the visitor: the ceiling may not apply. If several forms fit, ask which one is on the pack.",
    effect: "read",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["query"],
      properties: {query: {type: "string", minLength: 2, maxLength: 120, description: "Generic name, not the brand. Include every ingredient the pack lists."}},
    },
    execute: ({query}) => PriceBook.find(query, 20),
  },
  check_price: {
    name: "check_price",
    description: "Work out the highest legal price for a quantity, tax included, and compare it with what the visitor paid. Leave price out when they only ask for the limit. Returns the verdict, the sums, what to check on the pack first, and the government order it comes from with a link. Use its numbers as they are.",
    effect: "read",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["id", "quantity"],
      properties: {id: ID, quantity: QUANTITY, price: PRICE},
    },
    execute: ({id, quantity, price}) => {
      const {paise, ...facts} = PriceBook.check({id, quantity, price});
      return facts;
    },
  },
};
