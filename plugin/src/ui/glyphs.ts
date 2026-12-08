// Small anatomy drawings for the "New component" tiles. Each one outlines the
// parts of the component; the part that carries the content is tinted, the
// way the mapping table will later tie it to a code part.
import type { KnownType } from '../shared/guessType.ts';

const svg = (body: string) =>
  `<svg viewBox="0 0 64 40" width="64" height="40" aria-hidden="true" focusable="false">${body}</svg>`;

export const GLYPHS: Record<KnownType, string> = {
  Tooltip: svg(`
    <rect class="g-part" x="12.5" y="4.5" width="39" height="15" rx="3"/>
    <path class="g-part-stroke" d="M28.5 19.5 L32 23 L35.5 19.5"/>
    <rect class="g-ink" x="18" y="11" width="22" height="2" rx="1"/>
    <rect class="g-line" x="22.5" y="27.5" width="19" height="8" rx="2"/>`),
  Popover: svg(`
    <rect class="g-line" x="4.5" y="15.5" width="14" height="9" rx="2"/>
    <path class="g-part-stroke" d="M22.5 20 L25 17.5 L25 22.5 Z"/>
    <rect class="g-part" x="25" y="4.5" width="35" height="31" rx="3"/>
    <rect class="g-ink" x="30" y="10" width="18" height="2" rx="1"/>
    <rect class="g-ink-soft" x="30" y="16" width="24" height="2" rx="1"/>
    <rect class="g-ink-soft" x="30" y="21" width="20" height="2" rx="1"/>
    <rect class="g-line" x="42.5" y="27.5" width="12" height="4" rx="1.5"/>`),
  Select: svg(`
    <rect class="g-line" x="8.5" y="3.5" width="47" height="11" rx="2.5"/>
    <rect class="g-ink" x="13" y="8" width="18" height="2" rx="1"/>
    <path class="g-line" d="M47 7.5 L49.5 10 L52 7.5"/>
    <rect class="g-part" x="8.5" y="17.5" width="47" height="19" rx="2.5"/>
    <rect class="g-row" x="10.5" y="19.5" width="43" height="7" rx="1.5"/>
    <rect class="g-ink" x="13" y="22" width="16" height="2" rx="1"/>
    <rect class="g-ink-soft" x="13" y="30" width="22" height="2" rx="1"/>`),
  'Dropdown menu': svg(`
    <rect class="g-line" x="6.5" y="3.5" width="12" height="10" rx="2.5"/>
    <circle class="g-ink" cx="9.5" cy="8.5" r="1"/><circle class="g-ink" cx="12.5" cy="8.5" r="1"/><circle class="g-ink" cx="15.5" cy="8.5" r="1"/>
    <rect class="g-part" x="6.5" y="16.5" width="38" height="20" rx="2.5"/>
    <rect class="g-ink-soft" x="11" y="20" width="18" height="2" rx="1"/>
    <rect class="g-row" x="8.5" y="24.5" width="34" height="6" rx="1.5"/>
    <rect class="g-ink" x="11" y="26.5" width="22" height="2" rx="1"/>
    <rect class="g-ink-soft" x="11" y="32" width="14" height="2" rx="1"/>`),
  Dialog: svg(`
    <rect class="g-scrim" x="2.5" y="1.5" width="59" height="37" rx="3"/>
    <rect class="g-part" x="14.5" y="7.5" width="35" height="25" rx="3"/>
    <rect class="g-ink" x="19" y="12" width="16" height="2" rx="1"/>
    <rect class="g-ink-soft" x="19" y="17" width="24" height="2" rx="1"/>
    <rect class="g-line" x="35.5" y="24.5" width="10" height="4" rx="1.5"/>`),
  Button: svg(`
    <rect class="g-part" x="12.5" y="12.5" width="39" height="15" rx="4"/>
    <rect class="g-ink" x="23" y="19" width="18" height="2" rx="1"/>`),
  Input: svg(`
    <rect class="g-ink-soft" x="8" y="7" width="16" height="2" rx="1"/>
    <rect class="g-part" x="8.5" y="12.5" width="47" height="14" rx="2.5"/>
    <rect class="g-ink" x="13" y="16" width="1.5" height="7" rx=".75"/>
    <rect class="g-ink-soft" x="8" y="30" width="26" height="2" rx="1"/>`),
  Checkbox: svg(`
    <rect class="g-part" x="10.5" y="12.5" width="15" height="15" rx="3"/>
    <path class="g-part-stroke g-thick" d="M14 20 L17 23 L22.5 16.5"/>
    <rect class="g-ink" x="31" y="19" width="22" height="2" rx="1"/>`),
  'Radio group': svg(`
    <circle class="g-part" cx="16" cy="12.5" r="5.5"/>
    <circle class="g-dot" cx="16" cy="12.5" r="2.25"/>
    <rect class="g-ink" x="26" y="11.5" width="22" height="2" rx="1"/>
    <circle class="g-line" cx="16" cy="27.5" r="5.5"/>
    <rect class="g-ink-soft" x="26" y="26.5" width="16" height="2" rx="1"/>`),
  Switch: svg(`
    <rect class="g-part" x="17.5" y="12.5" width="29" height="15" rx="7.5"/>
    <circle class="g-knob" cx="39" cy="20" r="5"/>`),
  Tabs: svg(`
    <rect class="g-ink" x="8" y="7" width="12" height="2" rx="1"/>
    <rect class="g-ink-soft" x="26" y="7" width="12" height="2" rx="1"/>
    <rect class="g-ink-soft" x="44" y="7" width="12" height="2" rx="1"/>
    <path class="g-line" d="M4 13.5 H60"/>
    <path class="g-part-stroke g-thick" d="M6 13.5 H22"/>
    <rect class="g-part" x="4.5" y="17.5" width="55" height="18" rx="2.5"/>`),
  Accordion: svg(`
    <rect class="g-part" x="6.5" y="3.5" width="51" height="19" rx="2.5"/>
    <rect class="g-ink" x="11" y="7.5" width="20" height="2" rx="1"/>
    <path class="g-part-stroke" d="M48 10 L50.5 7.5 L53 10"/>
    <rect class="g-ink-soft" x="11" y="15" width="30" height="2" rx="1"/>
    <path class="g-line" d="M6.5 28.5 H57.5"/>
    <rect class="g-ink-soft" x="11" y="31" width="16" height="2" rx="1"/>
    <path class="g-line" d="M48 31 L50.5 33.5 L53 31"/>`),
  Toast: svg(`
    <rect class="g-line" x="2.5" y="1.5" width="59" height="37" rx="3"/>
    <rect class="g-part" x="20.5" y="21.5" width="37" height="13" rx="2.5"/>
    <rect class="g-row" x="23.5" y="24.5" width="7" height="7" rx="1.5"/>
    <rect class="g-ink" x="33" y="25" width="16" height="2" rx="1"/>
    <rect class="g-ink-soft" x="33" y="29" width="12" height="2" rx="1"/>
    <path class="g-part-stroke" d="M52.5 24.5 L55 27 M55 24.5 L52.5 27"/>`),
  Alert: svg(`
    <rect class="g-part" x="4.5" y="9.5" width="55" height="21" rx="2.5"/>
    <circle class="g-part-stroke" cx="12.5" cy="16.5" r="3.5"/>
    <rect class="g-ink" x="20" y="14" width="22" height="2" rx="1"/>
    <rect class="g-ink-soft" x="20" y="20" width="32" height="2" rx="1"/>
    <rect class="g-ink-soft" x="20" y="25" width="20" height="2" rx="1"/>`),
  Badge: svg(`
    <rect class="g-part" x="17.5" y="13.5" width="29" height="13" rx="6.5"/>
    <circle class="g-dot" cx="24.5" cy="20" r="2"/>
    <rect class="g-ink" x="29" y="19" width="12" height="2" rx="1"/>`),
  Avatar: svg(`
    <circle class="g-part" cx="32" cy="20" r="13.5"/>
    <circle class="g-ink-soft" cx="32" cy="16" r="4.5"/>
    <path class="g-ink-soft" d="M23.5 29.5 C25 24.5 39 24.5 40.5 29.5 Z"/>`),
  Card: svg(`
    <rect class="g-part" x="10.5" y="3.5" width="43" height="33" rx="3"/>
    <rect class="g-row" x="12.5" y="5.5" width="39" height="12" rx="1.5"/>
    <rect class="g-ink" x="15" y="21" width="20" height="2" rx="1"/>
    <rect class="g-ink-soft" x="15" y="26" width="30" height="2" rx="1"/>
    <rect class="g-line" x="39.5" y="30.5" width="10" height="3" rx="1.5"/>`),
  Drawer: svg(`
    <rect class="g-scrim" x="2.5" y="1.5" width="59" height="37" rx="3"/>
    <rect class="g-part" x="36.5" y="1.5" width="25" height="37" rx="3"/>
    <rect class="g-ink" x="41" y="7" width="14" height="2" rx="1"/>
    <rect class="g-ink-soft" x="41" y="12" width="16" height="2" rx="1"/>
    <rect class="g-line" x="45.5" y="31.5" width="11" height="4" rx="1.5"/>`),
  Slider: svg(`
    <rect class="g-line" x="8.5" y="18.5" width="47" height="3" rx="1.5"/>
    <rect class="g-part" x="8.5" y="18.5" width="24" height="3" rx="1.5"/>
    <circle class="g-knob" cx="33" cy="20" r="5"/>`),
  Progress: svg(`
    <rect class="g-ink-soft" x="8" y="11" width="18" height="2" rx="1"/>
    <rect class="g-line" x="8.5" y="18.5" width="47" height="6" rx="3"/>
    <rect class="g-part" x="8.5" y="18.5" width="30" height="6" rx="3"/>`),
};
