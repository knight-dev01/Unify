# Changelog

All notable changes to Unify Learn.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [2.62.0] - 2026-12-31

From the live publish and paste tests on CVE 214 (31 Dec).

### Added
- After a week is built, the AI double-checks every quiz answer against the note: the section checks and the week assessment. A question whose answer looks wrong shows "Double-check this answer" in review, with one line saying why, until the contributor keeps it. It only flags: nothing changes automatically. If the double-check can't run, the build still finishes and says so.
- Studio > Review: a draft can be deleted ("Delete", then "Delete draft"). Before, a draft stayed in the list until it was published.

### Fixed
- Long or plain-text notes lost whole sections. In the test, a 9,951-character paste in 2 parts came back with 4 of its 7 sections missing, though each part was far under the length limit. Now, when a part comes back without some of its headings, the server asks once more and names them. If any are still missing, the build says which.
- The lost-headings warning in review now recognises plain-text headings: numbered or ALL-CAPS lines such as "3. HORTON'S INFILTRATION EQUATION", and bold lines. Before, it only recognised `#` headings. A short heading now counts as kept only when its words appear together in one place, not scattered across the week.
- "See it as a student" after publishing opened Home instead of the week. It now opens the week's preview.
- A week that was just published came back as an "unfinished draft" when Studio was opened again.
- The "is live" screen offered "Write Week 13" on a 12-week course. It now offers only weeks inside the semester.
- A "Converting part 2 of 2…" line stayed on screen after the build had finished.
- "Ready to publish?": "All 0 equations render" now reads "No equations in this week". Quick taps on the tick boxes no longer drop a tick.
- A one-section week's assessment says "from the one section", not "across all the section".

## [2.61.2] - 2026-12-31

### Fixed
- "Ready to publish?" now shows one line above the Publish button saying why it can't publish yet: diagrams still checking, a diagram that won't show, an equation that won't render, or how many boxes are left to tick. Tapping the line, or the grey button, scrolls to that item.
- In the student reader, the Focus pill no longer covers the right end of the Next button at the end of a week. The page has a little more space at the bottom.

## [2.61.1] - 2026-12-27

Fixes from the live check of 2.61.0 at 360px wide.

### Fixed
- No text shows below 10px after the small-phone shrink. Before, these came out at 8.75–9.6px on a 360px phone:
  - bottom bar labels
  - the week kicker ("CVE 214 · Week 10 of 12")
  - Studio and review labels
  - the "Edit" chips
  - small notes on Me
  Every 9–11px size, in the stylesheets and in the screens, keeps its own size but never shows below 10px.
- Note text on the notes pages is Inter Medium in the handoff's grey, at 1.5 line height. Before, plain paragraphs missed the style and showed in black at a tighter line height.
- Typed-answer boxes in the Section check are 35px tall on a 360px phone, the same height as the Check button (they were 38.5px).
- A course with every week live says "All weeks written" instead of "Write Week 13", and its card opens Studio without picking a week past the semester.

## [2.61.0] - 2026-12-27

Fixes from the contributor app bug handoff (26 Dec 2026).

### Changed
- The whole app scales down on small phones. A 412px-wide phone is full size, and a 360px phone is 87.5%. Typing boxes stay at 16px, so phones don't zoom in on them.
- Bottom bar: 56px tall (49px on a 360px phone), 20px icons, 11px labels, and the whole height is tappable.
- Contributor Home black card: level and department sit on one line, and the two chips sit side by side.
- Contributor Home course cards:
  - The full course code always shows; the badge shortens instead.
  - Weeks count against the semester ("0/12 live", not "0/1").
  - Rows line up across the two cards, and "No lecturer yet" shows when there isn't one.
  - The whole card opens Studio on that course at its next unwritten week.
- Studio lists only the courses a contributor is assigned to, even on an admin account that is also a contributor. Week pickers and live counts use the semester's week count.
- Note pages (review and student reader):
  - Figma fonts and sizes: Playfair Display for titles, Inter for the rest.
  - Plain page background.
  - Course bar on top with back, "ECE 423 · Week 2" and the Edit / Student view switch; no logo, bell or photo.
  - Week kicker: "ECE 423 · Week 2 of 12 · LASU Engineering".
  - Outcome box: rounded on all four corners, with "By the end of this week," in dark ink.
  - Section tabs: two columns with full names; the black pill is only as wide as its text.
  - Key terms in bold dark ink.
  - Bottom: no Home / Studio / Me; Overview and Next sit at the very bottom.
- Definition boxes and checks print their label once ("DEFINITION", "THINK IT THROUGH").
- Figure and table captions are one short line in grey, left-aligned. The AI's drawing notes no longer show under a figure.
- Tables with up to 3 columns fit the screen with no sideways scroll; long words wrap.
- Section check: typed answers have a black Check button beside them (Enter also checks).
- The "Edit section" button is gone from the review pages.
- New AI prompts:
  - Notes prompt part 3 (Diagrams) asks for a short [DIAGRAM] block: title, find_it, shows, source. It no longer asks for drawing instructions, and forbids drawing the diagram or writing that an image was added.
  - Diagram prompt starts with the screenshot lines from the handoff, then keeps the style rules.
  - The title becomes the figure caption. "Find it" and "Shows" appear only on "Diagrams you need". Old-prompt notes keep their title and hide the rest.

### Fixed
- A week that can't be published now says why:
  - One line above the button names the first thing left (a diagram picture, unkept questions, missing assessment questions), and tapping it opens that item.
  - The button never does nothing.
- Only an uploaded picture counts as an added diagram. Diagram code, or image links in pasted AI text, never count, and the diagram stays on "Needs image".
- Long notes no longer come back shortened:
  - The API sends 9,000-character parts (was 20,000), so each AI answer fits its length limit. A paste can still be up to 63,000 characters.
  - A part whose answer can't be read is split in two and redone.
  - The conversion prompt says to keep every heading and its content.
  - The review overview lists any heading from the paste that isn't in the built note, so nothing is dropped without the contributor knowing.
- The conversion prompt asks for key terms in bold, for labels never repeated in the text, and for check answers matched to the note.

## [2.60.0] - 2026-12-26

### Fixed
Screens that counted rows in the API no longer stop at 1,000 rows (the most one database request returns). Each one now pages through every row, or has the database do the counting.
- Lecturer course report: weeks studied, quiz takers, quiz average and the by-class breakdown count every student. Before, a chunk of 300 students with more than 1,000 progress or quiz rows was cut.
- Lecturer week status and attendance per student: every class held and every mark counts.
- Lecturer most-missed questions: every recorded attempt counts.
- Course attendance page: register counts per class are complete. 300 classes of 100 students is 30,000 marks; before, only 1,000 were counted.
- Dean and HOD attendance report: every department in a faculty and every mark on a class list counts.
- Admin overview: "students playing" counts everyone who played this week.
- Admin growth charts (sign-ups, notes, XP over 14 days) are counted in the database (migration 0071, `admin_trends`).
- Class rep contributors screen: every classmate and every course they take counts. A class whose students take 8 courses each passed 1,000 rows with about 125 students.
- Games leaderboard and "my games": every score counts.
- Course roster for lecturers: every student taking the course (it stopped at 500), with complete topic and quiz counts.
- Progress summary, revision cards, course page quiz history, practice levels and the practice report: a student's or a course's rows are read in full.
- Course lists, course stats, contributor caps and admin structure counts read every course, teacher and profile, not the first 500 to 5,000.
- Class lists: paging through a list sorted by name now also sorts by id, so two students with the same name can't be skipped or shown twice across pages. Clearing a list releases every entry, not just the first 5,000.
- CGPA planner: a student who switches to "I don't have a CGPA yet" no longer keeps the old CGPA on the server, which used to reject their target as "not higher than your current CGPA".
- CGPA planner: editing a target picked at onboarding (2nd Class Lower 2.40, Third Class 1.50, Pass 1.00) no longer raises it to 2.50. From zero, targets start at 1.0.
- CGPA planner: the target chosen at onboarding and the one set in the planner stay the same, so onboarding never shows an old target.
- Course page: the course leaderboard no longer shows. It was not switched off like the other boards.

### Added
- CGPA planner: **Remove my target** (keeps your CGPA, units and courses) and **Start over** (tap twice; clears your CGPA, units, course marks and target).

### Changed
- The CGPA target is back on: onboarding, Me ("Set CGPA target" or "Edit CGPA target"), Settings ("CGPA plan") and Home.
- WhatsApp support: the "Get help on WhatsApp" button on Me needs only `WHATSAPP_SUPPORT_NUMBER`. `WHATSAPP_TOKEN` and `WHATSAPP_PHONE_ID` are no longer used and can be deleted from Render.

### Removed
- Game leaderboards: the week and course boards, the board after each game and `/v1/games/leaderboard`. Scores are still saved and still count toward key terms mastered.
- The unused WhatsApp message sender (`sendWhatsApp`). Nothing called it, and the app stores no phone numbers to send to.

## [2.59.0] - 2026-12-26

### Added
- Every picture upload shows the picture while it uploads: Studio diagrams (review, diagrams list, note editor and pasted links), past-paper question pictures and profile photos. It's the prepared picture (already cropped and shrunk), so it's exactly what gets saved.
- Course outline photos show as thumbnails, each marked "Reading…", "Weeks added" or "Nothing new".
- Send a PDF shows the first page, the page count and the size before it sends.

### Fixed
- XP, badges and streaks: Home, the streak screen, the daily streak pop-up and finishing a topic now use one count made in the database (migration 0070, `xp_summary`). Before, Home added up only a student's newest 200 XP events, finishing a topic used the newest 120, and other screens stopped at 1,000. Active students saw too little XP, missed badges, and could see a different streak on each screen.
- Home quiz count and per-course topic counts no longer stop at 200 and 1,000 rows.
- Admin overview: the user count by role and the platform XP total no longer stop at 1,000 rows.
- Studio: when part of a long week fails to convert, the "Part of the week is missing" card with **Retry part** is back (v2.58.0 had dropped it, so the missing part could not be retried).
- Studio page photos (Upload photos and course outline) are prepared the same way as every other picture: rotation fixed, iPhone HEIC photos open, and each page stays under 500 KB.

### Changed
- Faster pages: the week reader no longer fetches XP it never used on every open and every return to the tab, and Home no longer loads three author panels (`/authored`, `/teaching`, `/author/stats`) whose results it no longer shows.

### Removed
- Replaced code: the old Studio check screens (Check what we found, Diagrams needed, Ready to publish) left over from before the v2.58.0 review flow; the old author dashboard pieces on Home; unused components, helpers and about 60 unused imports; five unused files.
- API: the legacy `/api/render`, `/api/sample`, `/api/save`, `/api/notes`, `/api/upload` and `/api/models` routes (no caller since the web Studio replaced the old playground), the old HTML note renderer, the server's local `uploads/` and `storage/` folders, `multer`, and `/v1/author/stats`.

## [2.58.2] - 2026-12-25

### Fixed
- The Studio icon in the bottom bar and side rail is the old pen nib again.
- Week reader: switching between section tabs no longer carries the section check's answers and "checked" state from one section onto the next section's questions.
- Week assessment: moving to another week starts that week's assessment fresh, so the previous week's results and answers never show.
- Studio question editor: an answer option left blank is dropped when the question is saved, so students never see an empty choice. The right answer still points at the same option.
- Fill-in answers (assessment and section checks): capital letters, extra spaces and a closing full stop no longer mark a right answer wrong.
- A short-answer question rewritten by AI as multiple choice no longer keeps its old model answer.

## [2.58.1] - 2026-12-25

### Fixed
- Studio review overview (5.0): the "‹" from the handoff was missing, so with a draft open the only way back to Studio's Compose, Review and Live tabs was Discard. "‹" now saves the draft to Studio > Review and opens it there. If the save fails, the draft stays on this phone and the screen stays put.
- "Draft restored" no longer shows when nothing but a course and week was saved.
- Mobile first, checked at 320, 360 and 412 px wide on every Studio, course kit, review, assessment and Home screen:
  - Nothing slides sideways on the smallest phones (320 px). The header's "Unify Learn" wordmark was 1 px too wide; it now steps down a size there.
  - Every small control (chips, pills, "Keep", "Regenerate", "Clear", "Edit", "‹", "×", Undo, the answer circles, the drag handle, "Add photo", the week numbers and more) now has a touch area of at least 44 × 44 px. The controls look the same; the area around them takes the tap.
  - Fields (fill-in answers, the timer, kit inputs, "Or ask AI") are at least 44 px tall. Answer-option fields in the question editor have a taller tap area with the same look.
  - Assessment: the floating "Focus" control no longer sits on the maths keys while the clock runs. On phones under 360 px the keypad uses the full width so keys stay thumb-sized, and "‹ Question N" / "Submit assessment" fit on one line.
  - Review header: on phones under 360 px "MEE 502 · Week 1" shows in full beside Edit / Student view.
  - Contributor Home: the reviewer initials are 10 px (were 8 px).
  - The rest of the app, checked live at 320 px with a signed-in test account: every Back button, "Install app" and its ×, Notifications "Clear all" / "Mark all read" / "Back to dashboard", "Delete my account", Settings "Hear it" and the reminder ×, the Guide step circles, Studio's "Discard", and the course and "Write Week N" links on contributor Home now have 44 × 44 px touch areas. Settings switches are bigger (24 px with room around them) and the reminder time fields are 44 px tall.

## [2.58.0] - 2026-12-25

Studio follows the designer's handoff (docs/Unify_Studio_Handoff, 24 Dec): writing a week, the section-by-section review, publishing, the Review and Live tabs, the course kit, and the student section check and week assessment. Layout, words and sizes follow the handoff; fonts and colours are the app's own (Nunito, `--u-*` tokens), and every screen works in dark mode.

### Changed
- Studio Compose: pick a course and week, then copy the prompt (3a0), paste your notes (3a) or upload photos (3b). Building (4), "Check what we found" (4b) and Diagrams (4c, "N diagrams needed", or "All N diagrams added" once they are in) follow.
- Review is section by section again (5.0 overview, one page per section, 5.4 assessment), as the handoff asks. Publish week stays grey until every row is Ready, and every diagram needs its picture. Nobody is stuck: every row has Keep all or Mark reviewed, and a block can be edited, added, moved or deleted (hold it, or tap ⋯).
- Ready to publish? (8): what Unify Learn checked for you, five boxes to tick, Publish to students, Back to edit. Published (9): "Week N is live.", Write Week N+1, See it as a student, Back to Studio.
- Course kit (G1–G8b): outline (copy the prompt, paste, check the weeks, live), past papers (which paper, paste, check each question with its marks, week and diagram, live) and practice packs (check each step: Looks right, or fix it).
- Week assessment for students (S28–S32): a start screen (questions, minutes, pass mark, no copying), one question at a time under one timer that starts at Start and submits itself at zero, a Questions list to jump around, and results with each answer reviewed and the sections worth another look. A refresh carries on with the same clock and answers.
- Section check after marking (S26a): the score ("5 / 6"), "Right." or "Not quite." with why under each question, the wrong pick in yellow, and "Try question N again" clears only the missed ones.
- Published versions of a week (delete one version) moved from Home to Studio > Live > Edit or unpublish.

### Added
- Studio > Review lists your drafts, saved on the server, so unfinished work opens on any device; a build that finishes after you leave is kept with the draft.
- Studio > Live: live weeks with readers, Edit this week (a copy; students keep the live version until you publish) and Unpublish (students' progress is kept; Publish again brings it back).
- Problem screens: a page that could not be read (ER1, replace just that page or skip it), the AI busy or down (ER2, your notes are saved, it retries by itself) and no internet (ER3, it starts again when you are back online).
- Short-answer assessment questions (S29b): students write a few sentences, then mark themselves against the model answer, which counts in the score. Authors add them in the review or the full editor.
- Maths answers: the keypad has 123, f(x), αβγ and Units keys; "τ = 4" and "4 s" count for an answer of 4.
- Assessment timer: the author picks the minutes in 5.4 (15 by default).
- Practice packs: students pick each step from the right one and wrong ones; a wrong pick says the mistake it tests. AI writes the steps for a question; the contributor checks each.
- API: `/v1/studio/drafts`, `/v1/studio/live/:code`, `/v1/studio/unpublish`, `/v1/studio/republish`, `POST /api/studio/ai/block`, a `direction` for regenerating a question, and `POST /v1/course-kit/packs/:id/generate`. Unpublished weeks are hidden from every student read path (reader, week lists, search, feeds, digests).
- Database migrations (additive only): `0068_studio_drafts_unpublish` (tables `studio_drafts`, `unpublished_weeks`, function `studio_week_readers`) and `0069_practice_pack_choices` (new columns with defaults on `practice_pack_steps` and `past_paper_questions`).

### Fixed
- An assessment question written with AI in the review saved the right answer as text instead of its letter, so students who picked it were marked wrong.
- A formula written as `\[ … \]` or `$$ … $$` displays fine for students but was reported as "won't render", which blocked publishing. The check now reads it the way the page does.

## [2.57.0] - 2026-12-23

Contributor Home follows the Figma design (1 · Home (contributor) v3), in the app's own fonts and colours.

### Changed
- My courses sit in two columns, like the student Home. Each card shows the course, its lecturer, weeks live out of the course's weeks with a progress bar, how many a lecturer has checked, notes live and how many you wrote, and a "Write Week N" button for the next week to write. A "Materials in" tag shows when the lecturer has shared material for that week, otherwise a "N waiting" tag shows weeks still to be checked.
- "Next up" now only shows student reports; the next week to write is on each course card.
- Published notes move below the new sections.

### Added
- Course kit card: the outline and practice questions for each assigned course, with what is already added ("12 weeks", "2 papers") and an Add button for the rest, plus how many are left to add.
- How Studio works: the four steps of the Studio flow as it works today, with a link to open Studio.

## [2.56.0] - 2026-12-22

Student Home follows the Figma design (S14 · Home v4), in the app's own fonts and colours.

### Changed
- Home order: header, then the update slides, then Your courses, then Daily goal and Term of the Day.
- "Pick up where you stopped" is now the first slide (with the quiz average) instead of a card above the courses.
- Header: the local greeting sits as a quiet line above the name; the level line uses the department code ("400 Level · ECE · Engineering"); chips read "2 days" and "240 XP"; Box Boy stands in a ring at the bottom right.
- Course cards: code, title on two lines, the lecturer (photo or initials), a progress bar and where you are ("All caught up", "Read to Wk 2", "Not started", "No notes yet"). No longer forced square.
- Daily goal is a half tile beside Term of the Day ("3 of 10 XP · Light", Change ›). Revise and All games stay, as one row below.
- "Save your courses for offline use" is a slim dashed row with Save on the right.

### Added
- Courses grouped as Compulsory, Electives ("2 of 3 picked", Change ›) and Other courses, from the faculty course sheet. With no sheet for the class, one list as before.
- Course card tags: "Class today" (a class on today's timetable, not cancelled) and "New notes" (published in the past week and since the student last opened the course).
- API: `GET /v1/my-courses/kinds`; `GET /v1/my-progress/summary` also returns `readTo`, `newAt` and `classToday` per course. No database migration.

## [2.55.0] - 2026-12-22

Contributors can no longer get stuck before publishing. The 2.50 review is the foundation again.

### Changed
- Studio: "Continue to review" opens the 2.50 review (whole week on one page) again. It never locks Publish: missing pieces show as warnings, and the four "Before you publish" ticks are the only gate. The section-by-section review is one tap away ("Review section by section").
- Section-by-section review: "Publish week" is never locked any more. It always leads on to "Ready to publish?", which also offers publishing one topic on its own. The footer still says what is left.

### Added
- Section-by-section review:
  - "Go to what's left" on the overview jumps to the first section or the assessment that still needs work.
  - "Add a question" and "Write one with AI" in every Section check and in the week assessment.
  - "Keep all" keeps every question in a section, or in the assessment, at once.

## [2.54.4] - 2026-12-21

### Fixed
- Studio: empty question slots left over from "Or write it yourself, no AI" (section checks, Pulse checks, recall, week assessment) are dropped when a week or topic is published, so students never see a blank question. Review marks an empty question so the author can regenerate or edit it.
- Studio "Upload photos": when reading the pages fails on the server, the message says so and suggests trying again or fewer pages, instead of "We're waking up the server".

## [2.54.3] - 2026-12-21

### Fixed
- Studio diagrams step: the "Copy this prompt…" line no longer shows twice. When a week has no figures, the step says so and hides the diagram prompt and the "0 of 0 added" counter.
- Note links without the space in the course code (e.g. `/learn/CVE214/week/1`) now open the week instead of showing "Couldn't load". They redirect to the spaced code (`CVE 214`).

## [2.54.2] - 2026-12-19

### Fixed
- Studio: "Or write it yourself, no AI" no longer stops at a blank screen after "Continue to diagrams". The manual route now sets the week's course, week and title before moving on, as the AI routes do.

## [2.54.1] - 2026-12-19

Note pages follow the 19 Dec design brief (Figma 5.1s). Only the note pages change; the rest of the app stays Nunito.

### Changed
- Note pages (week reader, shared note, the Studio's preview of a note) use Inter for text, tabs and labels, and Playfair Display for the week, topic and subtopic titles.
- Week hero is now a white card with a Playfair title, italic subtitle and a blue "By the end of this week" box.
- Note body text is 15px at 150% line height; cards have 16px corners; labels 11–12px; captions 12px.
- Section tabs, Pulse check and Section check use the brief's sizes and spacing; dark mode keeps the same layout.

### Fixed
- A subtopic with exactly three content cards now shows its Pulse check after the third card, as the brief says (it came after the first).

## [2.54.0] - 2026-12-16

The contributor side goes back to the 2.50 look (the app's own theme), with the features added since 2.51 kept.

### Changed
- **Contributor Home is the 2.50 Home again** (hero, Published notes, Next up, My courses). Each assigned course in My courses now has a **Course kit ›** link, so the outline and past questions are still one tap away. The 2.51 contributor Home (`components/ContributorHome.tsx`) stays in the code, unused.
- **Studio uses the app's theme again.** The 2.51 screens (course cards, week tiles, Add your notes in 2 steps, Building, Check what we found, Diagrams needed) keep their layout and features but drop the cream palette: surface cards, the app's colour tokens and the chunky amber button, so dark mode follows the app (`styles/studio-min.css`). The header is the 2.50 one again: today's greeting and **WRITE A WEEK.**
- Studio: the selected step tab (Compose / Review / Live) is readable in dark mode.
- Studio wording says "Unify Learn" where it said "Unify".

### Added
- **Regenerate** on every Section check question and on multiple-choice and fill-in assessment questions (Figma 5.1, 5.4): the AI writes a new question of the same type from that section's text. The new question shows as "Keep" again, so it has to be checked. Number and maths questions keep Edit only.
- **Upload photos** (Figma 3b): add up to 8 page photos of the lecturer's notes; they are shrunk on the phone, read into text, and land in the paste step to check (and fix any [unclear] words) before building. "Write it yourself" (3c) stays as before.
- **Server:** `POST /api/studio/ai/question` and `POST /api/studio/ai/transcribe`, author-only and on the same hourly AI limit as `/api/convert`. Nothing is saved there. Page photos work with both AI providers (`src/lib/ai.ts`). No database change.
- **Pulse check in the middle of each subtopic** for students (note rules, Dec 2026): after the 3rd content card, or after the 1st when the subtopic is short, instead of at the end.
- Studio review: the Back / Next buttons stay pinned at the bottom of the screen, above the app's bottom bar.
- Studio review keeps both designs: the paged review (overview, one page per section, week assessment) stays the default, and the overview now has "Open the classic review (whole week on one page)". The classic review always has "← Review pages" to come back.

### Fixed
- Studio: a draft saved before 2.53 now reopens on the paged review overview instead of falling back to the classic review.

## [2.53.1] - 2026-12-16

### Fixed
- Studio review: a section check's model answer now sits on the same line as "Model answer:" instead of dropping below it.
- Studio review, dark mode: the "Tap any block to edit it." hint, the section check intro and the unselected section tabs were too faint; they now use the secondary text colour.

## [2.53.0] - 2026-12-15

The Studio review pages now follow the contributor screens in `docs/Unify_student screens` (5.0–5.4), in the app's own fonts and colours, with dark mode kept.

### Changed
- Top bar: course · week, with an Edit / Student view switch on every review page. Student view from the overview or assessment opens Section 1 as students see it.
- Week overview (5.0): the week header card, numbered section rows with their part range and question count, Ready / To do dots, a tick on the assessment once it's ready, and a footer saying what's left before Publish week.
- Section pages (5.1–5.3): the header card, named section tabs with an Assessment tab, and the section laid out exactly like the student reader. Tap any block to edit it, and + adds a block after it. The Section check shows the answers (correct option ticked, fill-in and model answers in green), with Kept / Keep and Edit on each question.
- Week assessment (5.4): step bar, "Week N Assessment" with question count, time and pass mark, and one card per question showing its section, type and answer, with Kept / Keep and Edit. The footer names the questions still to keep.
- Each review page opens at its top.

### Not included
- The designs' Regenerate button: there is no per-question regenerate in the Studio yet.

## [2.52.0] - 2026-12-15

The student week reader now follows the student screens in `docs/Unify_student screens` (5.1s), kept in the app's own fonts and colours so dark mode still works. The Studio's "Student view" uses the same reader, so it shows this too.

### Changed
- Week header is a light card: course and week eyebrow, title, italic subtitle, and the outcome in a tinted callout (the "Outcome" label drops when the text already starts "By the end of this week").
- Section tabs show each section's name in two columns, with "Assessment" in place of "Quiz".
- Running text sits in white cards; key insights, analogies, figures and worked examples stand on their own between them. Figures are numbered per topic (Fig 1.1, Fig 1.2).
- The check after each numbered part is now the "Pulse check", with reveal questions under "Think it through".
- The check at the end of a topic is now the "Section check": numbered questions, answered first and marked together with "Check my answers", then a score and "Try again".
- Bottom buttons are "Overview" (back to the course page from the first section) and an amber "Next: <section name>".
- The step-through inside a topic counts parts ("2 of 3 parts", "1.1 done"), since "Section" now means a whole tab.

## [2.51.0] - 2026-12-14

Sam-Charles's Studio work (DIBBLS/Unify #40, knight-dev01/Unify #1) brought onto main, with the server side it needed and our publishing safeguards kept.

### Added
- **Past questions and step practice for students.** A Past Questions screen per course (live papers, with worked steps where a practice pack is published) and a practice home with levels: each step is one mark, levels unlock in order, runs are timed. The course page's Practice tab links to both (`routes/pastQuestions.tsx`, `routes/practiceHome.tsx`).
- **Course kit in the Studio** (`/studio/kit/:course`): build the course outline from the lecturer's photos (3 steps, missing weeks marked "coming soon"), add past papers (exam, mid-semester, quiz) by pasting what your AI copied, and turn a paper into a practice pack with step-by-step solutions to check before publishing.
- **Lecturers:** group practice questions into levels, and see per-step stats (how often each step is missed, average time).
- **Server:** `/v1/course-kit/*` (outline, papers, packs, live view), `/v1/practice/levels`, `/v1/practice/attempt`, `PATCH /v1/practice/:id` and `/v1/lecturer/practice-steps` (`notes-engine/src/routes/coursekit.ts`). Migration `0067_course_kit_step_practice` adds `course_outlines`, `past_papers`, `past_paper_questions`, `practice_packs`, `practice_pack_steps`, `practice_levels`, `practice_attempts` and `practice_questions.level_id`.

### Changed
- **Studio compose and review follow the new design.** Pick a course card and a week tile; "Add your notes in 2 steps" (copy the prompt to your AI app, paste back); a building checklist; Check what we found; Diagrams needed; then a **paged review**: overview, one page per section ending in its own Section check, and a Week assessment where each exam question is kept or edited, with an Edit / Student view toggle.
- **Ready to publish?** now has two hard gates: every equation must render, and every diagram must actually show (pictures are load-tested; links to other sites, empty slots and diagram code with mistakes fail, as in 2.50). Empty slots can be removed from there. Five confirmations.

### Kept from 2.50
- **Write it yourself, no AI** (Manual) is on the first screen.
- **Retry part N** on Check when part of a long week failed twice; its topics go back in place.
- **Publish just one topic** is on Ready to publish, behind the same checks and boxes. The old one-topic button in the editor view, which skipped them, is gone.

## [2.50.1] - 2026-12-09

### Changed
- **Adire pattern toned down across the app.** The page texture is sparser (same motif, 144px tiles instead of 96px, so about half as many on screen) and fainter in both themes (light .055 to .03, dark .11 to .05). The green bands and dark panels are fainter too (.10 to .06, .07 to .045). The kente stripe is unchanged (`styles/redesign/african.css`).

## [2.50.0] - 2026-12-08

### Added
- **Studio follows the handoff flow: Compose, Check, Review, Publish, Live.** (Contributor Studio handoff, screens 4b, 4c, 5, 6 and 8; `routes/studio/CheckSteps.tsx`.)
  - **Check what we found:** after Generate, Import or Manual, the Studio shows what it found, with counts of topics, sections, equations, diagrams and questions. It lists every topic with its numbered sections, shows each equation rendered, lists every diagram with its status, and gives the question totals. Then "Looks right" or "Fix something".
  - **Diagrams needed:** a second prompt to copy, for all diagrams or one at a time. It holds the caption, where each diagram goes and what it shows, plus the style rules: Unify colours, typed labels, 16:9, nothing made up. Below it, every diagram slot can be uploaded or linked in place.
  - **Review: tap any part to edit it.** In the preview, every block opens on its own in a sheet (Edit block) and the change shows at once.
  - **Ready to publish:** all checks on one screen. Every diagram is load-tested: a picture that doesn't load, a link to another site, empty shapes or diagram code with a mistake fails the check and locks Publish (handoff rule 10). Empty slots can be removed in one tap. Formulas the fast renderer can't read are flagged. The four confirmations and "Publish just one topic" are here too, and the single-topic button now also needs every confirmation (before, it published without any).
- **Editor:** worked examples are fully editable, with problem, given values, steps and working, and the answer; they were read-only. "Undo" appears after deleting a block, quick check, recall card, section or quiz question. Changing a question's type keeps its text. A quiz question's topic is picked from a list instead of typed.

### Changed
- **Long notes split at section headings** (`#`, `1.2`, "Topic 3", ALL CAPS lines) where possible, not mid-topic (handoff rule 2).
- **One failed part no longer loses the week** (handoff rule 3). Each part gets a second try. If it still fails, the other parts come back, Check names the missing part, and "Retry part N" converts just that part and puts its topics back in place, with the quiz topic numbers kept right (`server.ts` `failedParts`).
- The Live screen says the week shows a yellow clock until a lecturer checks it.

## [2.49.4] - 2026-12-07

### Fixed
- **Studio diagram upload works for every account that can open the Studio.** The browser saves straight to the diagrams bucket, and Storage only accepts profiles that `is_author()` passes (migration 0033: role lecturer/contributor/admin or `is_admin`). The Studio also lets in admins listed in `ADMIN_EMAILS`, so those uploads were refused and the picture never saved. Storage holds no upload after 20 Nov. A refused direct save now goes through `POST /v1/studio/diagram`, which uses the same author check as the Studio. The file is saved there with the service key: JPEG/PNG/WebP only, up to 2 MB (`lib/storage.ts`, `routes/v1.ts`).

## [2.49.3] - 2026-12-07

### Fixed
- **Studio diagram pictures no longer break after publishing.** Pictures added with "…or paste an image URL" kept the link itself, and links from AI image tools (ChatGPT/DALL·E, share pages, Drive) expire or refuse other sites, so students saw a broken picture. Only two diagrams had ever been saved to our own storage. A pasted link is now fetched by the API (public https pictures only, 20 MB cap, checked to be a real PNG/JPEG/WebP/GIF/AVIF) and saved as our own 16:9 copy, the same as an upload. Diagrams that still point to another site get a "Save a copy in Unify Learn" button, and a red line in "Before you publish — check" (`lib/remoteImage.ts`, `POST /v1/studio/fetch-image`, `lib/storage.ts`, `studio/NoteBuilder.tsx`, `studio/index.tsx`).
- **A diagram picture that can't load says so** in the reader, with "Try again", instead of the broken-image icon (`components/ContentBlock.tsx`).
- **The offline worker can no longer keep a failed picture.** Storage pictures are fetched in CORS mode so the real status is seen. Only real pictures are cached, and old opaque copies are dropped (`public/sw.js`).
- **Phone reminders reach the installed app again.**
  - Every app open after sign-in now re-registers this phone with the server. Before, the phone could show notifications as "On" while the server had no subscription for it (the first save failed while the server was waking up, the row was pruned, or another account signed in on the phone).
  - A subscription made with an older key is replaced.
  - When the browser swaps the subscription, the worker moves it on the server (`pushsubscriptionchange`, `POST /v1/push/rotate`).
  - Turning notifications off in Settings is remembered, so the sync never turns them back on.
  - Subscriptions the push service rejects with 403 are pruned (`lib/push.ts`, `routes/_layout.tsx`, `public/sw.js`, `notes-engine/src/lib/push.ts`).
- **"Send me one now" tells the truth.** It reports when nothing was delivered (phone not registered, or push keys missing on the server) instead of always saying "Sent" (`routes/reminders.ts`, `routes/settings.tsx`).

## [2.49.2] - 2026-12-05

### Changed
- **Sign-ups from the contributor link get a contributor setup, not the student one.** After name, university, faculty, department and level (the admin needs the level to choose courses), they go straight to the "your application is with the admin" screen. The study-only steps (Box Boy picker, goal, study rhythm, reminders, first class) are skipped. Student and lecturer sign-ups are unchanged (`routes/onboarding.tsx`).

## [2.49.1] - 2026-12-04

### Fixed
- **"Re-send verification email" now works from sign-in.** Signing in to an account that isn't verified yet says "Confirm your email first", and now offers **Re-send verification email** for that address right there. Before, the button appeared only straight after sign-up, so anyone whose first email never arrived (for example a contributor's second, +studio account) had no way to ask for another (`routes/auth.tsx`).

## [2.49.0] - 2026-12-04

### Added
- **Lecturer-checked count per course** (designer screen C01). Each course under "My courses" on the contributor and lecturer home now shows "N weeks live · N checked by a lecturer · N waiting". A week counts as checked only when a lecturer marked it reviewed after its newest version, the same rule as the yellow clock in v2.47.0. `GET /v1/contributions` returns `weeksLive` and `weeksChecked` per course (new `weekCheckCounts` in `routes/v1.ts`). If that lookup fails, the dashboard still loads and the line is left out.
- **Student report preview** (C01). The "Student reports" card on the author home now quotes an open report ("MEE 301 · Week 2, Topic 1: “The worked example skips a step”"), so the fix is clear before opening it.

### Changed
- **How notes split into topics is now a visible choice** (C02). In AI Generate, the three options show as a list above Generate, each with a one-line explanation: *Use my headers* (recommended), *Let the AI decide* and *One topic at a time*. Before, they were hidden as a "Segmentation" dropdown under Advanced, which is now "Advanced (title, tags)". The option ids and the default are unchanged, so saved drafts keep their choice.

## [2.48.1] - 2026-12-04

### Changed
- The lecturer's class list button now reads **"Save CSV"** instead of "Download CSV" (`lecturer-course.tsx`).
- `.gitignore` now keeps these out of git: the design handoffs, reviews, documentation PDF, spreadsheet, personas, USPF evidence and archived HANDOFF.md under `docs/`; `supabase/test-users.sql`, which holds test accounts (including an admin) that share one known password; and the broken `readingStanding.json` placeholder at the root. Nothing was deleted, and the files stay on disk.

## [2.48.0] - 2026-12-04

### Added
- **Draw diagrams with shapes (drag and drop).** A Diagram block in the Studio now has three ways to make the figure: *Upload image*, *Draw with shapes* and *Diagram code (UML)*. With shapes, contributors drag boxes, rounded boxes, circles, decision diamonds, arrows, lines and labels onto a canvas (or tap a shape to drop it in the middle). They can move shapes, resize them with the green handle, bend and point arrows by their ends, type text inside, choose a fill colour, duplicate or delete shapes, and pick a short, medium or tall canvas. The drawing is saved in the note as plain shape data and shown to students as a sharp SVG on white, so it reads the same in light and dark mode. New `components/Sketch.tsx`.
- **Analogy pictures.** An Analogy block can now have a picture drawn the same way (*Add a picture with shapes*), shown under the analogy text for students.
- **Diagram code with Mermaid (UML).** Contributors can type a flowchart, UML sequence, class or state diagram, or an ER diagram as text, start from one of five templates, and see a live preview exactly as students will see it, with a clear message when the code has a mistake. It uses a Unify Learn theme (green, amber, black on white, Nunito) and `securityLevel: 'strict'`, so the output is sanitised. Mermaid (`mermaid@^11`, new dependency) loads only when a note actually has a code diagram, so the main bundle doesn't grow. New `components/MermaidDiagram.tsx`.

### Changed
- The Review checklist counts a diagram as done when it has an image, shapes or code, depending on the mode chosen. Before, only uploaded images counted. Its text now reads "… still need an image, shapes or code" and "All N diagrams are drawn".
- Notes loaded from drafts, imports or AI output have their shapes and diagram code cleaned: unknown shape kinds and colours are dropped, sizes are clamped, there are at most 80 shapes per drawing, and code is cut at 5,000 characters. A bad paste can't break the reader.
- Existing diagrams are unchanged: blocks without a mode still show their uploaded image.

## [2.47.2] - 2026-12-03

### Fixed
- **Render blueprint sync works again.** v2.47.1 added `region: frankfurt` to `render.yaml`, but the blueprint manages the original `unify-api` service (Oregon), and Render can't change an existing service's region, so the sync failed. The line is removed. The live API is `unify-api-eu` in Frankfurt, created separately in v2.35.1, and its settings are managed in its own dashboard. The CORS and build-command changes stay.

## [2.47.1] - 2026-12-03

### Security
- **Vercel refuses to install or build if the malware scan finds anything.** `vercel.json` now runs `scripts/malware-scan.mjs` before `npm install` and before the build. Reason: on 28 Nov the hidden `init` payload came back in the frontend repo (DIBBLS/Unify, commit d95be3f) with `node init` added to the build script, so every Vercel deploy since then ran it. With this guard, an infected tree stops before any project code runs and never reaches production. The partner repo gets the same change in its cleanup commit.

### Changed
- `render.yaml` matches the live setup: the API runs in Frankfurt, the same region as the database (it moved in v2.35.1 as unify-api-eu). CORS allows unifylearn.app and www.unifylearn.app as well as the Vercel address. The build command's migration step is in brackets, so `|| true` no longer hides a failed install or env check.

## [2.47.0] - 2026-12-02

### Added
- **Notes, section by section.** A topic with two or more sections (1.1, 1.2…) now opens one section at a time. Each ends with a "Continue" step that says which section is done and what's next, and a "Section 2 of 4" bar under the topic title shows where the student is. Opened sections stay open, and how far they got is remembered on the device. Recall cards and the pulse check come after the last section, and "Mark Topic Complete" appears once it's reached. Topics already completed, author previews, older versions and print show everything at once. Reason: a long topic was one very long scroll on a phone, with no sense of progress and no natural place to stop.
- **Lecturer check on every week.** The week header shows a yellow clock "Not yet checked by a lecturer" until a lecturer of the course marks the week Reviewed, then "Checked by <name>". An edit made after the check brings the clock back until they review again. "Needs changes" counts as not checked. Reason: students can tell which contributor-written notes a lecturer has looked at.

### Not changed
- Fonts and colours stay as they are.

## [2.46.0] - 2026-12-02

### Changed
- **Contributors write at most 2 courses in total** (was 2 per level), as in the Contributor Studio handoff. This applies to self-enrolling, request approval (extra courses go on hold) and admin assignment.
- **Admins can go past the limit, with a reason.** Assigning a 3rd course to a contributor, from Course assignment or the user's course list, shows a caution dialog with their current courses and asks why the person is qualified (at least 10 characters). The reason, the admin and the time are saved on that assignment (migration 0066).
- Cap audit: only courses with no reason count. Trim keeps the earliest two and never removes a course assigned with a reason. The user's course list shows "x/2 courses" in place of the per-level counts.
- **"Unify Learn" everywhere, never "Unify" alone.** The short "Unify." wordmark was removed. App text, server messages and notifications now say "Unify Learn" (for example "Tell the Unify Learn team", "Join Unify Learn free", "Not on Unify Learn yet"), and the home-screen app name is "Unify Learn".

## [2.45.5] - 2026-12-02

### Fixed
- **Profile pictures no longer log a failure on every upload.** Since v2.45.0 the picture goes straight from the phone to storage, but the storage rule that allowed this had been removed in migration 0033 (when pictures still went through the API). Every direct upload was refused, logged as "avatar-direct-upload" under admin's recent app errors, and then saved through the API fallback, so the picture worked but each upload left an error. Migration 0065 lets a signed-in user add pictures to their own folder only (no overwrite, no delete, no one else's folder).

## [2.45.4] - 2026-11-27

### Changed
- Admin Overview: the big dark banner header is back (greeting, "welcome back" and the daily proverb), replacing the slim greeting line from Review 4. The new to-approve list and the Users / Courses / Topics stats stay as they are.

### Removed
- Old product docs `docs/unify-product-v1.8.0`, `v1.11.0` and `v1.26.7` (HTML and PDF). They were out of date and nothing linked to them.

## [2.45.3] - 2026-11-25

### Fixed
- Notes: "Mark Topic Complete" keeps you where you are. Finishing a topic switches off the "leave midway?" guard, which steps back one entry in the browser history; the browser then restored the scroll from when the topic started, jumping the page up. The scroll position is now kept (also when a game round ends).

## [2.45.2] - 2026-11-25

### Fixed
- **Profile pictures upload again.** The server's fallback route looked for `data:image/jpeg:base64,` (a colon), but every real picture is `data:image/jpeg;base64,` (a semicolon), so since 7 Oct every photo that went that way was refused with "Image must be a PNG/JPEG/WEBP data URL". It now accepts any picture and decides the format from the file's bytes. When the direct upload to storage fails, the reason is logged under admin's recent app errors.

### Changed
- Studio: the yellow note under the editor is a live checklist by section (Week details, each topic, the quiz) in a fixed order. Each section shows what's left or a tick when complete, and finished sections stay where they are instead of the list shifting.

### Security
- Removed a hidden malware payload from the Vercel repo (DIBBLS/Unify): a file named `init`, scrambled code tacked onto the end of `vite.config.js`, and `node init &&` in the npm scripts.
- New `scripts/malware-scan.mjs` and a "Malware scan" GitHub Action (every push, pull request and daily) in both repos. The frontend sync refuses to run if either repo fails the scan, and copies the scan to DIBBLS/Unify.

## [2.45.1] - 2026-11-25

Studio bug sweep.

### Fixed
- Diagram upload no longer wipes a caption or description typed while the image was uploading; a failed upload shows a message, and the same file can be picked again.
- "Edit content" at the bottom of Review opens the editor in place. It used to jump back to Compose, where a generated note had no editor and Review could stay locked.
- Going back from Review to Compose no longer locks Review for generated or imported notes (the fill-everything-in gate stays for hand-written notes).
- Editing a published week fills in the course and week, so the checks, the draft and going back all work; the loader says "Opening the published week" instead of talking about the AI.
- A short connection drop while a note is generating no longer abandons the job; real failures still stop at once.
- Deleting a quiz question renumbers the rest (two questions could share a number after a delete and an add).
- Number answers accept negatives and half-typed decimals.
- Changing a block's type keeps its text (Text, Insight, Analogy, Bullets).
- "Next up" after publishing uses the real list of live weeks.
- Starting a new note clears the old warnings and hints.
- "Publishing…" shows only on the topic being published when two parts share a topic number; the delete prompt names the right topic.
- Opening a week from the Pipeline or Home while an unfinished draft is for another week keeps the draft and asks, instead of mixing it into the new course.
- Pipeline: shows a loading line and an empty message, loads every course at once (no longer stops at 8), and a live week opens for editing.

## [2.45.0] - 2026-11-25

Review 4 (25 Nov).

### Added
- **Separate sign-up links:** /join (students), /join/lecturer and /join/contributor all open the one sign-in page, with a note saying who is joining. The link never grants a role: once the profile is filled in, a request goes to the admins, and the role is given only when one approves it
- **Approval before access:** a lecturer who signs up from the lecturer link sees only a "waiting for approval" screen (no tabs) until an admin approves; they can add a photo or withdraw. Contributors from their link keep full student access while they wait
- **Admin › Lecturers & staff:** the lecturer sign-up link (copy), lecturer sign-ups waiting for approval (Approve / Decline), and the approved lecturers and admins, searchable
- **Admin › Course Contributors** is its own page in the sidebar: the contributor sign-up link, contributor sign-ups to approve, and every contributor filtered by level (100–500) and department, with the courses each one writes. "Contributors by class" moved here from Class reps
- **Admin › Course assignment:** every course and who teaches it ("11 courses, 3 unassigned"), by level or unassigned only, with Assign (lecturers and contributors; the 2-per-level contributor cap still holds) and unassign. The assigned person gets a notification
- **Class rep guide:** a step 1, 2, 3 walkthrough (class board, class list, classes and attendance) the first time a class rep opens Class, ending at the class setup checklist. "Class rep guide" on the Class page opens it again
- **Photos on the class list:** class reps see each student's photo (or their Box Boy) beside their name
- Server: GET /v1/admin/course-assignments, POST and DELETE /v1/admin/courses/:code/assign; /v1/admin/users takes level, department and courses=1; /v1/me returns pendingRole; contributor role requests are accepted again; POST /v1/avatar also takes { url } for a picture already uploaded to the user's own folder

### Changed
- **Student Home is lighter:** XP and streak are small chips in the header (the XP / Streak / Courses card is gone). The first card under Your Courses holds where you stopped (Resume), today's goal ring and the quiz average, replacing the separate goal card. Term of the Day and Revise sit under the courses as two half-width tiles; "Finish your profile" is a slide in the updates slideshow
- **Cleaner course cards:** no "Not started / In progress" pill (the progress bar says it; done courses get a tick), and topics and week shown with small icons
- **Admin Overview:** one slim greeting line; a single "Needs you" list (sign-ups to approve, unassigned courses, staff requests, app errors, cap violations, and the server's checks) that hides zero counts and says "All clear" when empty; Users, Courses and Topics in one strip (Weeks, XP and Authors moved to Analytics); "Across the modules", Recent activity and What's new folded
- **Splash:** only the five persona characters (the three extra poses are out), three on top and two below
- **"Ask your class rep a question"** is pinned flat on top of the tab bar (it measured the wrong bar height and floated above it)
- **Profile pictures upload the same way as Studio diagrams:** straight from the phone to storage, then saved on the profile (the old route stays as a fallback)
- **Studio diagram images are all one size:** cropped from the centre to 16:9 and saved at 1280×720 on the device before upload (larger originals up to 20 MB are fine). Diagrams show in a 16:9 frame in the notes and the Studio preview

### Fixed
- **Profile picture upload in Me:** after uploading (or picking a Box Boy) the app kept a cached copy of the profile for up to 15 s, so Home and the header snapped back to the old picture; choosing the same file twice did nothing; and a failed save on the server was reported as success. All three fixed, and errors now show in red
- "Unify" alone in class list and course messages now reads "Unify Learn"

## [2.44.0] - 2026-11-20

### Changed
- **Leaving midway costs 5 XP, straight away:** choosing "Leave anyway (−5 XP)" in a game or the notes takes 5 XP off at once (it can go below zero, so a student with no XP goes to −5), and a "−5 XP" pop-up in the cheer style shows as the app moves on. The earlier delayed costs are gone: no 10% score cut, no smaller XP on the next finish, and topics always earn 10 XP when finished. A double tap can't charge twice. The notes still offer to take you back to the topic you left
- **Encouragements and teases use the cheer pop-up:** the same shape and animation as the cheers (smaller words, a little longer on screen, amber after a miss), replacing the separate bubble with Box Boy

### Added
- Server: POST /v1/xp/left records a −5 XP leave (students only)

## [2.43.2] - 2026-11-20

### Changed
- **The same cheers in every game:** a right answer in Fill the gap and True or False now gets the cheer pop-up (True or False's small inline "Right!" is gone); Keywords no longer shows a second "Nice one" / "Bonus word" toast on top of the cheer. Misses get the kind-word pop-up in Keywords and Crossword (on Check) too, and Keywords now teases when you go quiet, like the others
- **Typing stays in the middle:** in Term of the Day and Crossword, the row or square you're typing into is centred in the part of the screen above the phone keyboard (after the keyboard opens and after each guess), instead of being pushed past the top of the screen

## [2.43.1] - 2026-11-20

### Changed
- **Term of the Day: which try, as a pop-up:** instead of a number beside each row (taking space), each new try pops up like a cheer ("Try 3 of 6 · 4 tries left", "Last try!"), with no sound. The board is back to full width

## [2.43.0] - 2026-11-20

### Added
- **Every game is timed:** Match-up (12 seconds a term), True or False (15 a statement) and Fill the gap (20 a gap) now run a countdown, from 1½ to 6 minutes, shown under the progress bar; when time's up the round ends with what you've answered and still counts. Term of the Day has 5 minutes a day, starting from the first letter typed (only while on screen, kept if you come back); running out ends the day unsolved, like using all six tries. Keywords and Crossword keep their pick-your-time clock
- **Term of the Day rows are numbered:** each row shows which try it is (1 to 6), the one you're on in amber
- **Term of the Day blurs the misses:** in past guesses, letters that aren't in the word blur out, so the exact (green) and close (amber) letters stand out

### Changed
- **Leaving midway costs 5 XP:** a topic left midway earns 5 XP instead of 10 when it's finished; a game left midway means the next finish of it that week earns 5 XP less (or takes 5 XP back on a replay, which earns none), on top of the 10% score cut. The warnings, the notice when you come back and the finish screen all say so
- **Keywords wheel:** no green rim; the dish sits on a thick dark edge with a shadow on the page. The letters keep their newer look, glow and shadow, and no longer darken when tapped (no focus ring or press dimming)

## [2.42.1] - 2026-11-20

### Changed
- **Keywords wheel depth you can see, light mode too:** the dish now sits in a raised green bevel ring (bright on top, deep green below, a shine along the top) with a thick edge under it and a real shadow on the page, and the dish is more clearly sunk (shadowed at the top, lit along the bottom)
- **Wheel letters press like before:** the letter buttons are back to their earlier look and reaction (a flat cream tile on a small edge that turns green and grows when picked), without the darker shadow and glow

## [2.42.0] - 2026-11-20

### Added
- **Drag and drop on the timetable:** in the day view, hold and drag a class to a new time, or drag its bottom edge to change when it ends; times snap to 15 minutes and show as you drag. Holding and dragging on empty time sets a new entry from there to there and opens the add form with those times filled in. A quick swipe still scrolls the page
- Class reps drag the class times (asked first, since it changes the whole class's timetable every week; the class gets a bell and push saying the new time). Everyone can drag their own timetable entries. Lecturers' view of class times stays read-only
- New: moving a class time or an own entry on the server (PATCH /v1/timetable/:id with day, start, end; PATCH /v1/lecturer/own-slots/:id)

## [2.41.0] - 2026-11-20

### Changed
- **One progress bar everywhere:** every progress bar in the app (home course cards, course weeks, revision, Studio converting, recall, class join and study bars for lecturers, and all five games) is now the same chunky bar at the same height; in a game it takes that game's colour with the light sweeping across
- **No progress bar on the notes:** the bar under a week's title is gone; the topic tabs still tick off what's done
- **Encouragements pop up:** the kind words after a miss and the teases when you go quiet now pop up at the top in a bubble with Box Boy (spring in, a wobble, float away) instead of sitting in a line of text

### Added
- **Leaving midway asks first:** in all five scored games and in the notes, leaving a round or an unfinished topic midway (Back, the tab bar, any link, or the phone's back gesture) asks "Leave anyway?" first
- **And it counts after:** leaving a game midway means the next finish of that game for that week scores 10% less; the game says so when you open it again and the finish screen shows the cut, then it's cleared. Leaving a topic midway is remembered, and the week shows "You left Topic N midway" with a button back to it until it's done

## [2.40.0] - 2026-11-20

### Changed
- **Type with your own keyboard:** Term of the Day and Crossword use the phone's (or computer's) own keyboard instead of one drawn on screen. Tapping the boxes or a square opens it, and the row or square you're typing into is kept in view, so there's no scrolling to see your letters
- **Term of the Day says what to do first:** a short "How to play" (tap the boxes, type a word from your notes, press Enter, what green, amber and grey mean) shows until the first guess and stays one tap away after; the row you're on is outlined, and a strip of letters tried so far keeps the colours the drawn keyboard used to show
- **Games have colour and life:** each game has its own gradient on the app's green to amber scale (its buttons and progress bar), progress bars shimmer as they fill, answers squash and spring when tapped, letters pop into Term of the Day's boxes, and a perfect score gets a bigger confetti burst
- **Encouragement in games:** a kind line after a miss, and a light tease if you go quiet for 25 seconds mid-game (Term of the Day, Crossword, Match-up, True or False, Fill the gap)
- **Welcome back after 2 days, not 7:** a short break gets a teasing hello and a Term of the Day button; a week or more keeps the gentle version
- **The installed app can rotate** to landscape (it was locked to portrait)

## [2.39.2] - 2026-11-20

### Changed
- **Spoken welcome and cheers are a little faster** (1.1x, was 0.95x), still one steady voice

## [2.39.1] - 2026-11-20

### Changed
- **Keywords wheel has depth:** a sunken dish with a raised green rim, letter tiles that stand up off it, and a soft green glow on the letters you've picked
- **Steadier spoken welcome and cheers:** one voice chosen once per visit (no switching voice part-way when the browser's voice list arrives late), whole sentences instead of short phrases, and the same calm pace for the welcome and every cheer

## [2.39.0] - 2026-11-20

### Added
- **True or False** (new course game): a meaning from the week's notes and a key term: does it describe that term? About half are true; a wrong answer shows the right term. Streak cheers, 10 XP on the first finish
- **Fill the gap** (new course game): a sentence from the week's notes with a key term taken out; pick it from four of the week's terms. 15 XP on the first finish
- Both appear under Practice this week, on Games, with their own icons, scores and leaderboards (migration 0064)

### Changed
- **Opening the app is one calm screen:** a signed-in student sees the same Box Boy loading screen from the moment the app opens until Home, with no sign-in form, splash or second loading design flashing past. Loading screens that follow each other no longer fade in again or change their proverb, a very fast sign-in still holds the screen for a moment, and pages whose access is already known open without a "Checking access" flash
- **Games load with dealt letter tiles** instead of grey skeleton blocks

## [2.38.6] - 2026-11-20

### Changed
- **Badges on Me are bolder:** earned badges get a larger amber medal, an amber frame and heavier labels; badges still to earn are readable instead of faded

### Fixed
- **One server pause is one alert:** the stall check looks at the newest minute only, so a single pause no longer shows as five "Server stalling" alerts in a row, and a pause while the server was starting is logged as waking up, not as stalling

## [2.38.5] - 2026-11-20

### Fixed
- **Install prompts say "Unify Learn"**: the install bar and the "already installed" message no longer say bare "Unify"

## [2.38.4] - 2026-11-20

### Fixed
- **The app on unifylearn.app can reach its server:** the server always accepts the app's own addresses (unifylearn.app, www.unifylearn.app and the old vercel.app address) on top of `CORS_ORIGIN`, so the new domain works without waiting for that setting

## [2.38.3] - 2026-11-20

### Changed
- **New address: unifylearn.app.** Link previews, search engines (canonical address, sitemap, robots), share-link previews and the Supabase email templates use https://unifylearn.app. Links to unifylearn.app and to the old unify-virid.vercel.app both open inside the app, and the old address keeps working. The server takes its link address from the first entry of `CORS_ORIGIN` (set it to `https://unifylearn.app,https://www.unifylearn.app,https://unify-virid.vercel.app`); the built-in fallback is now the new address

## [2.38.2] - 2026-11-20

### Fixed
- **Admin alerts say why an email didn't go:** instead of "email provider did not accept it", the alert log names Brevo's reason in plain words (for example, Brevo blocking the server's IP address, a rejected API key, an unverified sender, or today's budget being used up)
- **A failed alert email isn't retried every minute:** the same problem tries again after 15 minutes
- **Waking up isn't an emergency:** on the free plan the server sleeps after 15 minutes without traffic, and the first minutes after it wakes are slow by nature. Stalls and slow responses in the first 6 minutes after start are logged as "Server waking up" / "Slow while waking up" and not emailed
- **Slow-response alerts name the slowest parts of the app**, so the cause is visible from the alert itself

## [2.38.1] - 2026-11-19

### Changed
- **The Studio's Pipeline has its own page** (/studio/pipeline). The Studio shows a link to it instead of loading every taught course's weeks and materials each time it opens, so the Studio opens faster and the Pipeline's code only downloads when it's opened. Picking a week there opens the Studio with that course and week filled in

## [2.38.0] - 2026-11-19

### Added (migration 0063)
- **Daily goal:** a ring on Home fills with today's XP towards the student's goal: Light (10 XP, about one topic), Steady (20) or Serious (40), set in Settings. Meeting it plays a chime (and a spoken well done, if voice is on) once a day
- **Streak freeze:** one missed weekday in any 7 days is forgiven automatically, everywhere a streak shows (Home, the streak screen, the weekly email). The streak screen marks frozen days in blue and says when a freeze saved the streak. Weekends stay free
- **Sound effects:** a chime for right answers and finished topics, a soft bump for a wrong answer, a fanfare for finishing a game, passing a quiz or a perfect score, and a sparkle for the daily goal. Made in the browser (no downloads, works offline); on by default, off switch in Settings
- **Voice cheers:** the spoken welcome (which greets the student by name) also cheers them on by name when they finish a topic, get a perfect score, meet the daily goal or finish a game. Same switch in Settings, still off by default and never in quiet hours
- **Progress through a week:** a bar under the week's title fills as topics are finished. A perfect quiz shows a "Perfect score" badge
- **Badges on Me:** 12 milestones (streaks of 3, 7, 14 and 30 days, first and 25 topics, first and 10 quizzes, 25 terms mastered in games, 5 Terms of the Day, 500 and 1,000 XP), worked out from what the app already records
- **Match-up game:** pair each of the week's key terms with what it means, four pairs a round, from the week's notes. Perfect runs get a "Perfect!" cheer. On the Games page and at the end of every week, with its own icon; saves scores and XP like the other games (15 XP the first time)
- **Courses saved for offline by themselves:** on Wi-Fi, every published week of the student's courses is saved in the background; on mobile data Home asks first ("Not now" waits 3 days); never on Data Saver

### Changed
- **Find courses lists the student's added courses first** in every level and in search results, then the rest
- **Saved weeks always open offline:** the offline worker now also reads weeks saved for offline (before, a saved week only opened if it had been viewed too), and up to 300 weeks are remembered (was 30)
- **"Unify Learn" naming:** "Install Unify Learn on this device", the scanner's instructions for students, an admin heading and the spoken welcome no longer say "Unify" on its own

## [2.37.1] - 2026-11-19

### Changed
- **Each course game has its own icon, the same everywhere** (Home, Games, the course page, the end of a week): Keywords is a word (you spell terms), Crossword is a grid, and Term of the Day is its coloured tiles (you guess a word in tiles). Term of the Day on Home and Keywords no longer share the generic game-controller icon

## [2.37.0] - 2026-11-19

### Added
- **Welcome email:** a student who finishes onboarding for the first time gets one email with their name, the courses assigned to them this semester, and a button straight into Week 1 of the first one (or a pointer to Find courses when their department's courses aren't on yet). Sent once, in the background so finishing setup never waits, at "update" priority within the daily email budget; test accounts are skipped. The in-app welcome in the bell stays

## [2.36.0] - 2026-11-19

### Changed
- **The app opens from the phone:** after the first visit, opening the app no longer waits for the network. The page saved on the phone opens straight away (only when every file it needs is saved too) and the newest version downloads in the background. On a simulated Nigerian 4G phone the screen is ready in about 0.15 s instead of 1.4 s, and it opens the same way offline. A reload always fetches the newest version, and after a release the next open picks it up
- **Lighter first open:** the course list, course page, week reader and Me load when first needed (and in the background once Home is idle, so the first tap stays instant). The main code a phone downloads first drops from 117 KB to 83 KB

## [2.35.2] - 2026-11-19

### Fixed
- **The "Install Unify Learn" box no longer covers the main button** on phones: it is hidden on screens without a tab bar (welcome, sign-in, onboarding, Term of the Day, chat), where it sat on top of Next or the keyboard. It still shows on Home and the other tabbed screens

## [2.35.1] - 2026-11-19

### Changed
- **The API now runs in Frankfurt** (`unify-api-eu`), next to the database and closer to Nigeria: first requests answer in about a third of the time they took from Oregon. The app, the offline worker, share-link previews and the keep-alive check all fall back to the new address, and the app warms its connection to it on load

## [2.35.0] - 2026-11-19

### Added (migrations 0060, 0061, 0062)
- **Students never pick courses:** onboarding ends on the level step. Each student is enrolled in their class's compulsory and required courses for the current semester, from the faculty's course sheet (department + level, `course_departments`). Electives and carryovers are added from Find courses
- **Courses follow the student:** changing department or level, the admin switching the semester, and promotion all swap the class courses on their own. Only courses the app added are swapped (`enrollments.auto`); courses a student added stay. Students who signed up earlier with no courses get theirs when the app next loads
- **Promotion starts the new session:** Promote all moves every student up a level and sets the First Semester. Carryovers students added from lower levels stay; last level's courses go; graduates keep none
- **Delete my account needs an emailed code:** after typing DELETE, a 6-digit code goes to the account's email (good for 15 minutes, 5 tries, one a minute, six a day)
- **Scan attendance on every open week** of a course page, and a week's content is labelled as parts of one week, not separate classes
- **The weekly summary email also lands in the bell**

### Changed
- **Faster loading:** the course list is built once a minute on the server, Home's course cards fetch progress in one request, Home's panels no longer wait on each other, and the app falls back to its saved copy after 2 seconds instead of 4.
- **Course cards** without a cover show a book icon instead of a persona

### Fixed
- **Term of the Day:** the tab bar no longer covers the on-screen keyboard; the keyboard stays pinned to the bottom of the screen
- **Class list and attendance pass** show a loading message instead of an empty white box while they load

## [2.34.1] - 2026-11-18

### Fixed
- **Tapping a notification opens what it's about** (the timetable for a class change, the week for new notes, the class board for an answer, where you stopped for a study reminder) instead of Home. When the app was already open, the tap used to bring it forward on whatever page it was on; now that window goes to the right page. Full web addresses of the app open inside the installed app
- **The bell** handles the same links, opens outside links in the browser, and old notifications that pointed at the retired /dashboard page now open Home

## [2.34.0] - 2026-11-18

### Added (migration 0059)
- **Email works within Brevo's free plan (300 a day, shared with sign-in emails):** the app keeps a daily count and spends it by priority, so the important emails always have room: codes and alerts first, then class cancelled or moved and live wires, then answers, class board posts, announcements and new notes, then the weekly summary. About a fifth stays free for sign-ups and password resets. Set `BREVO_DAILY_LIMIT` on Render after upgrading Brevo. Admin, Email check shows today's count
- **Email as the backup for push:** class cancelled, moved or running late, live wires, class board announcements, polls and answers are emailed to students push can't reach (no push on any device), so nobody misses them and the budget isn't spent on people who already got the notification
- **Weekly summary email:** new notes in your courses this week, your streak, and a link back to where you stopped. Each student gets theirs on their own day of the week at 5 PM, students without push first, using what's left of the day's budget
- **Settings, Notifications:** "Class updates and a weekly summary by email" (on by default)

## [2.33.2] - 2026-11-18

### Changed
- **Every email has the Unify Learn design:** warm off-white page, near-black header with the "Unify Learn." wordmark and Box Boy in his green ring, a serif headline, a green button, and the "Built for the ones who build." footer. Covers new notes, announcements, role changes, staff requests, the class-list code, admin alerts, the email check and the sign-up, invite and password-reset templates (paste these into Supabase from notes-engine/emails)
- **"Unify Learn" everywhere in emails and labels:** subjects ("Unify Learn: …", "… is your Unify Learn class-list code", "[Unify Learn alert] …"), footers, and the live wire and class-list history labels that said plain "Unify"
- Names and messages people typed are escaped in emails

## [2.33.1] - 2026-11-18

### Fixed
- **Term of the Day opens much faster:** today's word is kept on the phone (opening it again is instant), every course's week list loads at once and up to three weeks' notes load together, and Home gets the word ready in the background so Play opens straight away. The word is still the same for everyone in the course

## [2.33.0] - 2026-11-18

### Added (migration 0058)
- **Term of the Day:** a daily word game. Guess one key term from your course's notes in 6 tries; letters turn green (right place), amber (in the word) or grey (not in it). The clue from the notes opens after the third guess, and "One letter away!" shows on a near miss. The word is the same for everyone in the course that day and changes at midnight; the course rotates daily through your courses (or pick one). Solving it counts as today's study (+10 XP, streak). The result shares to WhatsApp as coloured squares, with no letters, so nothing is spoiled. It shows how many in the course solved it today, your solve streak and best streak, and opens the week the word came from. On Home (in place of the course games card, with a link to all games) and at the top of Course games

## [2.32.0] - 2026-11-18

### Added (Review 3; migrations 0056, 0057)
- **Class board (C3, C4):** the live wire sits on top of the Class page, with All / Announcements / Questions / Polls. Students ask their class rep from a bar at the bottom ("Your class rep sees your name. Classmates see the question once it's answered"), and classmates can add "Same question". The class rep posts an Announcement, a Poll (2 to 4 options, optional closing time) or a Live wire, answers the questions waiting or turns one into a poll. Questions waiting also show as a count on the class rep's Home. Everyone in the class gets a bell and push for new announcements and polls; the asker (and anyone with the same question) is told when it's answered
- **Streak screens (C5, C13, C14):** on the day's first open, a black screen with the streak, this week's days and "Continue studying" (or "Keep going"); the green milestone screen at 3, 7, 14 and 30 days. Weekends are free: they never break a streak. Students back after a week or more get the Welcome back card instead
- **New intro slides** from the 22 student interviews: "All in one place", "Your phone is your note", "Remember what you learned", "You'll know first", green and black alternating
- **Study times in onboarding:** "When do you usually find time to study?" Pick morning, afternoon, evening and/or late night, each with its own time; they become the reminder times. Late-night reminders (10 PM to 6 AM) only with the student's yes, asked there and in Settings
- **Course games get their own spot on Home**, and a "Link your matric number" slide leads the Home slideshow (in place of the guide) until the student has linked

### Changed
- **Reminder rules:** at most one follow-up about 105 minutes after a reminder if the student still hasn't studied, and never more than 3 study nudges a day (class alerts don't count)
- **Live wire is for emergencies only:** the card says so, the countdown is gone for everyone, the send form carries the emergency-only warning, and live wires now come through quiet hours
- **All pop-ups use the app's own design:** every browser confirm and prompt (end a live wire, remove a class time, unlink or remove a student, cancel a class, turn down a request, and more) is now an in-app dialog
- **Home course cards are all the same size**
- **Onboarding:** the Next / Continue button is always visible in a bar at the bottom (C12); the study rhythm reads "We suggest 25 minutes of reading, then a 5-minute break."; the glowing-phone and glowing-key Box Boys are replaced by the cheering one
- **Timetable:** the selected day is yellow
- **Course game questions** skip heading words such as "topic", "week", "introduction" and "summary"

### Hidden for now
- **CGPA target** (Home, Me, Settings and onboarding) until setting it works properly
- **Course game leaderboards**, to come back as a new feature (scores are still saved)

## [2.31.1] - 2026-11-18

### Fixed
- **Home course cards:** with a long course title or several lecturers, the lecturer line ran over the "x of y topics" line. Cards stay square when everything fits and grow taller when it doesn't, so nothing overlaps

## [2.31.0] - 2026-11-18

### Changed (Review 3: new persona art, C15)
- **New Box Boy personas:** five different people at a glance, each with its own pose, outfit and circle colour, on the splash screen, the persona picker and profile pictures. In the review's order: Goal-Driven, Concept-First, Collaborative, Multi-Commitment, Comeback. Everyone keeps the persona they picked
- **Persona picker (C15):** arrow buttons right beside the big avatar, "1 of 5" with dots (tap a dot to jump), swipe on the avatar, and Continue stays on screen without scrolling

## [2.30.0] - 2026-11-18

### Added
- **Students can set up their own timetable** (Timetable → My own): study time, labs, or a class their rep hasn't added yet, with their courses one tap away. Only they see it. Students whose class has no times yet get a "Set up my own timetable" button. Up to 60 entries each

### Fixed (scalability pass; migration 0055, see docs/SCALABILITY.md)
- **Notifications past the first 1,000:** the database returns at most 1,000 rows per request, so pushes, announcements, live wires and personal reminders silently skipped everyone after the first 1,000 devices or users. They now page through everyone
- **Course lists past 1,000 weeks of notes:** course lists, search and the studio read the whole weeks and notes tables, which cut off later courses' week counts. Now paged and cached for a minute (cleared when notes or courses change)
- **Class rep confirm reminders** run in a fixed handful of database calls instead of one per course, class and rep, every minute
- **Indexes** for "who takes this course", attendance by session, progress and quiz stats by course, and class audiences

## [2.29.0] - 2026-11-18

### Added (Review 3: C7, C8, C9, C11, clear class list; migration 0054)
- **Class rep Home (C7):** one quiet tools row (Post, Questions, Class list, Live wire) and a **Confirm today** card listing the day's classes in the rep's courses, each with Confirm (the class is told) or its status (confirmed, cancelled, moved, running late). From 5 PM it shows tomorrow's classes instead
- **Class size on the Class page (C8):** how many students are on the class list and how many have joined, with a bar. Home's Post opens the post box directly, and Questions opens the Questions filter
- **Class rules (C11, Class page → Class rules):** when classes get confirmed (the evening before, 2 hours or 1 hour before; the class rep gets a push reminder then for each class not yet confirmed) and the latest a lecturer can cancel (by 6 PM the evening before, 2 hours, 1 hour, or any time). After the cut-off a lecturer's cancel is refused with a note to ask the class rep or send a live wire. One rule covers all the rep's courses
- **Clear the whole class list** in one go, for a wrong file: confirm by typing CLEAR. Claims are released and attendance already taken is kept; the history shows who cleared it

### Changed
- **Manage courses (C9):** levels open in place (your level open first), each with a First / Second semester switch and its courses to add or remove. Search, carryovers and locks work as before
- **No "Send a live wire" button on Home** (it lives under Live wire in the tools row), and the class rep's Home shows live wires without the countdown

## [2.28.0] - 2026-11-18

### Added (Review 3: C1, C2, C10; migration 0053)
- **New course page order:** big course title, a short introduction, the lecturers, a "Link your matric number" prompt (until the student has linked), then the weeks
- **All 12 weeks on the course page**, as compact rows. Each row has a tick (came), a cross (missed) or an empty circle (not held yet) for every class, with a legend. Weeks not published yet still show, greyed, with their lecturer. The "Attendance 7 of 8" count sits beside the week bar
- **This week's classes have dates.** Today's class has Read notes as the main button and a small Pass button beside it, with "Show your pass at the door when the scan opens"
- **More than one lecturer per course:** overlapping circles, "3 lecturers", one row each with their weeks ("Wk 1–4"). The lecturer teaching this week is highlighted. A lecturer not on Unify Learn yet shows by name only; once a lecturer with the same surname joins and teaches the course, their profile shows instead
- **Class rep sets a course's lecturers and their weeks** (Course page → "Set lecturers and their weeks"): 1–4 lecturers, names, first and last week each (moved when a lecturer starts late), plus the course's short introduction

### Changed
- **The attendance pass opens from the week** (course → week → Pass). It says "Week 4 · Class 2" with the course and class name, and goes back to the course. The "A screenshot won't work" line is gone ("New code in 0:21" instead), and the pass says the week shows a tick once you're scanned
- The student's own week-by-week attendance grid under the weeks is gone (the week rows show it now); class reps and lecturers keep Take attendance and the registers there
- "Tell Unify Learn" on the pass (was "Tell Unify")

## [2.27.18] - 2026-11-18

### Fixed (Review 2 and Review 3: "students are signed out about every 30 minutes")
- **No more idle sign-out.** The 30-minute inactivity timer is gone; students stay signed in until they log out
- **Keep me signed in is on by default** (was "Remember me", off by default), so closing the app or the phone killing it in the background no longer signs anyone out. Unticking it on a shared phone is remembered on that device and also applies to Google sign-in
- **A server or network hiccup no longer signs people out.** The API answers "try again" (503) instead of "invalid session" when Supabase Auth is slow or unreachable, and a background check only revokes a session that Auth actually rejects. The app refreshes the session before giving up and only signs out when Supabase refuses the refresh

## [2.27.17] - 2026-11-18

### Added (migration 0052)
- **IPE 305 Metrology** (300 Level, First Semester, Dr. V.D. Obasa), confirmed after the 2026/2027 sheet listed IPE 305 twice

### Changed
- Superseded documents moved to `docs/archive/` (PRDs, reviews, handoffs, redesign plans, v1.x developer report). Every document is also gathered in `docs/Unify-Learn-Documentation.pdf`, kept locally and out of git

## [2.27.16] - 2026-11-17

### Added (migration 0051)
- **2026/2027 course list**: every course in the faculty's First Semester list (200L to 500L, six departments, `docs/engineering_courses.xlsx`) is in the app at its level. Insert only: existing courses keep their titles. IPE 305 is left out until its title is confirmed (the sheet lists it twice)
- **Lecturer names on the course page**: until a lecturer on Unify Learn teaches the course, the course page shows the names from the faculty's list ("not on Unify Learn yet"); a lecturer who joins replaces them

### Fixed (Review 3)
- The app's name is "Unify Learn" everywhere in the setup sheet and the test reminder, never "Unify" alone
- Reminders no longer promise a fixed number of questions

## [2.27.15] - 2026-11-17

### Added (migration 0050)
- **Study reminders** (Settings › Notifications): a push at your own times (up to four, Lagos time). Until you pick times they follow the study time from sign-up plus an evening nudge. Students who have already studied that day are skipped. "Send me one now" tests the whole chain
- **Reminders for everyone** (Admin › Reminders): title, message, link, time, days of the week and audience (everyone, students, lecturers, lecturers and contributors); bell + push; pause, edit, delete, "Send to me". Starts with "Plan your week", Sundays at 6 pm
- **Get Unify ready on this phone**: until the app is installed (phones) and notifications are allowed, every app open starts with a two-step sheet (Install, Allow notifications) with iPhone and blocked-permission help. "Later" hides it until the next open

### Changed
- The Unify U icon sits beside "Unify Learn" in the top bar on phones
- The status-bar notification icon is now a white U (like WhatsApp's chat bubble) instead of a blank square

## [2.27.14] - 2026-11-13

### Fixed
- **Remember me** stopped working about an hour after signing in (Supabase rotates the refresh token and the remembered copy went stale): the remembered sign-in is now re-saved on every refresh, for the same person only. Remember me ticked before **Continue with Google** now survives the redirect. (The 30-minute idle sign-out still applies.)
- **Lecturer views**: Weeks shows an error with Try again instead of loading forever; "+ Add practice questions" is available before any week is published; switching weeks no longer shows the previous week's most-missed list; Classroom's today list shows classes at their real times with Cancelled / Running late / Confirmed and its Attendance buttons open the right course and class; Classroom's empty state points to adding your courses; Home's "Later today" leaves out cancelled classes; tapping a day in My own timetable's week view opens it

## [2.27.13] - 2026-11-13

### Added (design L09, L11, L16, L17; migration 0049)
- **Most missed questions** in the lecturer's Report: per week, the quiz questions with the highest wrong rate (quiz attempts now record which questions were asked and missed; counts from this release on)
- **Practice questions**: lecturers add multiple-choice questions (with the right answer, an optional explanation and week) from the Report; students answer them in the course's Practice tab with instant feedback and a score
- **Spot check** on the register: 10 random students marked present, one at a time, Here / Not here; "Not here" takes them off the register
- **My own timetable** for lecturers: a Class timetables / My own switch on Timetable (same day and week grids) to add office hours and other duties only they see; also a row on Me
- **Studio** tile on the lecturer's Classroom page

## [2.27.12] - 2026-11-13

### Added (Review Round 2: lecturer side, phase 3; migration 0048)
- **Lecturer ↔ contributor messages**, one thread per course for everyone who teaches it (students never see it): bell + push on new messages, unread counts, a Messages tab on the lecturer's course page, a Messages page (/messages), and links from Classroom, Me and the contributor's My courses
- **Lecturer course page to the design (L10–L15)**: header with the course title, level, contributors and student count; **Weeks** shows each week's state (notes reviewed with classes held and % who came / notes ready to Check with Mark as reviewed or Needs changes / materials received / waiting for your materials with Send) and a "Tell this class something" card; **Report** adds stat tiles and "studied, by class" for a chosen week; **Attendance** adds the average card and Lowest first / Below 75% / A–Z; **Post** picks which students (every class or one class) and the kind (notice, test, assignment, exam, reminder). A "Needs changes" note also lands in the course's messages
- **Lecturer Me (L17)**: My courses, Waiting for Head of Class, Messages

## [2.27.11] - 2026-11-13

### Changed (Review Round 2: student side)
- **Course page (design S23)**: the course's full title and semester, lecturer cards (photo, title, department, bio; tap for their profile), Save for offline (every published week) and Report a problem (pick the week), and a Week X of 12 bar. Weeks are expandable cards (badge, classes done, quiz, attendance) that open to the week's classes (read / up next), attendance for each class held (a dot per class), the week's quiz and the notes. Weeks the semester has reached without notes show "Notes land soon". The attendance card with My pass sits under the weeks
- **Square course cards on Home** (two per row on phones): lecturer photos and status, the course, progress
- Course page and Home skeletons match the new layouts

## [2.27.10] - 2026-11-13

### Added
- **Confirm class / Running late or cancelling?** on the lecturer's today-class card (design L07, L18): a status pill (Not confirmed, Confirmed, Running late, Cancelled), Confirm class, running late by +10/+15/+30/+45 min or a picked time, cancel today's class with a note, and Undo. Students taking the course get a bell + push; their timetable shows the class at its new time with "Running late" or "Confirmed" (migration 0047)
- **Lecturers edit their title, bio, contact email and handles on Me**, with a link to see their profile as students see it

### Fixed
- The lecturer Home loading screen showed two hero cards; it now shows only the header (today's class card appears only when there is one)

## [2.27.9] - 2026-11-13

### Fixed
- **Timetable didn't open for lecturers**: the route only admitted students, so the lecturers' Timetable tab bounced them to Home
- **Loading skeletons**: lecturer Home has its own (header, today's class, courses by level) instead of the author dashboard's; the timetable shows a time-grid placeholder; onboarding steps, Live wire, Course games and Manage courses get shaped placeholders instead of text or a blank screen

### Added (Review Round 2: lecturer side, phase 2; migration 0046)
- **Lecturer onboarding, six steps (design L01–L06)**: Send it once · what should we call you (title + name) · your department · what are you teaching (any department, any level, semester switch and search) · let students know you (photo, bio, contact email, links; optional) · your courses are set
- **Lecturers add the courses they teach**: works straight away; each class's rep gets "Is Dr. X your MEE 301 lecturer?" (bell + push) and answers on the class board (design S62). Until a class confirms, the course shows **Waiting for Head of Class**, and posts and PDFs only reach classes that said yes. Admin-assigned courses work as before
- Lecturer public profile shows title, bio, contact email and links

## [2.27.8] - 2026-11-13

### Added
- **Faculties & departments managed in Admin** (Academics): add, rename, move, retire/restore departments; add faculties and set them Open / Coming soon / Not open yet. Renames carry to everyone already in them (profiles, class lists, class boards, class rep requests, live wires, roles). Every picker (onboarding, Me, lecturer setup, admin roles, admin pickers) reads the one list, with the built-in list as fallback (migration 0045, seeded with today's data)
- **Send a PDF** (lecturers, on Classroom and each course's Post tab): the PDF is compressed on the phone (~150 dpi, up to 25 MB in; the original is kept when it wouldn't shrink), uploaded straight to storage, saved to the course's materials for the contributor, and posted to every class taking the course with bell + push

### Changed
- **Lecturer tabs: Home · Timetable · Classroom · Me**. Home stays the new design view; Classroom is the former Classroom page (today's classes, attendance, tiles) plus Send a PDF

## [2.27.7] - 2026-11-13

### Changed (Review Round 2: lecturer side, phase 1)
- **Lecturer Home** (design L07/L08): name and department, today's class (now or next) with Open attendance scan, the meeting link and Post to students, a nudge to add a photo, then **Your courses** one level at a time (100L–500L tabs) with student counts
- **Lecturers no longer see** Published notes, Next up, My contributions, Studio or the My Classes card; their tabs are **Home · Timetable · Class · Me**
- **Timetable for lecturers**: every class they teach (time grid and week view), read-only
- **Class times belong to class reps**: lecturers can't add, edit or remove class times (server-enforced); they can still cancel or move their own class for a week and set the online link. My classes hides slot editing except for admins
- **Admin › Courses per level** and **Admin › All content** are grouped by level (tabs with counts), then by semester; search spans every level

## [2.27.6] - 2026-11-13

### Added
- **Course locks in Manage courses** (same rule on the server): lower levels stay open for carryovers; higher levels show a lock ("Opens when you move to 400 Level") and can be looked at but not added; in a student's own level the next semester opens once the running semester's teaching weeks are over (or the admin switches semester). Courses already added can still be removed
- **"Session finished: promote students"** on admin Overview once the Second Semester's weeks are over; students move up only when an admin presses Promote
- **Contributor onboarding**: four short screens (the job, your courses, writing in Studio, fixing reports) the first time a contributor opens Home after being assigned, and again when their courses change; "How it works" reopens it

### Changed (Review Round 2, contributor side)
- The green "My Classes" timetable card shows for lecturers only, not contributors
- "My contributions" is now **My courses**, with a line saying what it holds; rows read "12 notes live · 5 written by you"
- Contributors are only ever assigned by an admin: the server refuses contributor applications

## [2.27.5] - 2026-11-13

### Changed (Review Round 2)
- **Timetable as a time grid**: the day shows classes as blocks at their real times (8am–6pm, stretched to fit), side by side when they overlap, with a now-line; the class on now is dark with NOW, the next one amber-outlined with NEXT, finished ones faded; cancelled, not-confirmed and moved keep their colours (a moved class sits at its new time). Class reps keep remove, online classes keep Join
- **Today's class is the call to action**: a dark card with Box Boy above the grid ("Happening now · till 12pm" / "Up next · in 25 min") with Open class and Join class
- **Box Boy stays on the timetable** beside the title whether or not there are classes
- **Day / Week switch** (remembered): the week view lays Monday–Friday (and a weekend day with classes) side by side, today highlighted; tap a class to open that day
- **Keywords shuffle** is back to letters gliding straight to their new places (the swirl is gone); a shuffle always gives a new order

## [2.27.4] - 2026-11-13

### Added
- **Report a bug** (Me, and "Keeps happening? Report this problem" on error and crash screens): what went wrong and what you were doing, with the screen, app version and device attached automatically. Every admin gets it on their bell; Admin › Health › Bug reports lists them (open / resolved) with Mark resolved and Reopen (migration 0044)

### Changed (Review Round 2)
- **Home** shows "Week X of 12" once, on the semester tracker; the line under the greeting is just level · department · faculty ("400 Level · …")
- **Manage courses** opens by level (100L–500L, with counts and "your level"), then semester (with counts), then the courses to add; a trail steps back, and search covers every level (carryovers, other levels)
- **My pass** left the Class board: it sits with attendance (the course page's attendance card and My record) and the Home slider, and only once the student's class list is up

### Fixed
- **Hard-to-read buttons**: amber or bright-green fills with white text now use dark text (admin level, semester and role pickers, admin primary buttons, Manage courses "Added"), and white text on the app green now uses a new --u-on-good colour that turns dark in dark mode (completed topic, topic tabs, narration, mini-check buttons, guide steps, Studio)

## [2.27.3] - 2026-11-13

### Fixed (Review Round 2 bugs)
- **Deleting a user now deletes everything**: enrollments, progress, XP, quiz attempts, resume position, notifications and error logs are wiped (they had no cascade), then the profile (everything else cascades), then the sign-in account, whose failure used to be swallowed. Signing up again starts fresh, so new accounts go through onboarding
- **"Welcome back, [name]"**: logging out forgets the remembered name, so the next person gets a plain "Sign in"; the name only greets someone the app signed out on its own
- **Back from a course page looped back to the course**: redirects (/course/X → /courses/X) now replace the screen in the Back trail instead of adding a stop, and links go straight to /courses/X

## [2.27.2] - 2026-11-14

### Performance
- **Week notes cached on the server** for a minute (shared by the reader, share links, course progress, Revision and the games); any successful note write clears it at once
- **Sign-in tokens checked on the server** against the project's public signing keys (ES256) instead of a round trip to Supabase Auth per new token; each token is still confirmed with Auth in the background every 5 minutes and refused once Auth rejects it. Legacy or unknown-key tokens fall back to Auth as before
- **Mark Topic Complete** saves progress, resume position and XP in one round trip (was three in a row)
- **/me** no longer re-fetches the account from Auth on every call for unconfirmed emails (now hourly per user)
- **Next screens preloaded** while the app is idle (Timetable, Class, Notifications, Revision, games), skipped on Data Saver and 2G
- The offline worker takes the API address from the build's VITE_API_URL, so moving the API is an env change

## [2.27.1] - 2026-11-14

### Fixed
- **Revision showed nothing after finishing a topic**: topics written without Active Recall questions now give cards from their mini checks and pulse check; finished topics match even when the week shows every lecture's topics together; Revision and progress always load fresh (never an older offline copy); staff accounts are told that only student accounts record finished topics. After "Mark Topic Complete" a link points to the topic's cards in Revision
- **Loading skeletons now match their screens**: the notes reader (week header, topic tabs, narration bar, subtopic cards), Home (dark greeting card, stats, slider, course cards in one column), the course page, Me and both games. The rotating quote sits below the skeleton so nothing jumps when the page arrives

## [2.27.0] - 2026-11-14

### Added
- **Pick your time, then race the clock** in Keywords and Crossword: choose 3, 5, 8 or 12 minutes before starting (the size-based time is marked Suggested, your last pick is remembered; coursemate sessions use the suggested time). Time played counts only while the game is on screen, a countdown bar turns amber then red, and at zero the run ends with a Time's up card that still saves your score
- **Cheers** while you play: a big pop-up word for every word found, streaks ("3 in a row!"), key terms, bonus words, crossword words finished, halfway there, levels cleared and the whole game done, with confetti for the big moments and a light buzz on phones
- **Every word box has its own clue** in Keywords (a sentence from the notes with the word blanked out); the clue moves to the next word once one is found, and tapping a box shows its clue. Hints reveal letters of the word whose clue is showing
- **Course games page** (/games): pick a course and a week to play, plus the course leaderboard and each week's. Reachable from a new Home slider card, from admin Home-slider buttons ("Practice games"), and from the course page
- **Practice this week** at the end of every week's notes (the last tab): both games and that week's top 3 (the game buttons left the top of the notes)
- **Class members** on the class board: everyone on Unify in your department and level, class rep first, with search. Names and photos or avatars only, never emails or matric numbers
- **Live wire for everyone who sends one**: its own page (/livewire), linked from Me for class reps, lecturers, contributors, level admins, HODs, deans and admins, and a Live wire section in admin (send, plus every live wire running with End)

### Changed
- **Back goes back**: Back buttons step back through the browser history instead of opening the previous screen again, so Notes → Game → Back → Back no longer returns to the game (phone back gesture included). Leaving a game always lands on the course games page
- **Smoother Shuffle** in Keywords: letters swirl clockwise round the ring to their new places
- **Semester week tracker** on Home shades from green through yellow and orange to red as exams get closer, with "N weeks to go" and "final week"
- **Timetable** shows the day as an 8am to 6pm timeline (with a now-line today) even when nothing is scheduled
- Leaderboard time is now time actually played

## [2.26.0] - 2026-11-12

### Changed
- **Keywords and Crossword look like Duolingo**: chunky letter boxes, squares and keys on a solid bottom edge that sink when pressed, a glossy progress bar, result badges that pop in, and a clue card that slides in on each change
- **Fluid word connections in Keywords**: each link draws itself in, a line follows your finger while dragging, the drawn line flashes green or red and fades when you let go, letters grow when picked and glide on Shuffle, found words flip in letter by letter. Crossword letters pop in, wrong squares shake, and a solved grid ripples green. All motion respects reduce-motion
- **Fits the screen on phones and laptops**: the wheel, boxes and crossword squares size to the screen; from 1024px the puzzle sits left and the controls right, the crossword's on-screen keyboard hides and the clue list opens
- Keywords can be typed on a keyboard (Enter to try, Backspace to undo); Crossword takes arrow keys to move and Space to switch across/down; hints now show the hinted letters faintly in the boxes

## [2.25.1] - 2026-11-12

### Fixed
- **Keywords and Crossword said "Not enough key terms yet" on most weeks**: they only used terms the notes mark (symbols, bold words, one-word quiz answers). They now also take short subtopic titles (clue: the subtopic's opening sentence) and the technical words the notes keep coming back to (clue: a sentence that defines or uses the word), skipping everyday words. Plain notes now give up to 12 levels and a 12-word crossword

## [2.25.0] - 2026-11-12

### Added
- **Play with a coursemate** in Keywords and Crossword: start a session, send the link on WhatsApp, and the host starts it once both are in. **Race**: same puzzle on your own boards, each other's progress live, and who finished first. **Team up**: one shared board, every word or letter shows on both phones. Runs on Supabase Realtime (nothing stored, a few bytes per move); both players' scores still count on the leaderboard, and a session never touches your solo progress

## [2.24.0] - 2026-11-12

### Added
- **Live wire**: urgent messages with a countdown ("Starts in", "Deadline in", "Ends in") at the top of Home, between the stats and the carousel, until the time runs out. Class reps send to their class, lecturers and contributors to students taking their courses, level admins to their class, HODs to their department, deans to their faculty, Unify admins to anyone. Bell + push, end early, at most three running per sender; admins see and can end every running live wire from the Overview (migration 0042)
- **Keywords**: a word game for every week. Spell the week's key terms from a wheel of letters, with clues taken from the notes; the other words are the notes' own vocabulary. Shuffle, three hints per level
- **Crossword** for every week: the key terms crossing each other with clues from the notes, an on-screen keyboard, Check and Reveal a letter
- **Game scores and leaderboards**: best run kept per week, XP the first time a week's game is finished (Keywords 15, Crossword 20), week and course leaderboards (first names only, students taking the course), key terms mastered per course, and "Challenge your coursemates" to share on WhatsApp (migration 0043)
- **Student guide**: course registration step by step, per school; admins edit it, students tick steps off from Me → Guide and it leads the Home carousel when updated (migration 0041)
- **Contributors** for class reps and admins: who writes each course of a class, and which courses are behind the semester
- **Natural read-aloud**: dashes and brackets become pauses, blanks are read as "blank", maths, units and naira are said as people say them, short phrases with real breaths; natural-sounding and Nigerian voices first
- **Spoken welcome** (Settings, off by default): once a day on the first tap, "Good morning, Tunde. Welcome back to Unify Learn" and what's new; never in quiet hours
- **Sign-in says "Welcome back, Tunde"** with the last first name used on the device, and "Not Tunde?" to forget it
- **SEO**: robots.txt, sitemap, canonical links, structured data and per-page titles; only the welcome and sign-in pages are indexable
- Admin Overview also tracks live wires, games and the student guide

### Changed
- **Nigerian voice**: Studio's AI writes in Nigerian English with Nigerian settings, names and naira (never Pidgin); first pass on app wording ("Add this course" instead of "Enroll", network and error messages, empty states)

### Fixed
- **Studio AI had been writing without its note and maths rules** since the docs move on 2 November; they ship with the API again and the build now fails if they go missing
- Back from notes and course pages goes Home when there's no in-app history (reopened, refreshed, opened from a notification)
- The persona picker centres the chosen Box Boy and its heading

## [2.23.0] - 2026-11-11

### Fixed
- **Every new dropdown uses the platform's dropdown** (the floating Drop menu): week on the course page's Take attendance, course and day in Add a class time, topic in Report a problem, department on lecturer setup, and role/department/level on the admin roles page. They were plain browser selects

### Fixed
- **Next in the notes lands on the topic head**: the Topic 1 / Topic 2 tabs with the topic's title under them, not the week's hero above

### Added
- **Admin Overview covers every module**: what needs a decision (class rep requests, open note reports, class-list requests, questioned attendance marks), each with where to act; this week across class lists, attendance, timetable changes, lecturer posts and roles; what's still to set up (semester calendar, level admins, class lists); and "What's new in the app" with the latest release notes, marked New until the admin has seen them
- **Number and maths answers in week quizzes** (S30, S31). A number question accepts the answer within the author's tolerance (1% by default) and shows the unit; '1,250 kW' and '1250' both count. A maths question is checked by value, not spelling, so (8/27)ρV³, 8ρV³/27 and 0.296ρV³ are all right; an on-screen keypad adds the symbols a phone keyboard hides (^, √, π, ρ, brackets). A missed one shows the right answer after Check score. Quizzes still have 10 questions; at least 6 must be multiple choice and the rest can be fill-in, number or maths
- **Lecturer setup** (L01–L06): a short first-time flow (what Unify does for lecturers, department, the courses Unify has assigned, how students see your name, all set). Classroom shows 'Finish setting up' until the department is set
- **Class time on Classroom** (L08): when one of your classes is on (or starts within 15 minutes) a card shows it with Take attendance for that class, Open the meeting and Post to students
- **Add 30 min** to an online class that's running over (L19), up to 3 hours from the start
- **Studio quiz builder** (C04): Number questions (answer, ± tolerance, unit) and Maths questions (accepted expressions; Studio warns if one can't be read by the checker) alongside MCQ and fill-in; the count line shows multiple choice (at least 6) and written
- **Studio lists everything left to fix** (C05) before Review unlocks, as a card, instead of the first three in one line
- **Class detail** (S41): tap a class on the Timetable for its time, venue, lecturer, this week's status, Open the course and Join online
- **This week's class can be cancelled, moved or not confirmed** by the class rep or lecturer (from the class detail); everyone taking the course gets a notification. The Timetable shows it: red bar and 'Cancelled', black bar and 'Moved' with the new time/room, amber dashed bar and 'Not confirmed'. Only that week changes; 'Back to normal' undoes it (migration 0039)
- **Class board filters** (S42): All, Announcements, Tips, Questions
- **End of onboarding** (S09–S13): after the Box Boy picker (which new students now actually reach), four short screens: what you're working towards this semester, when you read best and how long you can focus, 'Want a little push?' to turn on reminders, and 'Bag that first class' opening your first course. Answers are saved to shape reminders (migration 0040)
- **Welcome back** (S20): after a week or more away, Home greets you with how long it's been and one step to restart (pick up where you stopped, or a five-minute revision); 'Not now' hides it for the day
- **Who marked me** (S62): after a scan, My pass shows 'Marked present for MEE 401 · 10:02 · by Hope (class rep)', with 'Not your lecturer or class rep? Tell Unify', which alerts the admins
- **Edit profile** (S47) opens straight from Settings
- **States**: quiz results say when you're offline that the score is saved on the phone and sends itself later (S75); a lecturer with no courses yet sees how to get them (S76)
- **Quiz results** (S32) show each question as right or wrong and how long the quiz took

## [2.22.3] - 2026-11-11

### Fixed
- **Loading facts and proverbs are always visible**: on full-page loading screens the rotating line now sits at the top instead of under the placeholder rows, where longer layouts pushed it behind the bottom tab bar
- **Next in the notes goes back to the header**: Next, a topic tab and back-to-top now land on the week title with the Topic 1 / Topic 2 tabs under it (they landed below the tabs, hiding which topic you were on), and wait for the new topic to draw before scrolling

## [2.22.2] - 2026-11-11

### Changed
- **Home course cards follow the design** (S19), in the app's own look: one card per row with the lecturer's Box Boy avatar, the course code (with a PRIORITY tag for a course from another level), title and lecturer, an In progress / Not started / Done pill, a progress bar of topics done, and 'Week 3 of 12 · 5 of 18 topics'. The whole card opens the course

## [2.22.1] - 2026-11-11

### Fixed
- **Installed app icon refreshes**: the green-U icon files moved to a new address (`/icons/v5/`), which makes Android re-download the home-screen icon on its next manifest check (usually within a day of opening the app). iPhones never update a home-screen icon: remove it and Add to Home Screen again
- **Course cards on Home** show a round Box Boy avatar when the lecturer has no photo or persona (the full-body figure was cropped badly in the small circle); the Revise card uses the same avatar

## [2.22.0] - 2026-11-11

Screens from the design prototype (docs/unify-learn-ui), built in the app's existing look: same fonts, colours and components, only the structure added.

### Added
- **Course page tabs: Weeks · Outline · Practice** (S23–S25). Each week shows your progress ("2 of 4 topics", "Done", best quiz score). Outline lists every week with its topics. Practice lists each week's quiz with your best score and attempts (past questions marked "coming once the Faculty approves them")
- **Report a problem** on any week (S27): pick the topic and what's wrong; the week's authors, the course's lecturers and admins are told. Students stay anonymous. Authors and lecturers work through them at **Reports and reviews**, open in Studio, and mark them fixed
- **Streak screen** (S34): current and longest streak, XP, quizzes, and the last five weeks as a calendar. The Streak number on Home opens it
- **Lecturer course page** (L10–L12, L15, L16), reached from a new "Your courses" list on Classroom (everything already there is unchanged):
  - **Weeks**: open any published week; "Review this week" in the reader sends errors or suggestions to the authors, signed (L13)
  - **Report**: per week, how many students studied it and the quiz average and attempts. Counts only, never names (L11)
  - **Attendance**: each student's classes attended of those held, lowest first, with "Under 75%" / "Under 50%" filters and a CSV download (L16)
  - **Post**: an announcement, tip or reminder to everyone taking the course; it lands in their notifications and on the course page under "From your lecturer" (L15)
- **Lecturer profile** (S53): the course page says "Taught by Dr Ade"; tap for their department and courses
- Classroom has "Reports and reviews"
- **Settings** (S48), opened from a new row on Me: profile and picture, attendance details, class rep, CGPA plan, notifications, theme, version
- **Notification settings** (S49): push on this phone, new-note emails, and **quiet hours** (no push between, say, 22:00 and 07:00 Lagos time; everything still waits in Notifications, and a class going live always comes through)
- **Contributor studio, closer to the design** (C01, C06): Home shows **Next up** for each assigned course (the next unwritten week, and the lecturer's material for it when shared), opening Studio with the course and week filled in; open **Student reports** show beside it. After publishing, the "Week N is live" screen says who can read it and offers **Start Week N+1**. Studio's Compose/Review/Live steps, AI/Manual/External modes and publish checklist were already in place and are unchanged
- **States**: a course link that doesn't exist says "We can't find MEE 999" with Manage courses (S73); My pass offline past its grace window shows "Reconnect to refresh your pass" instead of a code that would be refused (S74); a wrong online-class code says why under the box (S72)
- **Revision** (S35–S36): 10 shuffled recall cards from topics you've finished; reveal, then "I knew it" / "Not yet"; the ones you missed come back in another round. Linked from Home and the streak screen

## [2.21.1] - 2026-11-11

### Changed
- **Box Boy keeps his place**: he shows more of his body everywhere and only the very bottom edge fades (was cropped at 84% and faded from 74%). On the phone sign-in header he's bigger and the extra fade is gone
- The home-screen shortcut says "My pass" (was "Mark attendance")

## [2.21.0] - 2026-11-11

### Added
- **Attendance on the course page.** Students see "Came to 3 of 4 classes held" and each week 1–12 at a glance (green all, amber some, red none). The class rep and lecturer get **Take attendance** there: pick the week and the class on the timetable (today's is preselected) or **Extra class**, and every past register is listed with its count; tap one to open it, see who was absent and download it. Each class gets its own register (migration 0034)

- **Class rep setup**: after approval, four short screens (what you can do, upload the class list, add class times, post your first announcement), each marked Done when it is. The approval notification opens it, and the Class board shows "Finish setting up your class" until the class list is in
- **Class reps set the timetable**: "Add a class time" on Timetable (course, day, times, venue), and remove a time. Lecturers still can too. The class rep's name isn't shown as the lecturer
- **"Posting to Chemical Engineering · 200L · 84 students"** above the post box, counted from the class list (or classmates on Unify before it's uploaded)
- **Delete my account** on Me (type DELETE to confirm). Profile, progress, CGPA plan and notifications go; attendance a class rep took stays on the class register under the class-list name, and that entry can be claimed again. Admins are removed by another admin
- Class rep empty states: "You haven't added this week's classes yet" with Add class times, and "Post your first announcement to your class" with New post

- **Level admins approve class reps** (review p.7-9). An admin gives the role to an existing account for one department + level (Admin → Class reps → Level admins, HODs and deans). "Are you your class rep?" now files a request (with an optional note) that the class's level admin and the Unify admins are told about and answer in **Class rep requests**, which shows how many reps the class already has (max 3). Admins can still grant by email
- **Attendance reports for heads of department and the Dean, counts only**: per class (department · level), students on the list and on Unify, and per course the classes held, marks and attendance rate. No names. Admins see every class (migration 0036)
- **"From Unify" label and pinning in Notifications** (review p.5): announcements from Unify carry a FROM UNIFY tag; the admin can pin one to the top of everyone's list ("Clear all" keeps pinned ones; each can still be deleted). Announcements no longer email everyone by default: tick "Also email everyone" for what really matters (migration 0037)
- **Semester calendar** in Admin → Academic session: the date Week 1 starts and the number of teaching weeks. Home then shows the week for everyone, the course page opens attendance on this week, and a register started without a week is filed under the current one. (The week counter existed but nothing ever set the start date, so it never showed)

### Changed
- **Me shows your picture; tap it to change** (Box Boy or a photo). The persona picker no longer sits open at the top
- **Home greeting card** adds "Week 3 of 12 · 400L · department · faculty · LASU" (the greeting and proverb stay, as decided)
- **Course cards** show the course's lecturer only (not contributors), with names capitalised ("Dr Yussuf"), and their photo or Box Boy persona instead of letter circles and generated patterns. No delete icon on the cards: courses are removed in Manage courses
- **Sign-up**: "Where are you studying?" lists 15 popular Nigerian universities greyed out as "Coming soon" under LASU; inside LASU, Engineering is open, Environmental Sciences and Agriculture say "Coming very soon" and the other faculties "Coming soon". The name step has one Box Boy (the floating one is gone). "Continue with Google" uses Google's multicolour G
- **Menu is Home · Timetable · Class · Me** (Courses came off; courses open from the cards on Home)
- **Timetable shows classes only**: My pass, My attendance, Class board and My courses came off it. My pass is now at the top of the Class tab

### Fixed
- **Deleting an account no longer deletes the class's records** (migration 0035): before, removing a class rep or lecturer deleted every attendance mark they scanned and every register they started, and removing whoever added a class time took it off everyone's timetable. An admin who had approved a class rep couldn't be deleted at all. Those links are now cleared instead
- Timetable error message showed "couldn2019t"

### Security
- **Row-level security on every table** (migration 0033). The app only reaches the database through the API's service key, so nothing changes in the app; the public keys can no longer read or write any table directly
- **Storage writes narrowed**: only lecturers, contributors and admins can upload Studio diagrams, and only the uploader can replace or delete their own. Before, any signed-in student could upload to, overwrite or delete files in the avatars, audio and diagrams buckets. Public reading is unchanged

## [2.20.1] - 2026-11-11

### Changed
- **Link preview matches the new look**: "Unify Learn" wordmark in Playfair, "Own your academic journey" headline, "Everything for your course, together" under the wordmark (was "Unify. Learn" and "Built for the ones who build"). Still a JPEG under 100 KB; image URL bumped to `?v=7` so WhatsApp and others fetch the new picture. Page title and share text updated to match. Source: `scripts/og/og-phone.html`

## [2.20.0] - 2026-11-11

### Added
- **Class lists.** The class rep uploads their class's names and matric numbers once, as Excel (.xlsx), Word (.docx), PDF, CSV or pasted text (photos can't be read). The app finds the name and matric columns, skips titles and serial numbers, and flags duplicates, matric numbers that look different from the rest, and lines without a matric before anything is saved. Uploading again only adds new names. The rep can edit, remove (kept, restorable) and add one student at a time; every change is in a history
- **Students find themselves on the list** the first time they open My pass, by matric number; their register name then comes from the list. Verifying with the LASU student email (firstname.lastnameMATRIC@st.lasu.edu.ng, code by email) is offered but not required. Students whose matric they'd already typed into Unify are linked automatically when the list goes up, with the attendance they already have
- **Class rep's inbox**: "I'm not on the list" and "someone else claimed my matric" go to the class rep, who adds them / gives them the entry or declines with a note. The student is told either way
- **Register shows who's absent** (everyone on the class list not marked) and downloads as a CSV (name, matric, present or absent, how, time, who marked them)
- **Typed matric numbers must be on the class list**: the scanner says "Not on this class list" and keeps the number in the box to fix. A student typed in before they joined Unify keeps that attendance when they join
- At most 3 class reps per class
- **Scan several passes at once**: a few students can hold their passes up together and each is marked (tested with 5 in one view). The last five results stack under the camera
- Students who claimed their class-list entry but haven't added the course in Unify still count on the register, labelled "Hasn't added this course on Unify"

### Changed
- **Sign-in page**: headline "Own your academic journey" (Playfair, once per screen) with "Everything you need to keep up with your courses, plan your grades and stay ahead of class, in one place"; new cards (Everything for your course, together · Know where your CGPA is heading · Practice before the exam does it for you); the Sign In tab says "Welcome back". The splash uses the new line too
- **Wordmark is "Unify Learn"** (both words in Playfair, no full stop between)
- Graduation target: "Pass 1.50" is now "Third Class 1.50", with "Pass 1.00" added
- Uploaded class-list files are never stored: they're read in memory and only the names and matric numbers are saved
- Only the class's reps (and admins) see its class list; lecturers see names through the register of courses they teach
- The Class board's "Take attendance (show QR)" button is now "Class list"; "Become your class HOC" moved to Me as "Are you your class rep?"
- "Add courses" is now "Manage courses" everywhere; the empty timetable says "Your class rep hasn't posted times yet"
- The lecturer's Take attendance card says "scan students' passes" (it still said "share the code")

### Removed
- "Change email" on Me

### Notes
- Migration 0032 adds the class-list tables (tagged with the institution, LASU for now, so other universities can be added later) and lets attendance records attach to a class-list entry
- The API adds `unpdf` 1.9.1 to read PDF class lists

## [2.19.0] - 2026-11-11

### Changed
- **Attendance works the right way round: students show, the class rep or lecturer scans.** Students open **My pass**: a QR with their name, matric, level and department that changes every 30 seconds (a screenshot stops working within a minute; the screen stays awake while it's up). The HOC or lecturer starts a session and their screen becomes a scanner showing each student's Box Boy, name, level and department with "Marked present", "Already scanned" or "Not taking this course"
- **Phone dead?** The scanner has a matric box; that student is marked "typed in"
- **The register shows how and by whom** each student was marked (scanned, typed in, online code)
- **In-class sessions no longer show a code**, so nobody can mark themselves from outside the room. Online classes still use the code shared in the meeting chat ("Online class? Enter the code" on My pass)
- "Mark attendance" is now "My pass" on Timetable, Home, My attendance and the admin page picker

### Removed
- **Attendance selfies.** No photo is taken; photos left from earlier sessions are deleted by the existing sweep. `ATTENDANCE_SELFIE` is no longer used

## [2.18.0] - 2026-11-11

### Added
- **Delete a notification, or clear them all**: each notification has a delete button; "Clear all" (with a confirm step) empties your own list. The bell count updates straight away

### Fixed
- **Roles are set by the server only**: sign-up and profile edits can no longer choose a role. The role step and staff request screen are gone from onboarding; existing lecturers and staff keep their role
- **HOCs can't move class**: an HOC's university, faculty, department and level are locked on Profile and in the API (403), so a class rep can't switch to another class's board
- **Google sign-in lands on the right screen** (Home, or onboarding for new accounts) and doesn't leave the sign-in page in history
- **Back no longer bounces between two screens**: the app keeps a trail of screens and Back walks it
- **Home**: the "continue where you left off" card shows once, as the first slide, opening the exact topic; "1 weeks" now reads "1 week"
- **Sign-up**: the headline no longer duplicates or overlaps Box Boy; full name is asked once (in onboarding); the Adire pattern shows in light mode

## [2.17.5] - 2026-11-10

### Changed
- **Link preview redesigned in the app's own look**: white top band and brand-green bottom band (split horizontally), each with the app's Adire texture; the kente stripe from the app's green bands along the bottom; the app icon with a green U; the wordmark as in the app ("Unify" in Playfair with the green dot, "Learn" in Nunito). Box Boy still holds his phone out to the viewer. Image URL bumped to `?v=6`

## [2.17.4] - 2026-11-10

### Changed
- **Admin Home slider editor uses the app's standard dropdowns** for the Box Boy pose and the button link (was a plain browser select and a free-text link box)
- **Button link is picked from the app's pages**, for every role: Home, Notifications, Profile and Choose your Box Boy for everyone; My courses, Find courses, Timetable, CGPA planner, Mark attendance, My attendance and Become a class rep for students; Studio, Browse notes and My classes for lecturers and contributors; or a web link (https). Home shows the button only to people who can open that page, so nobody is bounced back (the card itself still shows for everyone)

## [2.17.3] - 2026-11-10

### Changed
- **New link preview**: shared Unify links show a horizontal 1200x630 card with a single Box Boy holding his phone out (was three Box Boys). Still a JPEG under 100 KB so WhatsApp keeps the large picture-first card. Image URL bumped to `?v=5` so apps fetch the new picture. Source: `scripts/og/og-phone.html`

## [2.17.2] - 2026-11-10

### Changed
- **Bell count refreshes the moment you reopen the installed app** (and when the connection returns), not only on the 5-minute check: phones send no focus signal when an app comes back from the background
- **Unread count on the home-screen icon** for the installed app where the phone supports it (iPhone home-screen apps on iOS 16.4+, installed desktop apps; some Android launchers); a push marks the icon even while the app is closed

## [2.17.1] - 2026-11-10

### Fixed
- **Reader zoom is desktop-only and notes-only**: phones always show notes at normal size (even after zooming on a computer), and the loading screen is never zoomed — only the note itself keeps the desktop zoom

### Changed
- **Any photo works as a profile picture**: no more "pick a JPG, PNG or WEBP" refusal. Photos are converted on the device to a small JPEG, including iPhone HEIC/HEIF photos on Android and computers (the converter downloads only when such a photo is picked). Attendance selfies get the same conversion
- **Box Boy art is 82% lighter**: mascot images now load as WebP (1.6 MB → 0.29 MB) with no visible change; the old PNGs stay in place for any saved links

## [2.17.0] - 2026-11-10

### Changed
- **Faster everywhere**: the browser now remembers the API's cross-site permission answer for 2 hours, so most requests no longer wait on an extra round trip first
- **Faster dashboard**: the profile is fetched once on first load instead of 2–3 times at once; lecturer and admin panels (and a student's staff-request status) load together instead of one after another
- **Faster API**: the profile, stats and week-of-notes endpoints run their database reads together instead of one by one; the admin-email check and the course-access role check are remembered briefly instead of looked up on every request
- **Admin panel button removed from the admin profile page** (admins reach it from the sidebar/menu)

### Fixed
- A retried Studio conversion request now keeps its 60-second timeout instead of dropping to 30

## [2.16.0] - 2026-11-09

### Added
- **Online classes with Google Meet**: lecturers and class reps get an **Online class** tab in Take attendance. **Create a Google Meet** opens Google's new-meeting page in another tab (the app stays open), you copy the link and tap **Paste link** (it cleans whatever you paste and warns if it is not a Meet link). Creating the meeting fully automatically would need each lecturer to sign in with Google and a Google Calendar API app, which is not set up; this is the dependable route until then
- **Attendance that works while students are in the meeting**: an online class has no screen to scan, so the code is shared in the meeting chat and lasts 10 minutes at a time (in-room codes still change every 30 seconds). **Copy message for the chat** gives the lecturer a ready-made line. Students are notified (bell and push) when the class goes live, with the meeting link
- **Joining from the Timetable keeps Unify open**: Join opens the meeting in its own tab and this tab goes to the attendance step (selfie, then type the code from the meeting chat) with an **Open the meeting** button, so students are not lost when they leave the app
- **Meet link field** (create, paste, validate) in the timetable's add and edit forms too

### Changed
- **Review is greyed out until the note is complete** (Studio): the Review tab and Continue to review stay disabled until every required field is filled (title, subtitle, learning outcome, every topic, part, quick check, recall card, pulse check and all ten quiz questions). The page says what is still missing
- Notifications for online classes use a video icon; `/online-class` now sends lecturers to the Online class tab

## [2.15.0] - 2026-11-09

### Added
- **Course length (4, 5 or 6 years)**: the CGPA planner asks how long your course is, starting from a sensible guess for your faculty (engineering, architecture, pharmacy, law and similar are 5 years, medicine 6, most others 4). The path to graduation, the unit total and the milestones follow it: 8, 10 or 12 semesters, ending at 400, 500 or 600 Level. Stored on your profile (migration `0030_degree_years`)
- **First-load splash is the whole Box Boy crew**: the characters pop in one after another, "Unify. Learn" arrives, everyone waits a moment, then it fades into sign-in. Tap to skip. Plays once per session

### Changed
- **Home order**: the stats strip (CGPA target, XP, Streak, Courses) now comes before the updates slider. There is one CGPA target on Home (in that strip, with a "Set" link until you have one), not two
- **"Finish your profile" only shows when something is really missing**: it checks name, university, faculty, department, level (students) and a picture (an upload, a chosen Box Boy or your sign-in photo all count), and says exactly what is missing instead of always asking for a photo

## [2.14.3] - 2026-11-09

### Changed
- **No GPA above 5.00 anywhere**: "You'd need a 5.33 GPA each semester" can no longer happen. The picker, the roadmap and the what-if all stop at 5.00, and an impossible target says so instead of showing a bigger number. The roadmap's running CGPA now reflects what is actually achievable
- **Slider thumb** is plain yellow with the button-style edge, no white ring; the empty part of the track is darker so it is easy to see
- **Duolingo-style bars and slider**: chunky, rounded, with a highlight stripe on the fill and a solid darker edge underneath (the same pressed edge as the buttons). The CGPA slider, the recall and Studio progress bars, the attendance bars, the sign-up password strength bar, and the step indicators in the CGPA planner and onboarding all share it
- **Roadmap is now a path**: a timeline from "You are here" through every remaining semester (numbered, with the GPA to aim for and the CGPA after it) to "Graduate with your target". It stops where your course ends (see 2.15.0), adds milestones ("Welcome to 400 Level", "Halfway to graduation") with a short motivating note on each, and a "Your climb" bar showing how far along you are
- **Colours you can read**: the grey for labels and hints is darker (about 5:1 contrast instead of 2.7:1) across the whole app, and the target labels use solid, readable colours (green, amber-brown, orange, dark grey) with white text instead of pale amber or grey

## [2.14.2] - 2026-11-09

### Changed
- **Custom slider**: the CGPA target slider is now the app's own control (yellow filled track, round thumb with the same pressed edge as the buttons) instead of the browser's purple one. Sliders, checkboxes and radios everywhere use the brand yellow
- **Picking a target**: it must be higher than your current CGPA, so the slider starts just above where you are and says so. The step shows an encouraging line that fits how big the goal is, and how far above your CGPA the target is. The server rejects a target at or below the current CGPA (unless you are already at 5.00)
- **Roadmap** now starts from your real level and semester (from your profile): "300 Level · 1st semester" and onward, with a clear line on whether your target is possible from where you stand, or the most you could finish with if it is not
- **App icon** is just the green "U" on the black tile, no dot (`/icons/v4/`)

## [2.14.1] - 2026-11-09

### Changed
- **App icon is back to the black tile with a bold green Nunito "U"** (see 2.14.2 for the final look)
- **Announcements and the Home slider are together**: in Admin, Announcements, tick "Also show it on everyone's Home slider" to post the same notice to the bell, email and the Home slider in one go. The slider editor sits right under the form
- **Selfies are deleted when attendance closes.** The photo is only a live check; once the session ends and the attendance is recorded, it is removed (closing the session deletes it at once, and a sweep every 5 minutes covers sessions that simply time out). Only names and times stay in the register. This replaces the 30-day retention
- **Note builder Next and Back** now return you (and keyboard focus) to the Week / Topics / Quiz header, so each new section starts in view instead of at the top of the whole page

## [2.14.0] - 2026-11-09

### Added
- **Selfie attendance**: students take a quick selfie, then scan the QR. The photo is stored privately, shown only to the lecturer or class rep running that session (as a thumbnail in the roster), and deleted as soon as the session ends. `ATTENDANCE_SELFIE=off` makes it optional
- **Scanner animation**: a slow sweep line and breathing corner brackets on the QR viewfinder, and a pulsing guide ring on the selfie screen. Quiet, and off under reduced motion
- **Live updates in the Home slider**: admins publish notices with a Box Boy, link, button and optional end date (Admin, Announcements). Everyone sees them first in the slider within about 30 seconds
- **Documentation**: new `docs/OPERATIONS.md` and `docs/PRODUCTION-READINESS.md`, a new `notes-engine/README.md`, load-test tools in `notes-engine/scripts/loadtest/`, and refreshed root, web and setup docs

### Changed
- **CGPA is strict**: 0.00 to 5.00, numbers only, at most two decimals. The field cleans itself as you type and shows what is wrong; the server rejects anything else instead of rounding
- **One CGPA target** everywhere: Profile and Home use the CGPA target (the separate "graduation target" is gone); the onboarding class-of-degree pick now sets it
- **Profile pictures**: new on-device photo preparation (square crop, correct rotation, no black behind transparent PNGs, under about 60 KB) and long-lived caching of the stored picture
- **Admin charts** redrawn: bars are never hairline-thin or chunky, long series merge into readable buckets, the line has a steady stroke with a soft fill, and hovering or touching shows exact values
- **Loading states** share one structure: skeleton rows shaped like the real content plus a rotating line (`SectionSkeleton` for sections inside a page)
- **Buttons**: only the main action is coloured; all other buttons read in the normal text colour. Full-width buttons cap at 380px on desktop

### Fixed (production readiness)
- The API allowed only 200 requests per 15 minutes **per IP**, which would lock a whole lecture hall out behind one campus network. Now 240 a minute per signed-in session
- Every request called the Auth server; sessions are now remembered for up to 60 seconds
- Responses are gzipped; the request body limit dropped from 50 MB to 12 MB

## [2.13.2] - 2026-11-09

### Changed
- **Logo** is back to "Unify" in Playfair with the green dot and "Learn" in Nunito
- **Updates slider** now matches the app: green-tint cards with the kente edge, an uppercase heading, an amber button and a larger Box Boy
- **Set my target** on Home is a compact goal card with the target-sign Box Boy, instead of a full-width button
- **CGPA planner**: the explainer lines under each heading are centred with the heading and mascot (they sat off to the left on desktop)

## [2.13.1] - 2026-11-09

### Changed
- **The app updates itself on every release**: each build gets its own id, stamped into the offline worker and published as `/version.json`. Open copies check on launch, when you return to the app, when the connection comes back and every 2 minutes, then reload onto the new build. The previous build's offline cache is deleted. If you are typing in a field, the reload waits until you leave it or hide the app. Saved weeks (offline content) are kept

## [2.13.0] - 2026-11-09

### Added
- **Notification help that fits your browser**: if the permission box is blocked, closed or unsupported, Unify now says exactly what to do for your device (Chrome, Edge, Firefox, Safari, Samsung Internet, Brave, and in-app browsers like Facebook and WhatsApp). iPhones are told to add Unify to the Home Screen first. It also copes with older Safari. The bell and email always keep working
- **Updates slider on Home**: swipeable cards, each with a different Box Boy, for resuming a course, marking attendance, class notices and a daily fact. The CGPA target now sits as its own card under the greeting
- **Note builder, one section at a time**: manual mode now walks through Week, then each topic's details, each part, recall cards and pulse check, then the quiz, with Back and Next and a step counter
- **Equation builder overlay**: opens full screen over everything with a live "how students will see it" preview, plus symbols (relations, degree, infinity, arrows), functions (sin, log, lim and more) and extra Greek letters. Cancel puts the old equation back
- **Soft fades**: the first-load screen, onboarding slides, loading screens and the Home greeting fade in and out gently; the logo's green dot breathes

### Changed
- **Logo** is now just "Unify" with the green dot, in Playfair. The app icon is a green tile with a black Playfair "U."
- **Contributors, lecturers and admins**: browsing courses and content no longer lights the Studio tab. You stay on Home (or Classroom for lecturers)
- Phone bottom-nav tabs now tell screen readers which one is current

- **Desktop sidebar** now has one "Me" item, the profile picture, instead of two
- **Loading screen on desktop** is centred in the page (it was stuck near the top) and the mascot is about twice as big

### Removed
- Narrator audio uploads in the note builder (the reader still plays any audio already attached)

## [2.12.1] - 2026-11-09

### Changed
- **Faster first load**: the maths engine (KaTeX) now loads only on screens that show formulas instead of with the first page. The main app bundle drops from about 139 KB to 61 KB gzipped and the first-page stylesheet from 18 KB to 10 KB. Formulas show as plain text for a moment, then turn into maths

## [2.12.0] - 2026-11-09

### Added
- **Live performance in Admin** (Health, Live performance; also in the desktop sidebar): requests per minute, server error rate, typical and slow (p95) response times, database round trip, memory and server stalls, each charted minute by minute for the last 15 minutes, 1 hour or 3 hours, and broken down by module (Attendance, Class board, Courses, Learning, Studio, Profile, Notifications, Timetable, CGPA, Materials, Sharing, Admin). Tap a module for its own per-minute charts. It refreshes every 10 seconds. Numbers are kept in memory, so a server restart clears them
- **How pages feel to real users**: browsers report Core Web Vitals (main content, first paint, first byte, tap response, layout jump) per page, one visit in two, with no personal data, and the panel shows what 3 in 4 visits get
- **Alert emails to the admins** when something is suddenly wrong: server crashes and unhandled errors, a spike in server errors (overall or in one module), slow responses, an unreachable or slow database, high memory, a stalled server, startup jobs that gave up, and a burst of browser crashes. The same problem emails at most once every 15 minutes (at most 12 emails an hour overall). Recipients are `ADMIN_EMAILS` plus every real admin account. A "Send test alert" button proves it works. Needs `BREVO_API_KEY` on the server
- **Notification when attendance starts**: the lecturer's session notifies the course's class reps, and a class rep's session notifies the lecturers, in the bell and as a push

### Changed
- **Every loading state shows a rotating proverb or fact** (Nigeria, engineering, study tips), changing every five seconds and shuffled so no two loads start the same way
- **Each screen loads with its own skeleton** that mirrors its layout (Home, lists, course detail, note reader, profile, forms, Admin) instead of one generic loader
- **The greeting types itself out** on Home and the Admin overview (and shows at once for reduced-motion users)

## [2.11.0] - 2026-11-09

### Fixed
- **Equation builder produced broken fractions.** A spacing rule meant to stop `\pi` gluing to the next letter backtracked into `\frac{` and cut it to `\fra c{`, so every fraction built with the keypad rendered as garbled text in the preview and in the published note. Each symbol now carries its own trailing space instead, and the preview renders through KaTeX again

### Changed
- **Studio note editing follows the redesign** (realigned, not rebuilt): Compose / Review / Live as a segmented control you can move between; the AI / Manual / External AI switcher as dark pills with icons; one topic edited at a time from a chip row with a "+ Topic" chip; block cards with the green left edge; quiz options as tappable rows where you tap the letter to mark the right answer (add and remove options); a warning card plus a tickable "Before you publish, check" list that must be fully ticked before Publish; and a fixed action bar that stays above the bottom nav
- **Quiz timer and pass mark.** Authors can set a timer (minutes, starts at the student's first answer, submits at zero) and a pass mark (correct answers needed, default 60%). The reader shows them under the quiz title, counts down, and reports "need X of N". Both are stored with the quiz and survive editing

## [2.10.0] - 2026-11-09

### Changed
- **Attendance is QR-first.** The lecturer (or class rep) shows one large rotating QR (a new one every 30 seconds) and students scan it with the in-app camera on the attendance screen; the app reads the code out of it and marks them present. The 6-digit code is now small and secondary, for students without a camera or with the camera blocked. Scanning the QR with a phone's own camera app still works. The scanner uses the browser's built-in QR reader where it exists and a small fallback library otherwise (iPhone)
- **Lecturer and class rep stay in sync.** There is one live attendance session per course: if either starts it, the other joins the same session (same QR, same register, "Started by Dr Ade (lecturer)" shown) instead of opening a rival one, and either can end it. The screens check for a session the other person started every few seconds. Class reps can now run attendance for the courses they take
- **Contributor pipeline** on the Studio: per course, each week is shown by stage (materials in, writing, live); tap a week to load it into the composer

## [2.9.0] - 2026-11-09

### Changed
- **Studio follows the notes-creation design**: a "Write a week" header with the daily greeting, a "From your lecturer and class rep" card that lists the materials shared for the chosen course (current week first, opens in a new tab), a "Before you publish, check" checklist on the review step (clear title, at least one topic, quiz questions present, nothing flagged), and a "Week N is live" finish
- Attendance and enrollment wording now points to Courses instead of Class

## [2.8.0] - 2026-11-09

### Fixed
- **Popups hiding under the bottom bar.** The screen entrance animation kept every page and card in its own layer, which trapped dropdowns and popups beneath the nav. Entrance animations now release their layer when they finish, the nav has an explicit layer, and floating toasts and the install bar sit above it
- **Modals are true overlays.** Confirmations, share, quiz results and the notification prompt now centre on screen over a dimmed backdrop, never run past the screen edge, and scroll inside themselves when they are taller than the viewport
- **Dropdowns near the bottom** open the way with more room, stay clear of the nav and scroll inside when the space is short
- **Sideways scrolling on phones.** The admin section rail scrolled sideways; phones now get a native section picker. A sweep of every screen at 320 and 390px found no other horizontal overflow
- **CGPA planner**: "I don't have a CGPA yet" is now reachable and plans from zero (the target step was blank for first-semester students), the target step has a Back button, and the target and plan screens fall back to step one when there is no CGPA to plan from

### Changed
- **CGPA target** is set once through the planner; after that Home shows it read-only and the only place to change it is Me, CGPA target
- **Courses and Class are separate tabs.** Courses holds My Courses with an Add courses screen (search and enroll); Class is now the class itself: board posts, attendance and Meet links
- **Admin has one front page.** Admin Home is the Overview (greeting, proverb, queues, recent activity), and on desktop the sidebar lists every admin section in groups, with the section list inside the page hidden because the sidebar replaces it
- **Box Boy** shows three quarters of the body instead of half, breathes slowly and has small sparkles drifting around him instead of moving about; loading uses a gentle rise and grow. Mascots now match their screens (waving on errors, phone-out on notifications, peeking on searches and empty lists, teaching on author screens, relaxed when all caught up)
- **African pattern in dark mode** is now clearly visible (green Adire tiles) and sits behind auth and screen backgrounds in both themes

## [2.7.0] - 2026-11-09

### Changed
- **One admin hub**: every admin job now lives under `/admin`, grouped as People (users and roles, staff requests, class reps), Academics (courses per level, all content, universities, academic session), Platform (announce, AI models) and Health (analytics, app errors, cap audit). Each section has its own URL (`/admin/users`, `/admin/content`, ...), so links, refresh and the back button work, and unknown sections fall back to the Overview
- **Admin Overview**: a landing page with tiles for staff requests waiting, recent app errors and cap violations, plus the platform counts. It replaces the old behaviour of jumping into the requests queue on load
- **All content** moved into the hub (the old `/admin/content` link still works) and **grant or remove HOC** moved from the class board to Admin, Class reps
- Admins get an **Admin** tab in the bottom bar and desktop rail

### Removed
- The leftover accordion wiring in the admin page, the separate All content page shell, and the admin-only card on the class board

## [2.6.0] - 2026-11-09

### Added
- **Desktop shell**: the header merges into a sidebar that is a slim icon rail (brand mark on top, nav pills, bell and avatar at the bottom). It opens on hover or keyboard focus and closes when the pointer leaves, over the page, so content never shifts. Immersive screens (the note reader in focus mode, and any `/chat` screen) hide the sidebar and header on desktop and the header and bottom bar on phones
- **One motion language** (`motion.css`): shared easing and duration tokens; screens ease up on every route change, lists stagger in, dropdowns pop from their trigger, toasts spring in, progress bars glide, chips and links respond; all of it collapses under reduced-motion
- **African design language**: an Adire-inspired pattern and a kente stripe on the brand-green bands (auth, welcome, onboarding, splash), the desktop auth panel and the Home hero, plus a barely-visible pattern behind the whole app (light and dark)
- **Nigerian voice**: greetings rotate daily through Yoruba, Igbo, Hausa and Pidgin (English alongside) on Home and onboarding, the auth hero welcomes in three languages, and the Home hero shows a daily proverb or value (patience, hard work, integrity, respect, community) instead of generic motivation and trivia. The Yoruba, Igbo and Hausa lines need a native-speaker read before launch

### Changed
- **Offline-first API reads**: the service worker keeps a per-user copy of each GET and serves it after 4 seconds of waiting on the network (or at once when offline), refreshing in the background. Copies are partitioned by user, so a shared phone never hands one student another's data; signing out wipes them; live attendance codes and admin data are never cached; 401s always pass through
- Dropdown rows are a uniform 44px with an even 2px gap (they were 31px and fractional)
- Box Boy images lazy-load and decode off the main thread (the loader and splash stay eager); Nunito weights trimmed; images and icons get edge caching; legacy `.html` redirects point at the new routes
- Service worker cache `unify-app-v13`

## [2.5.0] - 2026-11-09

### Added
- **CGPA planner works end to end**: it was reading and writing `profiles`, `enrollments`, `courses` and `course_status` straight from the browser, where row-level security returned nothing and silently ignored saves ("CGPA target set!" saved nothing). It now uses `GET/PUT /v1/cgpa` (student-only, scoped to the signed-in student, only their enrolled courses). The math was also wrong: it only counted this semester's courses, so with nothing marked done "needed GPA" ignored the current CGPA. Step 1 now takes units completed and degree total (prefilled from level) and the needed GPA is computed over what is actually left; units sanity checks added; plan guarded for zero units left
- **Pick a Box Boy as your picture** (Me): five personas, saved through `PUT /v1/persona`; picture order is uploaded photo, chosen Box Boy, Google photo, initial; the header chip updates live. The old persona screen also saved through a browser-side write that RLS ignored, so no persona ever persisted
- **Install on Android and iPhone**: the page never linked a web manifest or Apple touch icon, so Chrome could not offer install and iPhone had no icon; added both, rebuilt the manifest (current name, `/home` start, Timetable and Mark attendance shortcuts, separate maskable icon) and regenerated brand icons. Me has a permanent "Install Unify" button (Android prompt, or the iPhone Add to Home Screen steps)
- **Half-body Box Boy** by default (upper body fading out, works on any background), with `full` for the splash

### Changed
- **Brand loading screen** everywhere pages load: Box Boy hopping with "Unify. Learn" beneath, nothing else (caption is screen-reader only); splash matches
- **One typeface**: Nunito everywhere; Playfair Display is the wordmark only (Bowlby and DM Sans dropped)
- **CGPA is students only**: hidden on Home, Me and the planner route for lecturers, contributors and admins (the planner no longer lets admins through)
- Box Boy centered on empty and error states
- Service worker cache `unify-app-v12`
- Migration 0029 also adds `profiles.cgpa_units_done/total` and enables RLS on `course_status` (it exposed every student's grades through the public key)

## [2.4.0] - 2026-11-09

### Added
- **Rotating attendance code + QR**: the 6-digit code now changes every 30 seconds (an HMAC of the session and the time window, nothing stored) and shows as a QR that opens the app with the code filled in and checks the student in automatically. The current and previous window are accepted so typing across the boundary still works; a photo of the screen goes stale within a minute
- **Online class links on the schedule**: the lecturer pastes a Google Meet (or any https) link when adding a weekly slot, or adds or changes it later; students get a **Join** button on the Timetable and the lecturer hub. Links only: nothing else to set up
- **Materials as links**: lecturers share slides, notes and past papers by week (Drive, OneDrive, any https link) from My classes; enrolled students see them on the course page
- Migration `0029_meet_links_materials`; `PATCH /v1/timetable/:id`; `/v1/materials`

### Fixed
- **Raw error text everywhere**: 55 more places (sign-in, sign-up, password reset, Google sign-in, admin, studio, classes, notifications...) showed library or server text such as "Invalid login credentials" or "API 404: ..."; all go through the friendly layer now, and the `API nnn:` prefix is stripped
- **Stale profile after a write**: `me()` was memoised for 15s and never cleared after onboarding, profile edits, enrolment or role changes, so a fast finisher could be bounced back to onboarding; any successful write now clears it
- Splash replayed on every visit to /auth (including right after the welcome slides); now once per session
- Home and course pages no longer crash if the API omits `weeks`
- Attendance rate limits were per IP, which would lock out a lecture hall on shared campus Wi-Fi; check-in is now limited per signed-in student and the general cap is generous
- Remaining `#065f46` / emerald accents tokenised

## [2.3.0] - 2026-11-09

### Added
- **Attendance that works** (replaces the demo scaffolds): a lecturer opens a session for a course they teach and gets a 6-digit code valid for 5-60 minutes; enrolled students enter it on **Mark attendance**; the lecturer watches the register fill live and ends the session. One record per student per session. Students see attended vs held per course on **My attendance**. Check-in is rate-limited (6-digit codes)
- **Class board / HOC**: students read posts for their department + level; the Head of Class (and admins) post announcements, tips and questions and delete their own; announcements notify the class. Students can request HOC (admins are notified); admins grant or remove it from the board page
- **Classroom hub** (`/lecturer`): today's classes for the courses you teach, one-tap Take attendance, My classes, Studio, Browse; lecturers get a Classroom tab
- Backend: `src/routes/classroom.ts` (`/v1/hoc/*`, `/v1/attendance/*`), migration `0028_attendance_sessions`, test lecturer/contributor seeded with teaching enrolments
- Timetable page links Mark attendance, My attendance and Class board

### Changed
- Online class page is honest ("coming") instead of showing fake check-ins; the demo crypto scanner is gone

### Security
- Migration 0028 enables row-level security on the 0027 tables (`device_keys`, `attendance_records`, `hoc_posts`, `lecturer_materials`, `online_class_sessions`, `online_checkins`), which were readable through the public anon key. The API uses the service role, so nothing in the app changes

## [2.2.0] - 2026-11-09

### Added
- **Test accounts via deploy**: `ensureTestUsers()` in `notes-engine/src/lib/seed.ts` creates one confirmed account per role (`student@`, `hoc@`, `lecturer@`, `contributor@`, `admin@test.unify`, password `Test@1234` or `SEED_TEST_PASSWORD`) through the Supabase Auth admin API, enrols the student in three 200-level courses, and runs on boot **only when `SEED_TEST_USERS=1`**. Idempotent; never resets an existing password
- **Desktop sidebar pills** (>=1024px, all roles): the bottom tab bar turned vertical, same icon-over-label pills and lit green active pill; the bottom bar is hidden at that width

### Changed
- Desktop no longer uses the phone column: `--shell` opens to 1040px (the old 720px desktop width never applied because `tokens.css` overrode it)
- Welcome Skip now goes to the sign-up tab
- Post-sign-in onboarding header is the flat brand-green band with Box Boy and black step bars (was an amber-to-emerald gradient); wizard capped at a readable width on desktop
- All remaining emerald `#059669` accents are tokens; white-on-amber text fixed to black; amber-to-green gradients replaced by brand green

## [2.1.0] - 2026-11-09

### Added
- **Friendly error handling**: new `lib/errors.ts` (`isBenignError`, `describeError`, `errorToast`) maps Postgres/PostgREST codes, HTTP statuses, Supabase auth messages and network failures to plain sentences; aborts and offline blips no longer toast
- Profile (email change, verification resend, save, avatar) and storage uploads no longer show raw library messages

### Changed
- **Legacy colour variables now alias the redesign tokens** (`--bg`, `--surface`, `--border`, `--text*`, `--green*`, `--brand*` -> `--u-*`), so unmigrated screens follow the redesign and dark mode automatically; page background is now warm paper
- Shared components (Drop, ZoomBar, MiniCheck, TopicSlice, ShareModal, ConfirmModal, ErrorState, InstallBar, ReadAloud, VisualEquation) use tokens instead of hard-coded emerald/red hex; text on amber buttons is now black with the amber shadow edge
- Dark-mode values added for `--u-good`, `--u-good-2`, `--u-good-ink`, `--u-warn-ink`

### Added (routes)
- **Routes renamed to the redesign tabs**: `/home`, `/timetable`, `/class`, `/me`, plus `/courses`, `/courses/:code`, `/my-classes`, `/lecturer`; route files renamed to match (`home.tsx`, `me.tsx`, `courses.tsx`, `course-detail.tsx`, `class.tsx`, `my-classes.tsx`)
- Old paths (`/dashboard`, `/profile`, `/course`, `/course/:code`, `/explore`, `/classes`, `/lecturer/redesign`) redirect permanently, keeping params and query; the backend still writes them into notification and push links
- **New Timetable page** (`/timetable`): this week's classes across enrolled courses, day chips with counts, Now/Next markers
- **New `/screens` index**: every route grouped by area with role tags (shown on Me for admins and in dev)
- `lib/routes.ts` is the single source of truth for paths
- Lecturer stub replaced by the redesigned lecturer home

### Added (entry flow)
- **Welcome slides** (`/welcome`, S02-S05): four intro slides with Box Boy on the brand-green band, shown once per device before sign-up; `/auth` sends first-time visitors there, Skip and the last slide hand off to `/auth?tab=signin|signup`
- Splash (S01) is now full brand green with black ink

### Changed (brand green)
- **One brand green everywhere**: `--u-green` (`#50ff90` light, `#4ade80` dark). `--u-green-accent` is now an alias; hard-coded `#4ade80`/`#50ff90`, the dark-green auth gradient and the emerald avatar gradients all use the token
- Auth hero is the flat green band with black ink (Wordmark gained `onGreen`)

### Changed (buttons)
- **Duolingo depth on every button variant**: `.btn--*` share one edge-and-press system; legacy `.btn-primary`, modal and EOQ buttons are amber with the same edge; inline buttons that carry a bottom edge get the press-down
- Amber buttons use black text and the `#c69a1a` edge everywhere (21 leftover white-on-amber / green-edge buttons fixed)
- Screen copy follows the new names (Home, Class, Me)

### Fixed
- **Dark mode**: page background was a fixed light grey (redesign `ui.css`), Flash/offline banners and ~50 pale hex backgrounds were light blocks on dark; all now use tokens
- Home no longer crashes if the stats response omits `courses`
- Service worker cache bumped to `unify-app-v11`
- `/class` route crashed at runtime: the lazy `ExploreRoute` import had been dropped
- Profile footer and crash reports showed v1.26.15 (`APP_VERSION` had not followed the 2.x bumps)

### Removed
- Classic/Story design switch leftovers: `useDesign` hook, `bootDesign()`, unused `DesktopShell`, Story variable blocks

## [2.0.1] - 2026-11-04

### Changed
- Box Boy replaces the SVG Mascot across onboarding, course, explore, course detail, learn/week, EoqQuiz and classes; mobile-first sizing
- Mascot component and ConfirmModal mascot branch removed

## [2.0.0] - 2026-11-03

### Added
- **Redesign foundation**: `--u-*` design tokens, amber primary CTA (`.btn--amber`), dark mode, Box Boy assets and personas, persona carousel, HomeHero, CGPA planner
- **Attendance system**: setup, crypto-signed attendance pass (ECDSA P-256 scaffold), scanner, my attendance
- **HOC role**: HOC request route and dashboard; online classes; lecturer redesign
- Migration 0027 (attendance, HOC, online class tables)
- Service worker cache bumped to `unify-app-v10`; desktop sidebar at >=1024px

### Changed
- Tabs renamed, Save PDF removed, weekly lectures flattened; `/explore` replaced by `/class`

## [1.26.15] - 2026-10-21

### Fixed
- **Formula boxes use true display math**: standalone equation boxes, NoteBuilder previews and visual-builder preview now render in display layout (centered, larger type) instead of cramped inline mode
- **One dropdown metric everywhere**: `Drop` component unified to 44px control with consistent padding, panel radius, and item spacing across all screens
- **Chunk-load failures self-heal**: lazy routes retry import once then silently reload to pick up new chunk map, preventing "Failed to fetch dynamically imported module" errors after deploys

### Changed
- `Drop` dropdown now clamps panel width to available viewport space, long labels get ellipsis + tooltip instead of running off-screen

## [1.26.14] - 2026-10-20

### Fixed
- **Studio review headers render math**: week titles, subtitles, learning outcomes and topic-row titles now render LaTeX through inline `MathPlain` component
- Reader hero, outcome line and print view also use inline math renderer

## [1.26.13] - 2026-10-20

### Fixed
- **Bare LaTeX renders everywhere**: `MathText` now finds and renders undelimited TeX commands (`\frac`, `\sqrt`, `\sum`, Greek symbols) in paragraphs, titles, bullets and quiz text
- Added `$$...$$` display math support
- 12-case node sweep ensures fractions, roots, sums, AI-spaced commands, and prose boundaries all render correctly
- Code spans (`<code>`) excluded from math processing

## [1.26.12] - 2026-10-20

### Fixed
- **Email delivery batching**: announcements now send 5 concurrent Brevo calls with 429/5xx retry (honoring `Retry-After`)
- Recipient walk no longer stops early on emailless rows
- Announce response reports count of confirmed inboxes queued
- Admin > Announce gained **Email check** tool that sends test email and prints Brevo's exact status + body

### Changed
- `Drop` component applies form-field styles to trigger instead of wrapper, course picker now matches Week input height
- Panel widened to show full course titles without truncation

## [1.26.11] - 2026-10-20

### Changed
- **KaTeX + MathJax hand in hand**: unified two-stage pipeline everywhere (KaTeX first, MathJax for complex)
- `Formula` and `MathText` share same pipeline
- Equation editor RENDERED preview uses same component as reader
- Glyph fallback engine deleted completely

### Fixed
- Email failures now log Brevo's actual response body + sender/recipient context + `EMAIL_FROM`-not-set warning
- `Drop` dropdown spacing polished (row rhythm, optical alignment, panel offset)

## [1.26.10] - 2026-10-19

### Changed
- **Full KaTeX switch, MathJax removed**: KaTeX now statically imported (rides in main bundle)
- `MathText` renders inline math synchronously through KaTeX
- Removed `src/lib/mathjax.ts`, jsdelivr preconnect

### Fixed
- KaTeX no longer lazy-loaded, works offline by construction
- Paragraph inline math works reliably on flaky connections

## [1.26.9] - 2026-10-19

### Changed
- **KaTeX restored for formula boxes**: `Formula` now renders with KaTeX (npm-bundled, served from own origin)
- No CDN dependency, no typeset race, works offline by construction
- TeX KaTeX can't parse falls back to glyph text, never raw commands
- Paragraph inline math (`MathText`) stays on MathJax pipeline

## [1.26.8] - 2026-10-19

### Changed
- **Direct typesetting restored**: per user request, removed v1.26.4 glyph-first twin
- `Formula` typesets directly (raw TeX in, MathJax rewrites in place)
- Kept: boolean `typesetMath` with 6s deadline + retry, saved offline renders (`unify.fx.v1`), `MathText` failure swap, live RENDERED preview

## [1.26.6] - 2026-10-19

### Added
- **Save PDF**: XP-gated PDF button uses `window.print()` of rendered reader
- Print cleanup: merged duplicate `@media print` blocks, ZoomBar pill and InstallBar are `screen-only`
- `#unify-content` zoom forced to 100% in print so zoomed sessions never clip exported page

### Fixed
- PDFs contain only typeset math or glyphs, never TeX source

## [1.26.4] - 2026-10-19

### Fixed
- **Never-raw math + offline previews**: `typesetMath` now returns boolean with hard 6s deadline + one clear-and-retry
- `Formula` renders glyph math from first paint, reveals off-screen MathJax twin after real typeset or saved render from `localStorage unify.fx.v1`
- Raw TeX never displayed online or offline
- `MathText` swaps failed `\(...\)` segments for glyphs
- NoteBuilder equation field gained persistent live RENDERED preview box
- Offline preview shows saved typeset render or readable glyphs

## [1.26.3] - 2026-10-20

### Fixed
- **Reader controls**: Focus and zoom retained when switching notes
- Layout only hides chrome on reader routes, never leaks to dashboard/studio
- Floating bottom-right pill renders only on note readers
- Focus works on every device, zoom-in 100-150% desktop only
- First zoom-in switches Focus on, % button resets zoom and exits Focus
- Leaving reader clears applied zoom

## [1.26.1] - 2026-10-19

### Changed
- **Docs refresh**: README, apps/web/README, SETUP (BREVO/EMAIL_FROM env + no-mail troubleshooting)
- UNIFY_MATHJAX_RULE updated with React implementation details
- Versioning rule documented (bump `APP_VERSION` every push)

## [1.26.0] - 2026-10-18

### Added
- **Delivery speed**: route-level code-splitting (studio/admin/browse/share/classes/onboarding/notifications/explore are `React.lazy`)
- Main bundle reduced from 350→190 KB raw (89→52 KB gzip)
- jsDelivr preconnect for MathJax

### Changed
- **Dropdowns**: `Drop` overlay component replaced native selects app-wide
- Shared option spacing, outside-click/Escape dismiss, flip-up near viewport
- Read-aloud voice picker un-squeezed from flex row

### Fixed
- **Math rendering**: MathJax typeset race fixed (awaits `startup.promise` + polls `typesetPromise`)
- Studio review and NoteBuilder previews render real formulas through `<Formula>` again
- Offline/CDN-blocked fallback hardened: spaced AI LaTeX normalized before glyphing
- **Avatars**: any-size upload downscaled on-device to 256px JPEG
- Backend accepts png/jpe?g/webp/gif/avif/bmp data URLs, picks format from magic bytes
- `?v=` cache-bust + `unify:avatar` event keep header chip live
- `/me` backfills Google/Apple SSO profile pictures (hourly throttle)
- Server rejections surface verbatim in profile UI

## [1.25.0] - 2026-10-17

### Added
- **Focus mode**: hides top bar + bottom tabs while reading (store `lib/focus.ts`, persisted per device)
- Both Focus and zoom retained when switching notes
- **Email verification**: profile shows email-verify chip with Resend action (`email_confirmed_at`)
- New-note + announcement emails send from Render's `EMAIL_FROM` via Brevo API

## [1.11.1] - 2026-10-15

### Fixed
- **Share live-links 404**: `GET /share/mine` moved before `GET /share/:token` so Express doesn't swallow "mine" as token
- Create, resolve, revoke, WhatsApp unfurl re-verified by code path

## [1.11.0] - 2026-10-14

### Added
- **Google sign-in**: OAuth on both auth tabs, onboarding prefill
- No backend change (API is provider-agnostic)

## [1.10.0] - 2026-10-13

### Added
- **My Classes**: recurring weekly timetable + live roster per taught course (`/classes`, migration `0019`)
- **Offline-first**: write queue (progress/quiz/resume flush on reconnect)
- Per-week Save offline into version-proof cache (SW v6)

## [1.9.4] - 2026-10-11

### Fixed
- **Explore crash**: search `useEffect` moved above loading return to prevent hook-count crash
- All 14 routes audited, Explore was sole offender

## [1.9.3] - 2026-10-10

### Fixed
- **BUG-012 Dashboard strip**: 2-column course-card grid (title, lecturer, weeks, topics done)
- One-tap elective removal, lecturer names batched into catalog
- **BUG-013 Slow page changes**: idle-time warmup of enrolled week-lists

## [1.9.2] - 2026-10-09

### Fixed
- **BUG-011 Definitions/formulas blend in**: symbol cards render through MathJax, flex-clamped, wider card spacing
- **BUG-014 Quiz extra click + unstyled Check**: `Check score`/`Try again` styled like primary buttons, quiz tab opens directly

## [1.9.1] - 2026-10-08

### Fixed
- **BUG-010 Partial EOQ banks**: short bank triggers one automatic repair pass requesting fresh 10-question bank (8 MCQ + 2 FITB)
- Repair never fails the job

## [1.9.0] - 2026-10-07

### Added
- **BUG-009 Lecture 1/2/3 structure**: weeks hold lectures with per-lecture topic numbering
- Reader switches via `?c=` with cross-lecture Back/Next
- Progress, versions, resume and publish are lecture-keyed (migration `0018`)
- Studio/NoteBuilder lecture pickers
- AI prompt emits lecture groups

### Known Issues
- EOQ stays one week bank after final lecture (per-lecture banks have no storage yet, decision pending)

## [1.8.7] - 2026-10-05

### Fixed
- **BUG-007 Silent stacking publishes**: occupied week/topic returns 409 (`WEEK_OCCUPIED`/`TOPIC_OCCUPIED`)
- Studio offers Replace / Add as new version / Cancel
- **BUG-008 Old + new versions both listed**: student lists and author dashboard group by topic, show latest version only (`older` count, history in reader)

## [1.8.6] - 2026-10-04

### Added
- **BUG-006 ME 352 not found**: `course_aliases` table + boot seed
- `GET /v1/courses/search` across code/title/alias
- Explore debounced search spanning both semesters with badges

## [1.8.5] - 2026-10-03

### Fixed
- **BUG-004 Generation fails on large input**: auto-split into 20k-char parts, per-part retry
- Typed errors (`INPUT_TOO_LARGE`, `BAD_OUTPUT`…)
- Async convert jobs (`202 + poll`) so long generations survive timeouts
- **BUG-005 Quiz leaks answers**: submit-at-end EOQ with neutral picks
- `Check score` only when all answered, verdicts/feedback/record on submit

## [1.8.4] - 2026-10-02

### Fixed
- **BUG-004 Generation fails on large input** (partial, completed in v1.8.5)

## [1.8.3] - 2026-10-01

### Added
- **BUG-003 Diagram placeholders**: `diagrams` Storage bucket + policies
- `lib/storage.ts` upload, numbered figure cards
- Studio diagram tagging

## [1.8.2] - 2026-09-30

### Fixed
- **BUG-002 Raw math text**: one MathJax renderer app-wide (`lib/mathjax.ts` + `MathText`)
- KaTeX uninstalled
- Service worker caches MathJax + fonts offline

## [1.8.1] - 2026-09-29

### Fixed
- **BUG-001 Contributor sees all courses**: server gates (`requireCourseAccess`, 403 for collaborators outside teaching enrollments)
- Browse/Studio only list assigned courses
- Admin can assign courses per user

---

## Archive

Per-version history for v1.12–v1.24 is in the git log (`feat:`/`fix:` commits carry the version).
For detailed technical context on the October 2026 batch, see `docs/DEVELOPER-REPORT.md`.
