# Deploying `kukulu.tech`

The site is `site/`, served as-is by Cloudflare Pages. There is no build step: Pages uploads the directory and applies `site/_headers`. Everything below is one-time setup except the launch checklist, which you run against a preview before the first production deploy and again after it.

## 1. Put the domain on Cloudflare

Pages can serve an apex domain such as `kukulu.tech` only when the domain is a zone on the same Cloudflare account as the Pages project ([custom domains](https://developers.cloudflare.com/pages/configuration/custom-domains/)).

1. In the Cloudflare dashboard, add `kukulu.tech` as a site on the Free plan.
2. At the registrar where you bought `kukulu.tech`, replace its nameservers with the two Cloudflare assigns.
3. Wait for the zone to show **Active**.

Then set these zone options, because the page's Content-Security-Policy blocks any script Cloudflare injects, and the site requests nothing from a third party until a visitor presses play on the home page's video:

| Setting | Where | Value |
|---|---|---|
| SSL/TLS encryption mode | SSL/TLS → Overview | Full |
| Always Use HTTPS | SSL/TLS → Edge Certificates | On |
| Email Address Obfuscation | Scrape Shield | Off |
| Rocket Loader | Speed → Optimization | Off |
| Web Analytics / Browser Insights | Analytics | Off for this site |

If the live page's console ever reports a CSP violation for a `/cdn-cgi/` script, a zone feature is injecting it. Turn that feature off rather than loosening the CSP.

## 2. Create the Pages project

Use the Git integration so every push to `main` deploys and every other branch, including Kūkulu's `build/<date>` branches, gets a preview. It works while the repository is still private.

1. **Workers & Pages → Create → Pages → Connect to Git.** Authorize the Cloudflare GitHub app for the `DisplaceTech` organization and pick the `kukulu` repository.
2. **Build settings:**

   | Field | Value |
   |---|---|
   | Project name | `kukulu` (gives `kukulu.pages.dev` if it is free) |
   | Production branch | `main` |
   | Framework preset | None |
   | Build command | leave blank |
   | Build output directory | `site` |
   | Root directory | leave blank |

   With no framework, Cloudflare's guidance is to leave the build command blank ([build configuration](https://developers.cloudflare.com/pages/configuration/build-configuration/)).
3. **Settings → Build → Build watch paths:** include `site/*`, exclude nothing. Pushes that only touch the plugin then skip the deploy ([build watch paths](https://developers.cloudflare.com/pages/configuration/build-watch-paths/)). Pages still builds when a push has no file changes, 3,000 or more changed files, or 20 or more commits.
4. Leave Pages Functions, environment variables and Web Analytics unset.

**Alternative: direct upload.** `npx wrangler pages deploy site --project-name kukulu --branch main` deploys from your machine without connecting GitHub. A project created this way cannot be switched to the Git integration later, so choose one before creating the project.

## 3. Attach the domain

1. Pages project → **Custom domains → Set up a domain** → `kukulu.tech`. Because the zone is on the same account, Cloudflare creates the DNS record.
2. Repeat for `www.kukulu.tech`.
3. In the zone, **Rules → Redirect Rules**, add a rule that sends `www.kukulu.tech/*` to `https://kukulu.tech/${1}` with status 301, preserving the query string.

`site/_headers` already marks every `*.pages.dev` copy of the site `noindex`, so only `kukulu.tech` is indexed.

## 4. Launch checklist

Run it against the branch preview URL that Cloudflare shows on the deployment, then against `https://kukulu.tech` after merging to `main`. Replace `$URL` with the address you are checking.

1. **Checks are green** on the deployed commit: `npm run check:site` and `npm run check:site:browser` (CI's `site` workflow runs both).
2. **Headers.**

   ```bash
   curl -sI "$URL/" | grep -iE 'content-security-policy|x-content-type-options|referrer-policy|strict-transport'
   curl -sI "$URL/marketplace.json" | grep -i 'content-type'      # application/json; charset=utf-8
   curl -s -o /dev/null -w '%{http_code}\n' "$URL/no-such-page"    # 404, not 200
   curl -sI "$URL/" | grep -i 'x-robots-tag'                       # present on pages.dev, absent on kukulu.tech
   ```

3. **The marketplace file validates.**

   ```bash
   mkdir -p /tmp/kukulu-mk/.claude-plugin
   curl -fsSL "$URL/marketplace.json" -o /tmp/kukulu-mk/.claude-plugin/marketplace.json
   claude plugin validate /tmp/kukulu-mk
   ```

4. **The install command works.** `DisplaceTech/kukulu` must be public, or your machine's git credentials must reach it. Claude Code allows only one marketplace per name, so if you already added the repo's `displacetech` marketplace, test from a second machine or account. Removing it with `claude plugin marketplace remove displacetech` also uninstalls the plugin. In a Claude Code session:

   ```text
   /plugin marketplace add $URL/marketplace.json
   /plugin install kukulu@displacetech
   ```

   Start a new session. `/kukulu:go-flight` should be available.
5. **The page, by eye.** Check a desktop browser and a phone, in light and dark system settings. Confirm:
   - nothing scrolls sideways;
   - the kahakō renders in every Kūkulu, including the figure caption and the footer;
   - the copy buttons copy;
   - the video shows its poster and a play button, and one press starts it with no error screen;
   - Tab shows a focus ring on every link and button, starting with the skip link.
6. **The social card.** Paste `https://kukulu.tech/` into a draft post on Mastodon or Slack. The card shows `og.png` and the title.
7. **Before announcing,** make `DisplaceTech/kukulu`, `ericmann/cleanflate` and `ericmann/cleanflate-bench` public. The install command and the Proof section's links depend on them.

## The devlog

`site/devlog/` is the one part of the site that grows. It is static files like the rest, with no build step:

| Path | What |
|---|---|
| `site/devlog/index.html` | The index at `/devlog/`, entries newest first |
| `site/devlog/<date>-<slug>/index.html` | One page per entry, at `/devlog/<date>-<slug>/` |
| `site/devlog/feed.xml` | The Atom feed, one `<entry>` per page |

The index, the feed and the pages are written together by a generator that is kept with the entries' drafts, outside this repository, and its output is committed here. A page can also be changed by hand: add the entry at the top of the index's list and of the feed, with the same title and summary in both, and set the feed's `<updated>` to the new entry's. Either way `npm run check:site` (rule 17) fails until the three agree. A devlog page loads no script. The home page and every devlog page name the feed in a `<link rel="alternate">` in the head, and feed timestamps carry a numeric offset.

After a deploy, add these to the launch checklist's header checks:

```bash
curl -s -o /dev/null -w '%{http_code}\n' "$URL/devlog/"            # 200
curl -sI "$URL/devlog/feed.xml" | grep -i 'content-type'           # application/atom+xml; charset=utf-8
curl -s -o /dev/null -w '%{http_code}\n' "$URL/devlog/no-such/"    # 404
```

`site/_headers` gives the feed its media type, as it does for `/marketplace.json`; without that rule Pages serves it with the type it gives `.xml` files. Paste `$URL/devlog/feed.xml` into a feed reader once to see that it reads the entries.

## The video

The home page holds one video, above the install command. The served page has a poster, `site/video-poster.jpg` (a frame of the video, seeded from `docs/site/assets/`), and a play button. It has no frame. Nothing is requested from a third party until the visitor presses play, and pressing play loads YouTube's player: `site/copy.js` then creates one frame whose source is `https://www.youtube-nocookie.com/embed/tOuO5yImKys?autoplay=1`. From then on the player makes its own requests, to YouTube and to other Google hosts, and this site controls none of them. Without script the button stays hidden and a `<noscript>` link leads to the video.

Three things let that one frame load and keep everything else out:

- `site/_headers` carries `frame-src https://www.youtube-nocookie.com/embed/tOuO5yImKys` in the Content-Security-Policy. It names the one path, so no other page of that host can be framed, and no other host at all. It is the only directive that names another host.
- The frame carries `referrerpolicy="strict-origin-when-cross-origin"`. The site's own `Referrer-Policy` is `no-referrer`, and the player may refuse to play when it gets no referrer; with the attribute it gets the site's origin and no path.
- The frame's `allow` is `autoplay; fullscreen`, which is what one press to start and the fullscreen button need.

`npm run check:site` (rule 19) fails when a frame is in the served HTML of any page, when the frame's source is on another host or is not exactly the one above, or when the script does not set the referrer attribute. `npm run check:site:browser` loads every page, fails when a page requests anything from another host before a click, then presses play on the home page and holds the frame and its one request to the same values. It answers that request itself, so the check needs no network and never reaches YouTube. Whether the video really plays is checked by eye: item 5 of the launch checklist.

After a deploy, add this to the header checks:

```bash
curl -sI "$URL/" | grep -io 'frame-src [^;]*'    # frame-src https://www.youtube-nocookie.com/embed/tOuO5yImKys
```

## Rolling back

Pages project → **Deployments**, pick the last good production deployment, then **Rollback to this deployment**. The rollback takes effect immediately and doesn't need a rebuild.
