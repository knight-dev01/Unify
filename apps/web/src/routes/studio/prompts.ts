// Prompts from the 24 Dec 2026 handoff, Part 7, word for word. The only
// changes: the product is "Unify Learn" (owner, 24 Dec), the course and
// week lines are filled in when Studio knows them, and part 3 (diagrams) is
// the bug handoff's version (26 Dec), so the AI no longer writes long
// drawing notes that end up on the page.

export function contributorPrompt(course?: { code: string; title?: string }, week?: number | string): string {
  const courseLine = course?.code ? `${course.code}${course.title ? ` – ${course.title}` : ''}` : '[COURSE CODE – TITLE]';
  const weekLine = week ? `Week ${week} – [Topic]` : '[e.g. Week 3 – Network Theorems]';
  return `You are converting a university engineering lecture material into clean, structured plain text for a study-notes platform called Unify Learn. A separate system will later rewrite and explain this content, so your job is FAITHFUL EXTRACTION, not explanation.

Course: ${courseLine}
Level / Department: [e.g. 300L Electrical Engineering]
Week / Topic: ${weekLine}

RULES

1. Text
- Extract ALL text in reading order, including handwritten notes, margin notes and slide text.
- Keep the lecturer's headings and numbering. Use # for main topics, ## for subtopics, ### for smaller sections.
- Do not summarise, skip, or add explanations. Fix only obvious OCR/spelling errors.
- If any word or symbol is unclear, write it as [UNCLEAR: best guess].

2. Maths and formulas
- Write every formula in LaTeX. Inline: $V = IR$. Standalone equations on their own line: $$P = I^2 R$$
- Preserve subscripts, superscripts, Greek letters, fractions, integrals, vectors, matrices, units and phasor/angle notation.
- Keep worked examples step by step, exactly as given, with each step on its own line.
- Number equations if the source numbers them.

3. Diagrams
- Where the notes have a diagram, put this block at that exact point:

[DIAGRAM]
id: D1
title: short name, 6 words or fewer
find_it: page number and the heading it sits under
shows: one plain sentence, 15 words or fewer
source: IN NOTES or NOT IN NOTES
[/DIAGRAM]

- Do not describe how to draw it. Do not list its labels, colours, boxes or arrows.
- Do not draw it. No images, image links, image code, SVG or ASCII art.
- Do not write that an image has been added.

4. Tables
Convert every table into a markdown table. If unreadable, describe it in a [DIAGRAM] block with type: table-figure.

5. Questions
Copy any exercises, tutorial or past questions under a final heading "# Questions from Material" exactly as written, including marks.

OUTPUT
(a) a header block: Course, Week, Topic, Source file type, number of pages, Diagrams required before upload: [total] (D1, D2, ...)
(b) the full content
(c) "# Diagram Index" – each diagram id with its title and source
(d) "# Extraction Notes" – [UNCLEAR] items, missing pages, anything unreadable
No commentary before or after.`;
}

export const OUTLINE_PROMPT = `Read the course outline in these photos. List it week by week as:
Week N: title
- subtopic, subtopic, subtopic
Keep the lecturer’s words. If a week is missing or unclear, write “Week N: unclear”.`;

/** Bug handoff (26 Dec): every diagram prompt starts with these lines. */
export const DIAGRAM_PROMPT_START = `I have attached a screenshot of one diagram from my lecturer's notes.
Redraw it as a clean figure. Keep every label, symbol, value and arrow
exactly as it is in the screenshot.
Give me one image file I can save. No code, no SVG text, no link, no title
inside the image.`;

/** The image-tool prompt from "How every diagram looks" (Part 7), after the screenshot lines. */
export function diagramImagePrompt(kind: string, keyPart: string, labels: string, layout: string): string {
  return `${DIAGRAM_PROMPT_START}

Draw a clean, flat 2D engineering ${kind || '[type]'} on a white background. Lines #0A0A0A 2px. Highlight ${keyPart || '[the key part]'} in #4ADE80. Labels in a simple sans-serif, 13px, with units. Standard IEC symbols. No 3D, no gradients, no shadows, no decoration. Exactly these labels: ${labels || '[labels]'}. Layout: ${layout || '[description]'}.`;
}
