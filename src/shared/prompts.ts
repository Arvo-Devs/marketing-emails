// The prompt behind "Copy the prompt" on Admin › Marketing emails. Whoever
// writes an email runs it in the product's repo with the best AI model at
// the time, reads what it made, and pastes the HTML into the page. The page
// fills in the app's name, its site and its brand color, and, when the app
// sorts people into customer groups, how to write for each group.
import type { CustomerGroup, PromptFacts } from './api';
import { emailLook } from './look';

/** How to write for each customer group, in the product's own words. */
const GROUP_ADVICE: Record<CustomerGroup['key'], string> = {
  'not-started': "they signed up but haven't done it. Lead with that one step, and what they get the moment it's done.",
  free: 'they use it for free. Lead with what paying gets them that they are missing now.',
  paying: 'they pay. Keep them going: what is new, how to get more out of it, the next thing to add.',
  started: 'they use it. Keep them going: what is new, how to get more out of it, the next thing to add.',
};

function groupsSection(groups: readonly CustomerGroup[]): string | null {
  if (!groups.length) return null;
  const lines = groups.map((group) => `- ${group.label} (${group.description}): ${GROUP_ADVICE[group.key]}`);
  return `Who it's for. If I name a customer group at the end, write for where those people are:\n${lines.join('\n')}\nSay in your reply which group you wrote it for, so I pick the same one under Who gets it. With no group named, write for everyone.`;
}

/** The prompt for a written marketing email. Ends with the line where the person names the feature or tip, and the group if it's for one. */
export function emailPrompt(facts: PromptFacts): string {
  const site = facts.siteUrl || 'the live site';
  const sections = [
    `One idea. The feature or tip I name at the end, and nothing else. Lead with the problem it solves for them, then what it does about it. 50 to 125 words, not counting a table. One button, named for what it does ("Set up saved replies", never "Click here"). Only claims you can back up: no made-up numbers, quotes or "trusted by thousands". No em dashes.`,
    `The subject and the preview text. A subject under 45 characters that says what they get, and a preview text (the grey line after the subject in the inbox) that finishes its thought. Give me both at the top of your reply, not in the HTML.`,
    `Email HTML, not web HTML. Gmail, Outlook and Apple Mail throw away most styling, so:
- One centered column, 600px wide at most, built from tables, with every style written inline on its element.
- No scripts, forms, video, SVG, web fonts, or pictures of screens built from HTML boxes. Fonts: -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif.
- Pictures are real images, only from links I give you from the Pictures panel. If the email needs a picture of a screen, draw it in HTML the way the real page looks (made-up names and numbers), take a screenshot of it at 1200px wide, and give me the PNG to add under Pictures. I'll send you back its link. Every picture has alt text.
- The button is a link inside a table cell with a background color.
- Links to ${facts.appName}'s pages are full addresses on ${site}.`,
    `${emailLook({ name: facts.appName, color: facts.brandColor || '#4f46e5' })}`,
    groupsSection(facts.groups ?? []),
    `Leave these out: the page adds them to every email. No unsubscribe link, no postal address, no "you're getting this because" line, no company footer.`,
    `Hand it over. Save it to my Downloads folder as email-<short-name>.html (don't overwrite a file that's already there) and copy the HTML to my clipboard. Before you hand it over, take screenshots of it at 320, 390 and 600px wide, and one in dark mode, and look at them the way a customer would: fix anything cramped, cut off, bland or off-brand. Ask yourself whether you would click it. Then tell me in plain lines: the subject, the preview text, where the file is, and any picture I need to add. Don't send it anywhere yourself.`,
  ].filter((section): section is string => Boolean(section));
  return `Make a marketing email for ${facts.appName}.

You're in ${facts.appName}'s repo. It goes to ${facts.appName}'s customers who allow marketing emails. Most of them read it on a phone, between other things.\n\n${sections.map((section, i) => `${i + 1}. ${section}`).join('\n\n')}\n\nThe email is about: `;
}
