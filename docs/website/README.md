# psuquants.com tab for the simulator

`options.html` is the "OMM Sim" page for the main site ([PSU-Quants/website](https://github.com/PSU-Quants/website)). It follows `exchange.html` and uses only the site's existing CSS classes. Its button links to `https://ommsim.psuquants.com`.

To add it, make these changes in the website repo:

1. Copy `options.html` from this folder to the website repo's root, next to `exchange.html`.
2. In `assets/js/main.js`, add the link to `SITE` and the tab to `NAV`:
   ```js
   const SITE = {
     ...
     exchange: "https://exchange.psuquants.com",
     ommsim: "https://ommsim.psuquants.com",
   };

   const NAV = [
     ...
     ["exchange.html", "Exchange"],
     ["options.html", "OMM Sim"],
     ["tournament.html", "Tournament"],
   ];
   ```
3. In `vercel.json`, add the short URL next to the others in `rewrites`:
   ```json
   { "source": "/options", "destination": "/options.html" }
   ```
4. Push to `main`. Vercel deploys it, and the tab shows on every page.

Check after deploying: `https://psuquants.com/options` loads, "OMM Sim" is highlighted in the nav, and **Open the simulator** opens `https://ommsim.psuquants.com` in a new tab.
