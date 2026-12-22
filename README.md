# Patta (पत्ता)

**Live: https://avirenusurya.github.io/patta/**

*Patta* is Hindi for a strip of tablets. Type what is printed on yours and what it cost, and Patta
tells you whether that is above India's legal price limit, by how much, and which government order
says so. If it is, Patta writes the complaint.

- **The check needs no AI and no account.** 911 official ceilings, searched and worked out in the page.
- **The assistant** does the same from a sentence, in the visitor's language, and fills in the page.
- **Other websites' assistants can ask Patta** for a legal price, through the open agentic web.

## Run it

It is a static site with no build step. ES modules need HTTP, so serve the folder:

```shell
git clone https://github.com/cognizant-ai-labs/agentic-web
node agentic-web/skills/agentify-website/scripts/serve_site.mjs . --port 8080
```

Open http://localhost:8080/. To use the assistant for free, open **AI model settings** and choose
**Connect with OpenRouter**. You can also add a key from another AI provider.
When the free model is busy, OpenRouter moves to the next one listed in `js/free-models.js`. On `localhost` the runtime also saves the key in a cookie that other local sites
can read, so use one with a low spending limit. When you finish, delete the saved setup, then close
the tab.

The assistant sends your messages, and the medicines on the page, to the AI provider you choose.
Nothing else leaves the page, except the email draft if you open it.

## Test it

```shell
node --test "tests/*.test.mjs"
```

The tests check every price against the tables read from the orders, amounts worked out by hand, and
that the page's buttons and the assistant give the same result. They use a scripted model, not a real
one.

## How it decides

`ceiling × quantity + GST = the highest legal price`, in whole paise, rounded up.

- Ceilings exclude GST. Medicines are taxed at 5% or nothing, and Patta always allows 5%, so tax never
  makes a legal price look illegal. It allows 18% for items that may not be taxed as medicines, such as
  nicotine gum, antiseptics and medical gases.
- A mix of ingredients, a strength or a slow-release form that is not listed has no ceiling here. Patta
  says that instead of using the nearest price.
- A verdict above the limit always comes with what to check on the pack first.

It cannot see separate approvals NPPA gave one maker for a special pack or a new combination, and it does
not know what a brand contains.

## The data

| Order | Prices | |
| --- | --- | --- |
| [S.O. 1575(E)](https://nppa.gov.in/storage/uploads/tender/0fd8be342c35d5a46a13b281cadc5e4f.pdf) | 767 | 25 March 2026 |
| [S.O. 1581(E)](https://nppa.gov.in/storage/uploads/tender/0d883ca9b600c8a13cec452376176fc4.pdf) | 138 | 25 March 2026 |
| [S.O. 1582(E)](https://nppa.gov.in/storage/uploads/tender/99a121ab98c1267e155d9cdbac87a654.pdf) | 6 | 25 March 2026 |
| Six later orders | changed 10 | up to 2 November 2026 |

`data/source/` has the tables as read from the PDFs, and the later changes. `scripts/build_data.py` turns
them into `data/ceilings.json`, which anyone may reuse, and `data/ceilings.js`:

```shell
python3 scripts/build_data.py data/source data/ceilings.json
```

When NPPA publishes a new order, add it to `data/source/amendments.json` and run that again.

## The agents

| Agent | Job | Tools |
| --- | --- | --- |
| `patta_assistant` | Talks to the visitor | `find_medicine`, `check_price`, `get_bill`, `add_to_bill`, `remove_from_bill` |
| `complaint_desk` | Writes the complaint and opens it as an email draft | `get_bill`, `write_complaint`, `open_complaint_email` |

The agent that talks to the visitor cannot open an email, and the one that can cannot change the bill.
`open_complaint_email` always asks first, and even then only opens a draft. The model never works out a
price: that is `js/price-book.js`, which the page's own form uses too.

`patta_assistant.hocon` is the source of the network. After changing it:

```shell
node agentic-web/skills/agentify-website/scripts/build_network.mjs patta_assistant.hocon --manifest agent-manifest.json
```

## Call it from another site

The network address is `https://avirenusurya.github.io/patta/patta_assistant`. Callers get `find_medicine` and
`check_price`, which return only published government prices. They run in a hidden frame that cannot see a
visitor's bill.

## Files

| | |
| --- | --- |
| `index.html`, `styles.css`, `js/` | The page and the price rules |
| `site.js`, `site-actions.js` | Start the assistant, and give it the page's functions |
| `bridge/` | What other sites may call |
| `agent-manifest.json`, `patta_assistant.*`, `links.json`, `agent-mcp.json`, `.well-known/` | The published agent network |
| `runtime/` | The browser runtime from [cognizant-ai-labs/agentic-web](https://github.com/cognizant-ai-labs/agentic-web), unchanged |
| `fonts/` | Anek, by Ek Type, under the SIL Open Font License |

The code is under the Apache License 2.0 (`LICENSE`).

Patta is an independent project. It is not run by NPPA or the government, and it is not medical or legal advice.
