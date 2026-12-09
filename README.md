# Maharashtra Times Swasthya Sangam 2027

Static microsite for the Summit and Awards pages. Plain HTML, CSS and JavaScript: no build step, no framework, no package install.

```
index.html            Summit page
awards.html           Awards page
css/
  style.css           the only stylesheet (tokens, layout, components, dialogs)
js/
  config.js           runtime config (environment, API URLs, EventHub event id); loaded first by both pages
  main.js             menu, dialogs, sticky bar, EventHub form mounting
  award-categories.js award categories and the Summit teaser (EventHub API)
  payment.js          shared: live prices, products API (features/badge), payment gateway hand-off
  nomination.js       Awards plans and the enquiry dialog
  tickets.js          Summit tickets: cards, Book-your-pass dialog (details, then payment), payment return
assets/
  img/                images used by the pages
  video/              Summit hero background video + poster (blurred and veiled in CSS)
```

## Run locally

Open `index.html` in a browser, or serve the folder:

```
python3 -m http.server 8080
```

The EventHub forms, OTP login and payment only work on `timeslanguages.in` (the APIs block other origins), so on a local or preview URL the forms may fail to load. Layout, navigation, accordions, dialogs and the partner form all work anywhere.

## Deploy

Copy the folder as it is to the web root (`/mt-health/` on timeslanguages.in). All local paths are relative, so no path changes are needed. At go-live change the base URL in each page's `canonical`, `og:url`, `og:image` and JSON-LD.

## Conventions

- **Layout:** one container width (`--wrap`, 1160px) is used by the header and every section, so everything lines up on one left and right edge. Breakpoints are 560, 760, 1020 and 1180 px, mobile first. Do not add new widths per section.
- **Mid-size desktops (1020-1439px):** the root font size drops to 93.75% and section spacing tightens, so Windows laptops at 125%/150% scaling look as open as a Mac. Keep font sizes in rem so this keeps working.
- **Fonts:** Montserrat (headings) and Mukta (body) from Google Fonts, with Segoe UI and system fonts as fallback.
- **Cache busting:** the CSS and JS links carry `?v=YYYYMMDDx`. Change that value in both HTML files when you release.
- **Class names used by JS** (`.plan`, `.nom-*`, `.conf-*`, `.award-cat-*`, `details.menu`, `data-*` hooks) are part of the contract with the scripts; rename them in the CSS, HTML and JS together.
- **Windows and scrollbars:** `html { scrollbar-gutter: stable }` stops the page shifting sideways when a dialog locks scrolling. Avoid `100vw`; use `100%`.
