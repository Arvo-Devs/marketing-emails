// How a marketing email should look: the email prompt hands this to the AI
// word for word, and the emails this package draws itself (the roundup, the
// Ideas examples) use the same layout.
//
// The layout is the same in every product; the colors, the shapes and the
// feel are the product's own, taken from its repo. A marketing email is
// there to convert, so the bar is a polished email from a top product, never
// a plain letter.
//
// Why it exists: with only the rules for email-safe HTML, the AI made a
// plain white letter (Kai, 2026-11-27, "It's so bland"). The layout is the
// one from the pricing email he picked over that one. Kai, same day: it
// should copy the project's color scheme and adapt to the project, look nice
// on every device, and be one we think converts.

/** The look, as the lines the email prompt gives the AI. `{brand}` and `{color}` are filled in by emailLook. */
export const EMAIL_LOOK = `Make it a polished email from a top product, one built to get the click. A plain letter is not done.

First, learn {brand}'s own look from this repo, and use it:
- Its colors: the theme (Tailwind config, CSS variables like --primary and --accent, the landing page). The page's brand color is {color}; if the repo's main color differs, use the repo's and tell me. Pick one accent from its own palette for the label and highlights.
- Its shapes and feel: rounded or square corners, how its buttons look, light or bold, playful or serious. Its logo if there is one (white or light on a dark band).
- Its words: the names it uses for its pages and features.
The email should look like it came from {brand}'s website, not from a template.

The layout:
- One card with rounded corners on a light page background.
- A header band across the top in the brand color: {brand}'s name or logo, a small label pill (one or two words in capitals, like PRICING, NEW or TIP, in the accent color), a big bold headline (26 to 30px) that says what they get, and one or two short lines under it.
- Below the band: the main point, then the supporting points, then the button.
- Numbers and comparisons go in a real table, never in a sentence: a thin rounded border, a light header row, and {brand}'s own column picked out in the brand color. A small grey line under it says where outside numbers come from and when.
- Supporting points sit in light rounded boxes, each with one emoji on the left and its first few words bold. One to three boxes, never a wall of them.
- The button centered, in the brand color, big and easy to tap (at least 44px tall), with words in the color that reads on it.
- Room to breathe: 24 to 32px inside the card, 16 to 20px between blocks. Body words 15 to 16px with a line height of 1.6.

It fits every screen, from a small phone to a computer:
- The column is width 100% with a max-width of 600px, and nothing inside has a fixed width wider than 300px.
- It reads at 320px wide: tables keep to three short columns, nothing scrolls sideways, no word is smaller than 13px.
- Dark mode (Apple Mail, Gmail and Outlook darken emails): every colored area has its color as bgcolor and background on its own table cell, and no text relies on a see-through background.
- It still reads in Outlook and with pictures off: no background images, emoji instead of icon pictures.`;

/** The look for one product: its name and the page's brand color filled in. */
export function emailLook(brand: Readonly<{ name: string; color: string }>): string {
  return EMAIL_LOOK.replaceAll('{brand}', brand.name).replaceAll('{color}', brand.color);
}
