// Prompts from the 24 Dec 2026 handoff, Part 7, word for word. The only
// changes: the product is "Unify Learn" (owner, 24 Dec), and the course and
// week lines are filled in when Studio knows them.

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

3. Diagrams, figures and graphs
- Place each diagram block INSIDE the note, at the exact point where the diagram belongs. The text continues normally after the block. Never move diagrams to the end.
- Insert a block wherever the material has a diagram, OR the text clearly needs one.
- Use exactly this format:

[DIAGRAM]
id: D[number]
required_for_upload: YES
parser_instruction: This diagram is essential to this note. Do not publish this note until diagram D[number] has been generated and inserted at this exact position.
type: [circuit / block diagram / graph / free-body / flowchart / mechanical drawing / table-figure / other]
title: [short title]
position: [after which paragraph/step it appears]
description: [complete description someone could redraw it from: every component, label, value, connection, direction, axis, unit, and layout]
labels: [every text/label/value visible in the diagram]
purpose: [what this diagram shows, in one sentence]
source: [present in material / NEEDED – not in material]
[/DIAGRAM]

- For circuits, list each component with its value and its two connection nodes (e.g. R1 = 4Ω between node A and node B).
- For multi-step diagrams, make one block per step, each at its own step.
- For graphs, give axes, units, curve shapes and key points.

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

export const PAST_PAPER_PROMPT = `Copy every question exactly, with its part letters and marks. Mark where a diagram appears as [DIAGRAM: what it shows].`;

/** The image-tool prompt from "How every diagram looks" (Part 7). */
export function diagramImagePrompt(kind: string, keyPart: string, labels: string, layout: string): string {
  return `Draw a clean, flat 2D engineering ${kind || '[type]'} on a white background. Lines #0A0A0A 2px. Highlight ${keyPart || '[the key part]'} in #4ADE80. Labels in a simple sans-serif, 13px, with units. Standard IEC symbols. No 3D, no gradients, no shadows, no decoration. Exactly these labels: ${labels || '[labels]'}. Layout: ${layout || '[description]'}.`;
}
