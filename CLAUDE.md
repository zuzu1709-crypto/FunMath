# המשחק של סבא

Private family game: used only by the owner, their grandfather and one more person. Keep solutions
small; no scaling, accounts or infrastructure beyond what three people need. Talk to the owner in Hebrew.

## How we work
The owner is the product manager, Claude is the system engineer. For every new feature:

1. The owner explains what they want and why.
2. Restate it and wait for a yes. Keep apart: what was asked, what the live version does now (and how
   you checked), and your own additions. If wording has two meanings, ask; never pick one silently.
3. If research is needed, say what it is about and why, and wait for approval.
4. Present a short, simple plan: what changes, why, which parts of the project it touches,
   advantages and disadvantages. With two or more options, give each its own plan.
5. The owner chooses, and the plan is updated to match.

Approval, for every change however small, including this file:
- Only the word "תבצע" allows editing, committing or pushing, and only for the last plan shown.
- Any correction, question or other "yes" means: show the updated plan and wait again.
- Merging to main needs its own "תבצע".

## Must stay true
- No ads. Everything large, few buttons, no surprise pop-ups: the player is elderly.
- Every board has exactly one solution and never needs a guess.
- Keep saved boards, statistics and settings readable after every change.
- `main` is live: phones download `release/game.bundle` from it. Before merging, raise
  `web/version.txt`, run `node tools/bundle.js`, and run all tests in README.md.
- The signing key is with the owner. Never commit keys.
