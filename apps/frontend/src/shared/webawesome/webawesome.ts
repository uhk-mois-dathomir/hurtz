/**
 * Web Awesome is the design system of this application: its theme supplies the
 * design tokens, its native styles cover plain HTML form controls and tables,
 * and the custom elements below cover the structural and feedback widgets.
 *
 * Form controls stay native so React Hook Form keeps binding them directly;
 * only widgets that carry real behaviour are custom elements.
 */
import '@awesome.me/webawesome/dist/styles/webawesome.css';
// The brand hue lives in a separate stylesheet from the bundled theme.
import '@awesome.me/webawesome/dist/styles/color/variants/brand.css';

import '@awesome.me/webawesome/dist/components/avatar/avatar.js';
import '@awesome.me/webawesome/dist/components/badge/badge.js';
import '@awesome.me/webawesome/dist/components/callout/callout.js';
import '@awesome.me/webawesome/dist/components/card/card.js';
import '@awesome.me/webawesome/dist/components/carousel/carousel.js';
import '@awesome.me/webawesome/dist/components/carousel-item/carousel-item.js';
import '@awesome.me/webawesome/dist/components/details/details.js';
import '@awesome.me/webawesome/dist/components/dialog/dialog.js';
import '@awesome.me/webawesome/dist/components/divider/divider.js';
import '@awesome.me/webawesome/dist/components/icon/icon.js';
import '@awesome.me/webawesome/dist/components/page/page.js';
import '@awesome.me/webawesome/dist/components/pagination/pagination.js';
import '@awesome.me/webawesome/dist/components/scroller/scroller.js';
import '@awesome.me/webawesome/dist/components/spinner/spinner.js';
import '@awesome.me/webawesome/dist/components/tab/tab.js';
import '@awesome.me/webawesome/dist/components/tab-group/tab-group.js';
import '@awesome.me/webawesome/dist/components/tab-panel/tab-panel.js';
import '@awesome.me/webawesome/dist/components/tag/tag.js';
import '@awesome.me/webawesome/dist/components/tooltip/tooltip.js';

// English ships with the library; Czech has to be registered explicitly so the
// built-in labels of the components follow the document language.
import '@awesome.me/webawesome/dist/translations/cs.js';
