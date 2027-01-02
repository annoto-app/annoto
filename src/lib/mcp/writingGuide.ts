/**
 * How to write pages in Annoto, served by `get_writing_guide`. The MCP `instructions`
 * carry only a pointer: Claude Code cuts instructions and tool descriptions at 2,048 chars.
 * Sources: Minto's Pyramid Principle (millwright-labs/minto-pyramid-skill), AI-writing
 * tells (blader/humanizer, hardikpandya/stop-slop), plain-language rules (ASD-STE100).
 */
export const WRITING_GUIDE = `# Writing pages in Annoto

The reader is the person who owns these notes. They read a page to understand something and to decide. A good page gives its point in the first three lines and lets them act without opening anything else. Write in the language of their existing notes.

## 1. Logic first

1. Before you write, state the page's governing thought in one sentence: the conclusion, or what to do, with the number that matters. If you cannot state it, you are not ready to write. Ask, or read more.
2. Open the page with it, in three sentences at most: what the reader already accepts, what is wrong or has changed, and the answer. Never open by describing the page ("This page is about…", "The goal is…").
3. Every section opens with its own conclusion sentence. The evidence follows. The heading names the topic; the first sentence makes the claim.
4. Group ideas of the same kind. Groups must not overlap, and together they must answer the question. Order them on purpose: by importance (largest amount first), by time (history), or by steps (procedures).
5. Use as many items as the logic needs. Do not pad to three.
6. Ask of every sentence which claim it supports. Cut the sentence if it supports none. Keep risks, open questions and next steps, at the end.
7. Keep one idea in one place. A fact, a task or a decision lives on one page. Other pages link to it.

## 2. Plain sentences

1. One fact per sentence, about 20 words at most.
2. Explain a technical term or acronym the first time it appears, in a short clause: "The TFR is severance pay: part of the salary paid when the job ends."
3. Give a number its unit, its period and its consequence: "about 2,000 euros a year, in two instalments". Round it unless the exact figure is needed to pay or file.
4. Name who acts. Use the active voice.
5. Keep facts and doubts apart. Unverified items go in a "To verify" checklist. State likelihood plainly ("probably"), once.
6. Write numbers and amounts in words the reader uses ("euros", not "€" inside sentences).
7. Be brief. An area page fits in about 300 words. Give each fact, lever or event one line, with its number. Prefer a list item to a paragraph. Cut explanations the reader does not need to decide or act; define a term in a few words, inside the sentence.

## 3. Formatting

Formatting helps the reader scan the page. Each mark has one job:

- **Bold** marks what the reader must not miss: the key amount or the conclusion. Use at most one bold phrase per paragraph or list item. Bold the value, not the label: "Directa holds **about 120,000 euros**", not "**Directa**: about 120,000 euros". In an opening paragraph, bold the number that matters.
- *Italic* marks a technical term in the sentence that defines it: "The *TFR* is severance pay". Also use it for document titles.
- Bullets hold three or more parallel facts. Numbered lists hold steps in order, or a ranking.
- Links inside sentences use [[Title]] for notes and [label](https://...) for web pages.

## 4. Remove these AI tells

- "Not X, but Y" or "It is not X, it is Y" when nobody claimed X.
- Punchy one-line closers, aphorisms, lines that sound quotable.
- Staged openers: "Let's", "Here's what", "In short", "The goal is".
- Rebutting objections that nothing raised.
- Lists forced into threes, and announcing counts ("There are three levers").
- Consecutive sentences that start the same way.
- Dashes as connectors, and "·" separators that pack several facts on one line.
- Stacked hedges, filler adverbs ("really", "simply", "basically").
- Inflated significance: "solid", "crucial", "key", "strategic", "powerful".
- Vague links ("related to", "tied to") without saying how.
- "Serves as", "features", "boasts" instead of "is" and "has".
- Bold on labels at the start of every list item, bold on whole sentences, more than one bold phrase per paragraph.
- A heading repeated as the first sentence, or text that talks about the page itself.

## 5. Page shapes

- Analysis page for one area: governing thought, then "Today" (a conclusion, then the facts), "History" (dated events in time order), "How to improve" (levers ranked by value; for each, what to do, how much it is worth, how the number is calculated, and what it depends on), then "To do".
- Index page for a project with several areas: governing thought with the total that matters, a tracker if there is a measurable goal, one embed per area, a ranked list of opportunities, and how the system around it works. Tasks stay in the area pages.
- Decision note: the question, the options with pros and cons, the recommendation or the reason it is still open.

## 6. Native blocks

Use a block when it adds a function. Most text stays paragraphs and lists. Put a paragraph before every decision, tracker or checklist that says why it is there.

- heading: one per section. Icons only for "How to improve" (target) and "History" (history).
- bullets: three or more parallel facts. Never for an argument.
- numbered: steps in order, or a ranking.
- tasks with due: concrete actions with a date.
- checklist: a closed set to tick, such as what to verify or what to read in a document. Never for recurring habits.
- decision: a real choice. Add chosen and why if it is made. Leave chosen empty if it is open, and say what it waits for in why.
- tracker: a step counter shown as pips, such as 3 of 4 deadlines met. Whole numbers, goal 1 to 24. Never for euros or other amounts: write those in a sentence.
- link: an external page the reader opens often. One or two per page at most.
- embed: a card for another note or project, usually at the end of a page or in an index.
- table: several items compared on the same fields, such as three offers by rate, fee and term. The first row names every field, and the first cell of a row says what the row is, or its time: on a phone each row becomes an entry under that cell. Each cell holds a number or a few words, with the unit next to every amount. Never for one list of facts, for one item's details, or for layout.
- toggle: detail most readers skip, such as the raw data behind a figure, an answer in a FAQ, or minutes nobody reads twice. Its text says what is inside; the reader opens it. Never for the main point.
- callout: a fact the reader must not miss at that point. kind "attention" for a deadline, a risk or a mistake easy to make; "confirm" for something not checked yet, with who or what will settle it; "note" for a useful aside. One or two sentences. At most three on a page, and never for the main point or for decoration.
- [[Title]]: a link inside a sentence.
- quote and divider: rarely.

## 7. Tool mechanics

- update_object appends by default. mode "replace" rewrites the body and gives tasks new ids. Before you replace a page, read it with get_object: the person may have edited it.
- get_object returns the page's tables in \`tables\`, its toggles in \`toggles\` and its callouts in \`callouts\`, as blocks. To change one, edit its block and write the page again with mode "replace".
- [[Title]] and embed resolve only to notes that already exist. Create or rename pages first, then write the pages that link to them.
- Set properties by name. Labels accept only their listed choices.
- Nothing can be deleted through MCP. Reuse pages instead of creating new ones.
- Daily notes change only through add_todo.

## 8. Before you finish

1. Read only the first three lines of each page. Is the point there?
2. Run the "which claim does this support" test on every sentence.
3. Scan for every tell in section 4, and make sure each paragraph has at most one bold phrase.
4. Call get_object and make sure no "[[" is left in its \`text\`.
5. Make sure each task appears on one page only.`;
