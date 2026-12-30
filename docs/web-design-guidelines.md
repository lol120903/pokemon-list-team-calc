# Readable and Accessible Web Design Guidelines

Use this checklist for new screens and UI changes. Prefer clear content hierarchy, predictable behavior, and accessible defaults over decoration. The accessibility targets below use WCAG 2.2 Level AA as a baseline; recommendations such as preferred font sizes and spacing are practical project defaults, not WCAG requirements.

## 1. Color and contrast

- Use a small, named palette with semantic tokens such as `--text-primary`, `--text-muted`, `--surface`, `--border`, `--accent`, `--success`, and `--danger`. Components should use tokens rather than inventing near-duplicate colors.
- Meet at least **4.5:1** contrast for normal text and **3:1** for large text (at least 24 CSS px, or about 18.7 CSS px when bold). Check every text/background state, including muted text, placeholders, links, hover, disabled, and selected states.
- Meet at least **3:1** contrast for essential control boundaries, icons, and visual state indicators against adjacent colors.
- Never use color alone to communicate meaning. Pair color with a label, icon, shape, pattern, or text such as “Error” or “Selected.”
- Do not use color combinations that are difficult to distinguish without checking them in grayscale and common color-vision simulations.
- Keep text on solid or sufficiently opaque surfaces when a background image or gradient could make contrast unpredictable.

## 2. Typography and readable content

- Use a consistent type scale and a small number of font families and weights. Use real heading levels (`h1`–`h6`) in a logical order; do not choose heading tags only for their visual size.
- Use **16 CSS px or larger** for body text by default. Avoid tiny labels; keep secondary and metadata text comfortably readable and high contrast.
- Use a line height around **1.5** for paragraphs and **1.1–1.3** for headings. Do not rely on letter spacing or all-caps styling to make small text readable.
- Keep long-form text lines near **45–75 characters** where practical. Use short paragraphs, descriptive headings, and lists to make content easy to scan.
- Use sentence case for labels and actions. Make button and link text describe the action or destination (for example, “View moves,” not “Click here”).
- Let text wrap and grow with user text-size settings. Do not truncate essential content; if truncation is necessary, provide a usable way to reveal the full value.

## 3. Spacing and layout

- Use a consistent spacing scale based on 4 px or 8 px steps (for example: 4, 8, 12, 16, 24, 32, 48). Reuse the scale instead of adding arbitrary one-off gaps.
- Group related controls and content closely; use larger spacing, borders, or headings to distinguish separate groups.
- Align labels, fields, buttons, and repeated cards consistently. Keep enough whitespace to separate content without making related information feel disconnected.
- Prefer flexible layouts (`flex`, `grid`, intrinsic sizing, wrapping) over fixed widths and heights. Allow controls and cards to expand when text grows.
- Give dense rows explicit minimum space for badges, labels, and values. Use `min-width: 0` only on the text region that should shrink; allow supporting metadata to wrap rather than letting adjacent labels overlap or disappear.
- Keep compact interfaces information-dense, not cramped: use available width deliberately, preserve readable control sizes, and move content to another row/column when it cannot fit cleanly.
- Avoid page-level horizontal scrolling at a 320 CSS px viewport. When a genuinely wide data table needs horizontal scrolling, contain it to the table region and make the scroll affordance clear; do not let it force the whole page wider.
- Preserve sensible reading and focus order when layouts wrap or rearrange at smaller widths.

## 4. Controls, focus, and interaction

- Give every input a visible, programmatically associated label. Use instructions and examples outside placeholder text; placeholders are not labels.
- Make controls easy to target: **44 × 44 CSS px** is the preferred touch target. WCAG 2.2 AA has a **24 × 24 CSS px** minimum target-size criterion with defined exceptions.
- Provide a clearly visible keyboard focus indicator on every interactive control. Do not remove the browser outline unless replacing it with an equally visible indicator.
- Ensure focus indicators have strong contrast and are not hidden behind sticky headers, overlays, or clipped containers.
- Support keyboard use for all actions. Use native buttons, links, selects, and form controls instead of clickable generic elements.
- Show clear hover, focus, pressed, selected, disabled, loading, success, and error states. Do not communicate these states by color alone.
- Put validation feedback next to the relevant field, explain how to correct it, and associate the message with the input for assistive technology.
- Avoid unexpected context changes on focus or input. Confirm destructive or irreversible actions and provide a way to undo when feasible.

## 5. Responsive behavior and motion

- Start with the narrow layout, then add breakpoints when the content needs them. Reflow content instead of shrinking text or controls until they become hard to use.
- Verify layouts at narrow, medium, and wide viewport sizes, and at 200% text zoom. Content and actions must remain available without overlap or clipping.
- Respect `prefers-reduced-motion`. Avoid unnecessary motion, flashing, and auto-playing animation; never use animation as the only way to reveal essential information.
- Use animation to communicate a state change, keep it brief, and ensure it does not block interaction.

## 6. Structure and assistive technology

- Use semantic landmarks (`header`, `nav`, `main`, and appropriately labeled `section`/`aside`) and a descriptive page title.
- Keep headings descriptive and nested in a meaningful hierarchy. Use lists and tables for their actual semantics, not only for layout.
- Give informative images useful alt text; use empty alt text (`alt=""`) for decorative images. Give icon-only controls an accessible name.
- Announce important asynchronous status changes (such as loading completion or errors) without moving keyboard focus unexpectedly.
- Check that accessible names match visible labels and that expanded/collapsed controls expose their state.

## 7. Review checklist

Before calling a screen done, check that:

- Body and supporting text are readable at the default size, with no clipped or overlapping content.
- Text contrast meets 4.5:1 (or 3:1 for large text); essential control and state visuals meet 3:1.
- Meaning is still clear in grayscale and without hover.
- Every action works with keyboard only and has a visible focus indicator.
- Labels, errors, loading states, icons, and expanded states have accessible names or announcements where needed.
- The layout reflows at narrow widths and 200% text zoom without page-level horizontal scrolling.
- Spacing and typography use the existing design tokens and remain consistent with neighboring screens.
- CSS changes parse cleanly and the production build succeeds; check the affected page at narrow and desktop widths for overlap, clipping, and unintended overflow.

## References

- [WCAG 2.2 Quick Reference](https://www.w3.org/WAI/WCAG22/quickref/)
- [Understanding WCAG 2.2: Contrast (Minimum)](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum)
- [WAI Page Structure Tutorial: Headings](https://www.w3.org/WAI/tutorials/page-structure/headings/)
